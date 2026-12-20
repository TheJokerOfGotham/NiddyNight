import type RAPIER from "@dimforge/rapier3d-compat";
import { BALANCE } from "../constants/balance.js";
import { PLAYER_SHAPE, type MoveParams } from "../constants/movement.js";
import type { FormSpec, PoseLike } from "../props/physics.js";
import type { MoveState } from "../types/player.js";
import { placeCollider } from "./movement.js";
import { leanOf, poseReach, posedCollider } from "./pose.js";
import { POSE } from "../constants/props.js";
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
 *
 * Animals (the dog, the horses) are solid instead: `addBlock` takes a body that
 * overlaps one all the way out again in the same tick, so nobody walks or drives
 * through them. Predicted and replayed like the push.
 */

/** A body taking part: centre, vertical span and, from above, a circle, or a longer body: a circle drawn along a line. */
export interface PushBody {
  x: number;
  z: number;
  /** Absolute bottom and top heights. */
  bottom: number;
  top: number;
  radius: number;
  /** Half that line, from the centre (absent: a circle). */
  ax?: number;
  az?: number;
}

/** Horizontal radius and vertical half-span of a form (box props: the longer half side, not the enclosing circle). */
export function pushExtent(form: FormSpec): { radius: number; half: number } {
  const s = form.shape;
  if (s.kind === "capsule") return { radius: s.radius, half: s.halfHeight + s.radius };
  if (s.kind === "cylinder") return { radius: s.radius, half: s.halfHeight };
  return { radius: Math.max(s.hx, s.hz), half: s.halfHeight };
}

/**
 * Fills `out` with the body at a collider centre (its anchor) in a form. `pose`: how it stands; a
 * prop falling over, lying or rolling is as long and low as it looks, a vehicle as long as its box.
 */
export function pushBodyAt(form: FormSpec, x: number, y: number, z: number, out: PushBody, pose?: PoseLike): PushBody {
  out.ax = out.az = 0;
  const p = form.params.pose, leaning = pose && posedCollider(p, pose);
  if (p && leaning) {
    const { dx, dz, tilt } = leanOf(pose);
    const t = pose.pose === POSE.lying ? Math.PI / 2 : tilt, sin = Math.sin(t), cos = Math.cos(t);
    const side = poseReach(p, pose.heading ?? 0, dx, dz);
    // Half its size along the lean, square to it, and up.
    const along = leaning.halfLength * sin + side * cos, across = p.lieBox ? poseReach(p, pose.heading ?? 0, -dz, dx) : p.radius;
    const up = leaning.halfLength * cos + side * sin;
    out.x = x + leaning.offset.x;
    out.z = z + leaning.offset.z;
    out.bottom = y + leaning.offset.y - up;
    out.top = y + leaning.offset.y + up;
    out.radius = Math.min(along, across);
    const rest = Math.abs(along - across);
    out.ax = (along > across ? dx : -dz) * rest;
    out.az = (along > across ? dz : dx) * rest;
    return out;
  }
  const e = pushExtent(form);
  if (form.params.vehicle && form.shape.kind === "box") {
    const { hx, hz } = form.shape, h = pose?.heading ?? 0;
    e.radius = hx;
    out.ax = -Math.sin(h) * (hz - hx);
    out.az = -Math.cos(h) * (hz - hx);
  }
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
  const overlap = overlapOf(a, b, tieSign);
  if (overlap <= 0) return;
  const k = Math.min((overlap * bp.stiffness) / 2, bp.maxPerTick);
  acc.x += away.x * k;
  acc.z += away.z * k;
}

/** An animal is solid to `a`: the whole overlap, straight out of it, added into `acc` (at most BALANCE.bodyPush.maxBlock). */
export function addBlock(a: PushBody, animal: PushBody, acc: { x: number; z: number }): void {
  const overlap = overlapOf(a, animal, 1);
  if (overlap <= 0) return;
  const k = Math.min(overlap, BALANCE.bodyPush.maxBlock);
  acc.x += away.x * k;
  acc.z += away.z * k;
}

/** How deep two bodies are in each other from above (<= 0: apart, or one is over the other); `away` then points from b to a. */
function overlapOf(a: PushBody, b: PushBody, tieSign: number): number {
  const vertical = Math.min(a.top, b.top) - Math.max(a.bottom, b.bottom);
  if (vertical <= BALANCE.bodyPush.minVerticalOverlap) return 0;
  const aax = a.ax ?? 0, aaz = a.az ?? 0, bax = b.ax ?? 0, baz = b.az ?? 0;
  let dx = a.x - b.x, dz = a.z - b.z;
  const cx = dx, cz = dz;
  if (aax !== 0 || aaz !== 0 || bax !== 0 || baz !== 0) {
    // The nearest points of the two lines: a.centre + s * a.axis and b.centre + t * b.axis, s and t in [-1, 1].
    const aa = aax * aax + aaz * aaz, bb = bax * bax + baz * baz, ab = aax * bax + aaz * baz;
    const ad = aax * dx + aaz * dz, bd = bax * dx + baz * dz, det = aa * bb - ab * ab;
    let s = det > 1e-9 ? clamp1((ab * bd - bb * ad) / det) : 0;
    const t = bb > 0 ? clamp1((ab * s + bd) / bb) : 0;
    if (aa > 0) s = clamp1((ab * t - ad) / aa);
    dx += aax * s - bax * t;
    dz += aaz * s - baz * t;
  }
  let d = Math.hypot(dx, dz);
  const overlap = a.radius + b.radius - d;
  if (overlap <= 0) return 0;
  // Middle in middle: away from the other's centre, or (the same centre) to a fixed side.
  if (d < 1e-4) { dx = cx; dz = cz; d = Math.hypot(cx, cz); }
  if (d < 1e-4) { dx = tieSign; dz = 0; d = 1; }
  away.x = dx / d;
  away.z = dz / d;
  return overlap;
}
const away = { x: 0, z: 0 };
const clamp1 = (v: number) => Math.max(-1, Math.min(1, v));

/** How far a body has to go this tick to be out of the animals it is in (the first `count`). False: it is in none. */
export function blockPush(body: PushBody, animals: readonly PushBody[], count: number, acc: { x: number; z: number }): boolean {
  acc.x = acc.z = 0;
  for (let i = 0; i < count; i++) addBlock(body, animals[i]!, acc);
  return acc.x !== 0 || acc.z !== 0;
}

/**
 * Whether an animal is solid to this body now. Not to someone stunned (thrown off a horse's back,
 * they still fly through it). A disguised player bumps into one only while moving: a copy shoved
 * aside by an animal, where an original would stand, would give them away.
 */
export function blockedByAnimals(form: FormSpec, state: MoveState): boolean {
  if (state.stun > 0) return false;
  return !form.type || Math.hypot(state.vx, state.vz) >= BALANCE.bodyPush.blockPropSpeed;
}

/** Takes a body out of an animal (the push from `blockPush`). A vehicle loses its speed into it, as against a wall. */
export function applyBlock(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, dx: number, dz: number, params: MoveParams): void {
  applyPush(phys, collider, state, dx, dz, params);
  const d = Math.hypot(dx, dz);
  if (!params.vehicle || d < 1e-6) return;
  const hx = -Math.sin(state.heading), hz = -Math.cos(state.heading);
  const speed = state.vx * hx + state.vz * hz, into = (hx * dx + hz * dz) / d;
  // It keeps its speed along its own heading, less the share that runs into the animal.
  if (speed * into >= 0) return;
  const kept = speed * (1 - into * into);
  state.vx = Math.fround(hx * kept);
  state.vz = Math.fround(hz * kept);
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
export function applyPush(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, dx: number, dz: number, params: MoveParams): void {
  if (Math.abs(dx) < 1e-4 && Math.abs(dz) < 1e-4) return;
  const ctrl = phys.controller;
  ctrl.setMinSlopeSlideAngle((PLAYER_SHAPE.minSlopeSlideDeg * Math.PI) / 180);
  ctrl.enableAutostep(PLAYER_SHAPE.maxStepHeight, PLAYER_SHAPE.minStepWidth, false);
  if (state.grounded) ctrl.enableSnapToGround(PLAYER_SHAPE.snapToGround);
  else ctrl.disableSnapToGround();
  placeCollider(phys, collider, state, params); // in its pose: a rolling body lies lower than it stands
  scratch.x = dx;
  scratch.y = 0;
  scratch.z = dz;
  ctrl.computeColliderMovement(collider, scratch, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  const moved = ctrl.computedMovement();
  state.x = Math.fround(state.x + moved.x);
  state.y = Math.fround(state.y + moved.y);
  state.z = Math.fround(state.z + moved.z);
  placeCollider(phys, collider, state, params);
}

/** An animal's body at a position and heading (0 faces -z): a circle drawn along its back. */
export function animalBody(at: { x: number; y: number; z: number; heading: number }, body: { radius: number; reach: number; height: number }, out: PushBody): PushBody {
  out.x = at.x;
  out.z = at.z;
  out.bottom = at.y;
  out.top = at.y + body.height;
  out.radius = body.radius;
  out.ax = -Math.sin(at.heading) * body.reach;
  out.az = -Math.cos(at.heading) * body.reach;
  return out;
}
