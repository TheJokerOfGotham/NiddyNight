import * as THREE from "three";
import type { MapDefinition, NetObjective } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import { applyDetail } from "../render/detailTextures.js";

const RED = new THREE.Color(0xff3b28);
const AMBER = new THREE.Color(0xffb22e);
const GREEN = new THREE.Color(0x4dff6a);
const OFF = new THREE.Color(0x3a2a26);

/**
 * World feedback for round sites, cheap by construction:
 *  - one InstancedMesh of small glowing lamps (7 machines + 4 prison locks + 2
 *    gates): red = to do, flashing amber = someone is repairing / opening it
 *    (everyone sees that, the hunter too: it's a risk), green = done; a prison
 *    lamp flashes red while it holds someone; a gate lamp is steady amber once
 *    the gates have power;
 *  - the escape gates: one InstancedMesh of gate leaves; each gate's leaves
 *    swing open when that gate has been opened at its switch;
 *  - a glowing ring on the ground in each open gate's escape zone.
 * 2 + doors draw calls; nothing is allocated per frame.
 */
export class RoundView {
  readonly group = new THREE.Group();
  private readonly lamps: THREE.InstancedMesh;
  private readonly leaves: THREE.InstancedMesh;
  private readonly zones: THREE.Mesh[] = [];
  private readonly nObj: number;
  private readonly nPrison: number;
  /** Per gate: 0 = closed .. 1 = swung open. */
  private readonly gateOpen: number[];
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly map: MapDefinition) {
    const sites = map.round;
    this.nObj = sites.objectives.length;
    this.nPrison = sites.prisons.length;
    this.gateOpen = sites.escapes.map(() => 0);
    const lampAt = [...sites.objectives.map((o) => o.lamp), ...sites.prisons.map((p) => p.lamp), ...sites.escapes.map((e) => e.lamp)];
    this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), new THREE.MeshBasicMaterial(), lampAt.length);
    lampAt.forEach((l, i) => {
      this.lamps.setMatrixAt(i, this.m.makeTranslation(l[0], l[1], l[2]));
      this.lamps.setColorAt(i, RED);
    });
    this.lamps.name = "round-lamps";

    const len = sites.escapes[0]?.leafLength ?? 2.15;
    // The modelled leaf (2.15 m, hinge at its origin, along +Z like the plain one) in the map's kind of material.
    const model = modelGeometry("gate_leaf");
    const leafGeo = model ?? new THREE.BoxGeometry(0.08, 1.7, len).translate(0, 0.95, len / 2);
    const leafMat = new THREE.MeshLambertMaterial(model ? { vertexColors: true } : { color: 0x6a4a2e, flatShading: true });
    if (model) applyDetail(leafMat);
    const nLeaves = sites.escapes.reduce((n, e) => n + e.hinges.length, 0);
    this.leaves = new THREE.InstancedMesh(leafGeo, leafMat, Math.max(1, nLeaves));
    this.leaves.count = nLeaves;
    this.leaves.name = "escape-gate";
    this.writeLeaves();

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
  update(objectives: ArrayLike<NetObjective | undefined>, prisonCounts: ArrayLike<number>, gates: ArrayLike<NetObjective | undefined>, powered: boolean, time: number, dt: number): void {
    const flash = Math.sin(time * 12) > 0;
    for (let i = 0; i < this.nObj; i++) {
      const o = objectives[i];
      this.lamps.setColorAt(i, !o ? RED : o.done ? GREEN : o.busy ? (flash ? AMBER : OFF) : RED);
    }
    for (let i = 0; i < this.nPrison; i++) this.lamps.setColorAt(this.nObj + i, (prisonCounts[i] ?? 0) > 0 ? (flash ? RED : OFF) : GREEN);
    let moved = false;
    this.gateOpen.forEach((cur, g) => {
      const o = gates[g];
      const open = !!o?.done;
      this.lamps.setColorAt(this.nObj + this.nPrison + g, open ? GREEN : !powered ? RED : o?.busy ? (flash ? AMBER : OFF) : AMBER);
      const target = open ? 1 : 0;
      if (cur !== target) {
        this.gateOpen[g] = cur + Math.sign(target - cur) * Math.min(Math.abs(target - cur), dt * 0.8);
        moved = true;
      }
      const z = this.zones[g];
      if (z) {
        z.visible = open;
        if (open) z.scale.setScalar(1 + Math.sin(time * 3) * 0.06);
      }
    });
    this.lamps.instanceColor!.needsUpdate = true;
    if (moved) this.writeLeaves();
  }

  /** Each gate's leaves: 0 = closed (along the fence line), 1 = swung open outward. */
  private writeLeaves(): void {
    let k = 0;
    for (const [g, e] of this.map.round.escapes.entries()) {
      const open = this.gateOpen[g] ?? 0;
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

  /** How far the gates are open, 0..1 (the most open one; tests). */
  get gate(): number {
    return Math.max(0, ...this.gateOpen);
  }

  /** Each gate's opening 0..1 (tests). */
  get gateOpenings(): number[] {
    return [...this.gateOpen];
  }
}
