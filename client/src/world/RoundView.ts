import * as THREE from "three";
import type { MapDefinition, NetObjective } from "@niddynight/shared";

const RED = new THREE.Color(0xff3b28);
const AMBER = new THREE.Color(0xffb22e);
const GREEN = new THREE.Color(0x4dff6a);
const OFF = new THREE.Color(0x3a2a26);

/**
 * World feedback for round sites, cheap by construction:
 *  - one InstancedMesh of small glowing lamps (7 machines + 4 prison locks + 2
 *    doors): red = to do, flashing amber = someone is repairing it (everyone
 *    sees that, the hunter too: repairing is a risk), green = done; a prison
 *    lamp flashes red while it holds someone;
 *  - the escape doors: one InstancedMesh of gate leaves that swing open when
 *    enough machines are repaired;
 *  - a glowing ring on the ground in each escape zone once they are open.
 * 2 + doors draw calls; nothing is allocated per frame.
 */
export class RoundView {
  readonly group = new THREE.Group();
  private readonly lamps: THREE.InstancedMesh;
  private readonly leaves: THREE.InstancedMesh;
  private readonly zones: THREE.Mesh[] = [];
  private readonly nObj: number;
  private readonly nPrison: number;
  private gateOpen = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly map: MapDefinition) {
    const sites = map.round;
    this.nObj = sites.objectives.length;
    this.nPrison = sites.prisons.length;
    const lampAt = [...sites.objectives.map((o) => o.lamp), ...sites.prisons.map((p) => p.lamp), ...sites.escapes.map((e) => e.lamp)];
    this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), new THREE.MeshBasicMaterial(), lampAt.length);
    lampAt.forEach((l, i) => {
      this.lamps.setMatrixAt(i, this.m.makeTranslation(l[0], l[1], l[2]));
      this.lamps.setColorAt(i, RED);
    });
    this.lamps.name = "round-lamps";

    const len = sites.escapes[0]?.leafLength ?? 2.15;
    const leafGeo = new THREE.BoxGeometry(0.08, 1.7, len).translate(0, 0.95, len / 2);
    const nLeaves = sites.escapes.reduce((n, e) => n + e.hinges.length, 0);
    this.leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshLambertMaterial({ color: 0x6a4a2e, flatShading: true }), Math.max(1, nLeaves));
    this.leaves.count = nLeaves;
    this.leaves.name = "escape-gate";
    this.setGate(0);

    const ring = new THREE.RingGeometry(0.9, 1.25, 24).rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({ color: 0x6dff8a, transparent: true, opacity: 0.55, depthWrite: false });
    for (const e of sites.escapes) {
      const z = e.zone;
      const mesh = new THREE.Mesh(ring, ringMat);
      mesh.position.set((z.minX + z.maxX) / 2, 0.03, (z.minZ + z.maxZ) / 2);
      mesh.visible = false;
      mesh.name = `escape-zone-${e.id}`;
      this.zones.push(mesh);
    }

    this.group.add(this.lamps, this.leaves, ...this.zones);
    for (const o of this.group.children) o.matrixAutoUpdate = this.zones.includes(o as THREE.Mesh);
  }

  /** Lamp states and doors from the room state; `time` (s) drives flashing and the gate swing. */
  update(objectives: ArrayLike<NetObjective | undefined>, prisonCounts: ArrayLike<number>, escapeOpen: boolean, time: number, dt: number): void {
    const flash = Math.sin(time * 12) > 0;
    for (let i = 0; i < this.nObj; i++) {
      const o = objectives[i];
      this.lamps.setColorAt(i, !o ? RED : o.done ? GREEN : o.busy ? (flash ? AMBER : OFF) : RED);
    }
    for (let i = 0; i < this.nPrison; i++) this.lamps.setColorAt(this.nObj + i, (prisonCounts[i] ?? 0) > 0 ? (flash ? RED : OFF) : GREEN);
    for (let i = this.nObj + this.nPrison; i < this.lamps.count; i++) this.lamps.setColorAt(i, escapeOpen ? GREEN : RED);
    this.lamps.instanceColor!.needsUpdate = true;
    const target = escapeOpen ? 1 : 0;
    if (this.gateOpen !== target) {
      this.setGate(this.gateOpen + Math.sign(target - this.gateOpen) * Math.min(Math.abs(target - this.gateOpen), dt * 0.8));
    }
    for (const z of this.zones) {
      z.visible = escapeOpen;
      if (escapeOpen) z.scale.setScalar(1 + Math.sin(time * 3) * 0.06);
    }
  }

  /** 0 = closed (leaves along the fence line), 1 = swung open outward. */
  private setGate(open: number): void {
    this.gateOpen = open;
    let k = 0;
    for (const e of this.map.round.escapes) {
      e.hinges.forEach((hinge, i) => {
        // Leaf geometry runs along +Z from its hinge. Closed, leaf 0 points to leaf 1 and vice versa.
        const base = e.axis === "z" ? (i === 0 ? 0 : Math.PI) : i === 0 ? Math.PI / 2 : -Math.PI / 2;
        // Rotating +Z by +a turns it toward +X; rotating +X by +a turns it toward -Z.
        const sign = e.axis === "z" ? (i === 0 ? e.openSide : -e.openSide) : i === 0 ? -e.openSide : e.openSide;
        this.q.setFromAxisAngle(this.up, base + sign * open * (Math.PI / 2) * 1.1);
        this.leaves.setMatrixAt(k++, this.m.compose(this.p.set(hinge[0], hinge[1], hinge[2]), this.q, this.s));
      });
    }
    this.leaves.instanceMatrix.needsUpdate = true;
  }

  /** Door opening 0..1 (tests). */
  get gate(): number {
    return this.gateOpen;
  }
}
