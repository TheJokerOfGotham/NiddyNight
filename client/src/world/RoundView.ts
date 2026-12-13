import * as THREE from "three";
import type { MapDefinition, NetObjective } from "@niddynight/shared";

const RED = new THREE.Color(0xff3b28);
const AMBER = new THREE.Color(0xffb22e);
const GREEN = new THREE.Color(0x4dff6a);
const OFF = new THREE.Color(0x3a2a26);

/**
 * World feedback for round sites, cheap by construction:
 *  - one InstancedMesh of small glowing lamps (4 stations + cage lock + gate):
 *    red = to do, flashing amber = someone is working on it (everyone sees
 *    that, the hunter too: working on an objective is a risk), green = done;
 *  - the escape gate: two leaves that swing open when enough objectives are done;
 *  - a glowing ring on the ground in the escape zone once it is open.
 * 3 draw calls in total; nothing is allocated per frame.
 */
export class RoundView {
  readonly group = new THREE.Group();
  private readonly lamps: THREE.InstancedMesh;
  private readonly leaves: THREE.InstancedMesh;
  private readonly zone: THREE.Mesh;
  private readonly lampCount: number;
  private gateOpen = 0;
  private readonly m = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly p = new THREE.Vector3();
  private readonly s = new THREE.Vector3(1, 1, 1);
  private readonly up = new THREE.Vector3(0, 1, 0);

  constructor(private readonly map: MapDefinition) {
    const sites = map.round;
    this.lampCount = sites.objectives.length + 2;
    this.lamps = new THREE.InstancedMesh(new THREE.BoxGeometry(0.16, 0.16, 0.16), new THREE.MeshBasicMaterial(), this.lampCount);
    const lampAt = [...sites.objectives.map((o) => o.lamp), sites.holding.lamp, sites.escape.lamp];
    lampAt.forEach((l, i) => {
      this.lamps.setMatrixAt(i, this.m.makeTranslation(l[0], l[1], l[2]));
      this.lamps.setColorAt(i, RED);
    });
    this.lamps.name = "round-lamps";

    const len = sites.escape.leafLength;
    const leafGeo = new THREE.BoxGeometry(0.08, 1.7, len).translate(0, 0.95, len / 2);
    this.leaves = new THREE.InstancedMesh(leafGeo, new THREE.MeshLambertMaterial({ color: 0x6a4a2e, flatShading: true }), Math.max(1, sites.escape.hinges.length));
    this.leaves.count = sites.escape.hinges.length;
    this.leaves.name = "escape-gate";
    this.setGate(0);

    const z = sites.escape.zone;
    const ring = new THREE.RingGeometry(0.9, 1.25, 24).rotateX(-Math.PI / 2);
    this.zone = new THREE.Mesh(ring, new THREE.MeshBasicMaterial({ color: 0x6dff8a, transparent: true, opacity: 0.55, depthWrite: false }));
    this.zone.position.set((z.minX + z.maxX) / 2, 0.03, (z.minZ + z.maxZ) / 2);
    this.zone.visible = false;
    this.zone.name = "escape-zone";

    this.group.add(this.lamps, this.leaves, this.zone);
    for (const o of this.group.children) o.matrixAutoUpdate = o === this.zone;
  }

  /** Lamp states and gate from the room state; `time` (s) drives flashing and the gate swing. */
  update(objectives: ArrayLike<NetObjective | undefined>, anyCaptured: boolean, escapeOpen: boolean, time: number, dt: number): void {
    const flash = Math.sin(time * 12) > 0;
    for (let i = 0; i < this.lampCount - 2; i++) {
      const o = objectives[i];
      this.lamps.setColorAt(i, !o ? RED : o.done ? GREEN : o.busy ? (flash ? AMBER : OFF) : RED);
    }
    this.lamps.setColorAt(this.lampCount - 2, anyCaptured ? (flash ? RED : OFF) : GREEN);
    this.lamps.setColorAt(this.lampCount - 1, escapeOpen ? GREEN : RED);
    this.lamps.instanceColor!.needsUpdate = true;
    const target = escapeOpen ? 1 : 0;
    if (this.gateOpen !== target) {
      this.setGate(this.gateOpen + Math.sign(target - this.gateOpen) * Math.min(Math.abs(target - this.gateOpen), dt * 0.8));
    }
    this.zone.visible = escapeOpen;
    if (escapeOpen) this.zone.scale.setScalar(1 + Math.sin(time * 3) * 0.06);
  }

  /** 0 = closed (leaves along the fence line), 1 = swung open outward. */
  private setGate(open: number): void {
    this.gateOpen = open;
    const h = this.map.round.escape.hinges;
    h.forEach((hinge, i) => {
      // Leaf i swings about its hinge; the second leaf points the other way.
      const closed = i === 0 ? 0 : Math.PI;
      const angle = closed + (i === 0 ? 1 : -1) * open * (Math.PI / 2) * 1.1;
      this.q.setFromAxisAngle(this.up, angle);
      this.leaves.setMatrixAt(i, this.m.compose(this.p.set(hinge[0], hinge[1], hinge[2]), this.q, this.s));
    });
    this.leaves.instanceMatrix.needsUpdate = true;
  }

  /** Gate opening 0..1 (tests). */
  get gate(): number {
    return this.gateOpen;
  }
}
