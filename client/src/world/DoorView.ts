import * as THREE from "three";
import { BALANCE, type DoorDef, type NetDoor } from "@niddynight/shared";

/**
 * Door leaves: one InstancedMesh (one draw call) of a unit box scaled per door.
 * Each leaf swings about its hinge toward its synced state over a fraction of
 * a second; collision (shared DoorColliders) switches at once. Nothing is
 * allocated per frame.
 */
export class DoorView {
  readonly mesh: THREE.InstancedMesh;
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
    const geo = new THREE.BoxGeometry(1, 1, 1).translate(0.5, 0.5, 0);
    const mat = new THREE.MeshLambertMaterial({ color: 0x6b4a2f, flatShading: true });
    this.mesh = new THREE.InstancedMesh(geo, mat, Math.max(1, doors.length));
    this.mesh.count = doors.length;
    this.mesh.name = "doors";
    this.mesh.frustumCulled = false;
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
    this.mesh.setMatrixAt(i, this.m.multiply(this.m2));
    this.mesh.instanceMatrix.needsUpdate = true;
  }
}
