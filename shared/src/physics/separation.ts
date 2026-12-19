import type RAPIER from "@dimforge/rapier3d-compat";
import { BALANCE } from "../constants/balance.js";
import { PLAYER_SHAPE } from "../constants/movement.js";
import type { FormSpec } from "../props/physics.js";
import type { MoveState } from "../types/player.js";
import type { PhysicsWorld } from "./world.js";

/**
 * Soft body separation (BALANCE.bodyPush). Player colliders stay sensors, so
 * movement, view rays, swings and the head-jump crossing test never see each
 * other; instead, after the bodies have moved, any two that overlap are pushed
 * apart a little, through the character controller so walls still stop them.
 *
 * The server runs it for every pair (authoritative). The client predicts only
 * its own share, against the other bodies where it draws them, and keeps the
 * push with each pending input so a replay after reconciliation repeats it.
 */

/** A body taking part: centre and the horizontal circle / vertical span of its form. */
export interface PushBody {
  x: number;
  z: number;
  /** Absolute bottom and top heights. */
  bottom: number;
  top: number;
  radius: number;
}

/** Horizontal radius and vertical half-span of a form (box props: the longer half side, not the enclosing circle). */
export function pushExtent(form: FormSpec): { radius: number; half: number } {
  const s = form.shape;
  if (s.kind === "capsule") return { radius: s.radius, half: s.halfHeight + s.radius };
  if (s.kind === "cylinder") return { radius: s.radius, half: s.halfHeight };
  return { radius: Math.max(s.hx, s.hz), half: s.halfHeight };
}

/** Fills `out` with the body at a collider centre in a form. */
export function pushBodyAt(form: FormSpec, x: number, y: number, z: number, out: PushBody): PushBody {
  const e = pushExtent(form);
  out.x = x;
  out.z = z;
  out.bottom = y - e.half;
  out.top = y + e.half;
  out.radius = e.radius;
  return out;
}

/**
 * The push on `a` from `b` this tick (a's share, half of the overlap removed),
 * added into `acc`. `tieSign` (+1 / -1) picks a side when the centres coincide.
 */
export function addPush(a: PushBody, b: PushBody, acc: { x: number; z: number }, tieSign = 1): void {
  const bp = BALANCE.bodyPush;
  const vertical = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
  if (vertical <= bp.minVerticalOverlap) return;
  const dx = a.x - b.x, dz = a.z - b.z;
  const d = Math.hypot(dx, dz);
  const overlap = a.radius + b.radius - d;
  if (overlap <= 0) return;
  const k = Math.min((overlap * bp.stiffness) / 2, bp.maxPerTick);
  if (d < 1e-4) {
    acc.x += k * tieSign;
    return;
  }
  acc.x += (dx / d) * k;
  acc.z += (dz / d) * k;
}

/** Caps an accumulated push at BALANCE.bodyPush.maxPerTick. */
export function capPush(acc: { x: number; z: number }): void {
  const m = Math.hypot(acc.x, acc.z), max = BALANCE.bodyPush.maxPerTick;
  if (m > max) {
    acc.x *= max / m;
    acc.z *= max / m;
  }
}

const scratch = { x: 0, y: 0, z: 0 };

/**
 * Moves a body by a horizontal push through the character controller (walls,
 * props and doors stop it; it keeps to the ground). Position only: velocity is
 * untouched. Rounded like the movement step, so server and client agree.
 */
export function applyPush(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, dx: number, dz: number): void {
  if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) return;
  const ctrl = phys.controller;
  ctrl.setMinSlopeSlideAngle((PLAYER_SHAPE.minSlopeSlideDeg * Math.PI) / 180);
  ctrl.enableAutostep(PLAYER_SHAPE.maxStepHeight, PLAYER_SHAPE.minStepWidth, false);
  if (state.grounded) ctrl.enableSnapToGround(PLAYER_SHAPE.snapToGround);
  else ctrl.disableSnapToGround();
  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
  scratch.x = dx;
  scratch.y = 0;
  scratch.z = dz;
  ctrl.computeColliderMovement(collider, scratch, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  const moved = ctrl.computedMovement();
  state.x = Math.fround(state.x + moved.x);
  state.y = Math.fround(state.y + moved.y);
  state.z = Math.fround(state.z + moved.z);
  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
}
