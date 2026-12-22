import * as THREE from "three";
import { BALANCE, type DoorDef, type NetDoor } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import { applyDetail } from "../render/detailTextures.js";

/**
 * The two leaves (blender/scripts/models/interior.py): panelled in the farmhouse, braced boards in the
 * barns. `size` is what they are modelled at (hinge line at x = 0, base at y = 0, centred on z = 0).
 */
const STYLES = [
  { model: "door_house", size: [1.15, 2.27, 0.06], fits: (id: string) => id.startsWith("house") || id.startsWith("bedroom") },
  { model: "door_barn", size: [1.6, 2.5, 0.06], fits: () => true },
] as const;

/**
 * Door leaves: one InstancedMesh (one draw call) per style of a unit leaf (x and y 0..1, z -0.5..0.5)
 * scaled per door; the barn's hangs under the house's, so `mesh` is the whole lot.
 * Each leaf swings about its hinge toward its synced state over a fraction of
 * a second; collision (shared DoorColliders) switches at once. Nothing is
 * allocated per frame.
 */
export class DoorView {
  readonly mesh: THREE.InstancedMesh;
  /** Per door: the mesh its leaf is in, and which instance it is. */
  private readonly leaf: Array<{ mesh: THREE.InstancedMesh; at: number }>;
  private readonly t: number[];
  private readonly target: boolean[];
  private readonly m = new THREE.Matrix4();
  private readonly m2 = new THREE.Matrix4();
  private readonly q = new THREE.Quaternion();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly v = new THREE.Vector3();
  private readonly s = new THREE.Vector3();
  private readonly zero = new THREE.Quaternion();
  private synced = false;

  /** Called when a door starts swinging after the first sync (sound). */
  onSwing: ((i: number, open: boolean) => void) | null = null;

  constructor(private readonly doors: readonly DoorDef[]) {
    const style = doors.map((d) => STYLES.findIndex((s) => s.fits(d.id)));
    const wood = new THREE.MeshLambertMaterial({ vertexColors: true });
    applyDetail(wood);
    const meshes = STYLES.map((s, k) => {
      const model = modelGeometry(s.model);
      const [w, h, d] = s.size;
      const geo = model ? model.clone().scale(1 / w, 1 / h, 1 / d) : new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0);
      const count = style.filter((i) => i === k).length;
      const mesh = new THREE.InstancedMesh(geo, model ? wood : new THREE.MeshLambertMaterial({ color: 0x6b4a2f, flatShading: true }), Math.max(1, count));
      mesh.count = count;
      mesh.name = k ? "doors-barn" : "doors";
      mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      return mesh;
    });
    this.mesh = meshes[0]!;
    this.mesh.add(...meshes.slice(1));
    this.leaf = style.map((k, i) => ({ mesh: meshes[k]!, at: style.slice(0, i).filter((o) => o === k).length }));
    this.t = doors.map(() => 1);
    this.target = doors.map(() => true);
    doors.forEach((_, i) => this.place(i));
  }

  update(states: ArrayLike<NetDoor | undefined>, dt: number): void {
    const rate = dt / BALANCE.environment.door.swingSeconds;
    for (let i = 0; i < this.doors.length; i++) {
      const open = states[i]?.open ?? true;
      if (open !== this.target[i]) {
        this.target[i] = open;
        // First sync (joining mid-round): snap, no sound.
        if (!this.synced) this.t[i] = open ? 1 : 0;
        else this.onSwing?.(i, open);
      }
      const goal = this.target[i] ? 1 : 0;
      if (this.t[i] !== goal) {
        this.t[i] = goal > this.t[i]! ? Math.min(1, this.t[i]! + rate) : Math.max(0, this.t[i]! - rate);
        this.place(i);
      }
    }
    this.synced = true;
  }

  /** A new session: the next state is a sync, not a swing. */
  resync(): void {
    this.synced = false;
  }

  /** Swing amount 0 (closed) .. 1 (open), for tests. */
  openness(i: number): number {
    return this.t[i] ?? 1;
  }

  private place(i: number): void {
    const d = this.doors[i]!;
    const a0 = Math.atan2(-d.closedDir[1], d.closedDir[0]);
    const a1 = Math.atan2(-d.openDir[1], d.openDir[0]);
    let delta = a1 - a0;
    if (delta > Math.PI) delta -= Math.PI * 2;
    if (delta < -Math.PI) delta += Math.PI * 2;
    const k = this.t[i]!;
    const eased = k * k * (3 - 2 * k);
    this.q.setFromAxisAngle(this.up, a0 + delta * eased);
    this.m.compose(this.v.set(d.hinge[0], d.hinge[1], d.hinge[2]), this.q, this.s.set(1, 1, 1));
    this.m2.compose(this.v.set(0, 0, 0), this.zero, this.s.set(d.width, d.height, d.thickness));
    const { mesh, at } = this.leaf[i]!;
    mesh.setMatrixAt(at, this.m.multiply(this.m2));
    mesh.instanceMatrix.needsUpdate = true;
  }
}
