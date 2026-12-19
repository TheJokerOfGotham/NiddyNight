import * as THREE from "three";
import type { Role } from "@niddynight/shared";
import type { HorseView } from "../world/HorseView.js";
import { CharacterRig } from "./CharacterRig.js";

/** Climbing on takes this long (s). */
const CLIMB = 0.45;
/** How much of the horse's own pitch and roll a rider follows; the rest is absorbed by the chest (CharacterRig). */
const FOLLOW = 0.65;
/** The rig's hips over its feet. */
const HIPS = 0.86;
const UP = new THREE.Vector3(0, 1, 0);
const seat = new THREE.Vector3(), off = new THREE.Vector3(), horseQ = new THREE.Quaternion(), ownQ = new THREE.Quaternion(), seatQ = new THREE.Quaternion();

/** How far onto (or, quicker, off) the horse someone is: 0..1. */
export function climb(k: number, on: boolean, dt: number): number {
  return Math.min(1, Math.max(0, k + (on ? dt / CLIMB : -dt / 0.15)));
}

/**
 * Puts a character's root on the horse's back, `k` of the way there from its own place
 * (`at`, the root's position; `yaw`). `feet`: the rig's origin below the root (m, negative down).
 */
export function seatRider(root: THREE.Object3D, horse: HorseView, k: number, at: { x: number; y: number; z: number }, yaw: number, feet: number): void {
  horse.seat.updateWorldMatrix(true, false);
  horse.seat.getWorldPosition(seat);
  horse.seat.getWorldQuaternion(horseQ);
  seatQ.setFromAxisAngle(UP, horse.root.rotation.y).slerp(horseQ, FOLLOW);
  // Hips on the seat.
  seat.sub(off.set(0, feet + HIPS, 0).applyQuaternion(seatQ));
  const e = k * k * (3 - 2 * k);
  root.position.set(at.x, at.y, at.z).lerp(seat, e);
  root.position.y += 0.9 * e * (1 - e);
  root.quaternion.copy(ownQ.setFromAxisAngle(UP, yaw)).slerp(seatQ, e);
}

/**
 * Our own body in first person while we climb onto a horse, cling to it and are thrown off: the
 * character everyone else sees, without its head, and the eye where the head is.
 */
export class RiderView {
  readonly eye = new THREE.Vector3();
  /** How far the view has moved into that body: 0 our usual eye, 1 its head. */
  weight = 0;
  /** "Reduce motion": the view doesn't tumble in a fall, so the body (its chest in our face) isn't drawn then. */
  steady = false;
  private rig: CharacterRig | null = null;
  private k = 0;
  private yaw = 0;
  /** Seconds since we were thrown (Infinity: we weren't). */
  private fell = Infinity;
  private horse: HorseView | null = null;

  constructor(private readonly scene: THREE.Scene) {}

  /** The horse we are on, climbing onto or have just left. */
  get on(): HorseView | null {
    return this.horse;
  }

  /** Still on the way up. */
  get climbing(): boolean {
    return this.k < 1;
  }

  get visible(): boolean {
    return this.rig !== null;
  }

  thrown(seconds: number): void {
    if (!this.rig) return;
    this.fell = 0;
    this.fallFor = seconds;
    this.rig.play("thrown");
  }
  private fallFor = 1;

  /** `feet`: where our own feet are drawn. */
  update(dt: number, horse: HorseView | null, feet: { x: number; y: number; z: number }, yaw: number, role: Role, color: number): void {
    if (horse && !this.rig) {
      this.rig = new CharacterRig(role === "hunter" ? "hunter" : "survivor", color);
      this.rig.hideHead();
      this.scene.add(this.rig.root);
      this.k = 0;
      this.yaw = yaw;
      this.fell = Infinity;
    }
    const rig = this.rig;
    if (!rig) return;
    if (horse) this.horse = horse;
    this.k = climb(this.k, horse !== null, dt);
    this.fell += dt;
    const falling = this.fell < this.fallFor;
    if (!horse && !falling && this.k === 0) { this.clear(); return; }
    rig.riding = horse !== null;
    rig.root.visible = horse !== null || !this.steady;
    rig.mountPitch = this.horse?.pitch ?? 0;
    rig.update(dt, 0, false, false);
    if (this.horse && this.k > 0) {
      if (horse) this.yaw = this.horse.root.rotation.y;
      seatRider(rig.root, this.horse, this.k, feet, this.yaw, 0);
    } else {
      rig.root.position.set(feet.x, feet.y, feet.z);
      rig.root.rotation.set(0, this.yaw, 0);
    }
    rig.eye(this.eye);
    // It starts where we stand, so we are in it at once; out of it as we get up from the fall.
    const up = falling ? Math.max(0, (this.fell / this.fallFor - 0.7) / 0.3) : 0;
    this.weight = horse ? 1 : falling ? 1 - up * up * (3 - 2 * up) : this.k;
  }

  clear(): void {
    this.rig?.dispose();
    this.rig = null;
    this.horse = null;
    this.k = this.weight = 0;
    this.fell = Infinity;
  }
}
