import type { PoseProfile } from "../constants/movement.js";
import { POSE } from "../constants/props.js";
import { quantize } from "../map/geometry.js";

/**
 * Where a prop body's collider is while it falls over, lies, rolls or gets up. One definition for
 * movement, the body push, the collision outlines and (through `poseReach`) the drawn copy, so what
 * collides is what is seen.
 *
 * Rotations and offsets come from trig, so they are quantised: server and client place the same collider.
 */

/** The parts of a body's state that decide its pose. */
export interface PosedState { pose?: number; tiltX?: number; tiltZ?: number; heading?: number }

export interface Quat { x: number; y: number; z: number; w: number }

/**
 * How far a body reaches to its side in the horizontal unit direction (dx, dz): the edge it tips
 * over, and half its height once it lies on that side. Round: its radius. A box: depends on its heading.
 */
export function poseReach(p: PoseProfile, heading: number, dx: number, dz: number): number {
  if (!p.lieBox) return p.radius;
  const c = Math.cos(heading), s = Math.sin(heading);
  return quantize(Math.abs(dx * c - dz * s) * p.lieBox.hx + Math.abs(dx * s + dz * c) * p.lieBox.hz);
}

/** From a lying box's middle straight up to its surface (less than `poseReach` when it lies on an edge). */
function reachAbove(p: PoseProfile, heading: number, dx: number, dz: number): number {
  if (!p.lieBox) return p.radius;
  const c = Math.cos(heading), s = Math.sin(heading);
  const lx = Math.abs(dx * c - dz * s), lz = Math.abs(dx * s + dz * c);
  return Math.min(lx > 1e-6 ? p.lieBox.hx / lx : Infinity, lz > 1e-6 ? p.lieBox.hz / lz : Infinity);
}

/** Lean direction (where the top points) and angle of a tilted body. */
export function leanOf(s: PosedState): { dx: number; dz: number; tilt: number } {
  const tx = s.tiltX ?? 0, tz = s.tiltZ ?? 0, tilt = Math.hypot(tx, tz);
  return tilt > 1e-6 ? { dx: -tz / tilt, dz: tx / tilt, tilt } : { dx: 0, dz: 1, tilt: 0 };
}

/**
 * Collider centre relative to the body's anchor (its upright centre) at a lean. Falling or rising,
 * the anchor is over the base, which rests on its lower edge; lying, it is at the body's middle.
 */
export function poseOffset(p: PoseProfile, pose: number, heading: number, dx: number, dz: number, tilt: number): { x: number; y: number; z: number } {
  if (pose === POSE.upright) return { x: 0, y: 0, z: 0 };
  const reach = poseReach(p, heading, dx, dz);
  if (pose === POSE.lying) return { x: 0, y: reach - p.uprightHalf, z: 0 };
  const s = Math.sin(tilt), out = (p.length / 2) * s;
  return { x: quantize(dx * out), y: quantize(reach * s + (p.length / 2) * Math.cos(tilt) - p.uprightHalf), z: quantize(dz * out) };
}

/** Collider rotation at a lean (a lying body: flat on its side). Round bodies leave their spin out: it changes nothing but float noise. */
export function poseRotation(p: PoseProfile, heading: number, dx: number, dz: number, tilt: number): Quat {
  const s = Math.sin(tilt / 2), x = dz * s, z = -dx * s, w = Math.cos(tilt / 2);
  if (!p.lieBox) return { x: quantize(x), y: 0, z: quantize(z), w: quantize(w) };
  const yy = Math.sin(heading / 2), yw = Math.cos(heading / 2);
  return { x: quantize(x * yw - z * yy), y: quantize(w * yy), z: quantize(x * yy + z * yw), w: quantize(w * yw) };
}

/** Camera pivot of a lying body above its anchor: just under its surface, so it is never inside a wall. */
export function lyingEyeOffset(p: PoseProfile, s: PosedState, belowTop: number): number {
  const { dx, dz } = leanOf(s), h = s.heading ?? 0;
  return poseReach(p, h, dx, dz) - p.uprightHalf + reachAbove(p, h, dx, dz) - belowTop;
}

/** The collider of a body that is not upright, from its state: what to draw or push against. Null when upright. */
export function posedCollider(p: PoseProfile | null | undefined, s: PosedState): { offset: { x: number; y: number; z: number }; rotation: Quat; halfLength: number } | null {
  if (!p || !s.pose) return null;
  const { dx, dz, tilt } = leanOf(s), h = s.heading ?? 0;
  const at = s.pose === POSE.lying ? Math.PI / 2 : tilt;
  return { offset: poseOffset(p, s.pose, h, dx, dz, at), rotation: poseRotation(p, h, dx, dz, at), halfLength: p.length / 2 };
}
