import * as THREE from "three";
import type { Role } from "@niddynight/shared";
import { CharacterRig } from "./CharacterRig.js";
import type { MilkPose } from "./milkPose.js";

/** Down onto the stool, and up again (s). */
const SIT = 0.6;
const RISE = 0.35;

/** Our own body in first person while we sit at a cow: arms, hands and knees, seen from where its head is. */
export class MilkerView {
  readonly eye = new THREE.Vector3();
  /** How far the view has moved into that body, 0..1. */
  weight = 0;
  private rig: CharacterRig | null = null;
  private k = 0;
  private readonly from = new THREE.Vector3();

  constructor(private readonly scene: THREE.Scene) {}

  get visible(): boolean {
    return this.rig !== null;
  }

  /** Settling onto the stool. */
  get sitting(): boolean {
    return this.k < 1;
  }

  /** `feet`: where we stand (as we sit down); `stool`: the one we are on, or null once we get up. */
  update(dt: number, milk: MilkPose | null, stool: { x: number; z: number; yaw: number } | null, feet: { x: number; y: number; z: number }, role: Role, color: number): void {
    const on = milk !== null && stool !== null;
    if (on && !this.rig) {
      this.rig = new CharacterRig(role === "hunter" ? "hunter" : "survivor", color, role !== "hunter");
      this.rig.hideHead();
      this.rig.root.rotation.y = stool.yaw;
      this.scene.add(this.rig.root);
      this.from.set(feet.x, feet.y, feet.z);
      this.k = 0;
    }
    const rig = this.rig;
    if (!rig) return;
    this.k = Math.min(1, Math.max(0, this.k + (on ? dt / SIT : -dt / RISE)));
    if (!on && this.k === 0) return this.clear();
    const e = this.k * this.k * (3 - 2 * this.k);
    if (on) rig.root.position.set(stool.x, 0, stool.z).lerp(this.from, 1 - e);
    rig.milk = milk;
    rig.update(dt, 0, false, false);
    rig.eye(this.eye);
    // A little up and back from its face: room to see both hands under the cow.
    const yaw = rig.root.rotation.y;
    this.eye.x += Math.sin(yaw) * 0.2;
    this.eye.z += Math.cos(yaw) * 0.2;
    this.eye.y += 0.06;
    this.weight = e;
  }

  clear(): void {
    this.rig?.dispose();
    this.rig = null;
    this.k = this.weight = 0;
  }
}
