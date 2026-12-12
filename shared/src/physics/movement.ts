import type RAPIER from "@dimforge/rapier3d-compat";
import { MOVEMENT, PLAYER_SHAPE } from "../constants/movement.js";
import { Button, type MoveInput, type MoveState } from "../types/player.js";
import type { PhysicsWorld } from "./world.js";

/**
 * Advances one player by one fixed timestep. This is the ONLY movement code in
 * the project: the server runs it authoritatively and the client runs the exact
 * same function for prediction and for replay during reconciliation. Keeping it
 * a pure function of (state, input, dt, static world) is what makes prediction work.
 *
 * Mutates `state` in place and moves `collider` to the new position.
 */
export function stepMovement(
  phys: PhysicsWorld,
  collider: RAPIER.Collider,
  state: MoveState,
  input: MoveInput,
  dt: number,
): void {
  const b = input.buttons;

  // --- Wish direction from buttons and yaw (yaw 0 looks down -Z). ---
  const fwd = ((b & Button.Forward) !== 0 ? 1 : 0) - ((b & Button.Back) !== 0 ? 1 : 0);
  const strafe = ((b & Button.Right) !== 0 ? 1 : 0) - ((b & Button.Left) !== 0 ? 1 : 0);
  const sin = Math.sin(input.yaw);
  const cos = Math.cos(input.yaw);
  // forward = (-sin, 0, -cos), right = (cos, 0, -sin)
  let wishX = -sin * fwd + cos * strafe;
  let wishZ = -cos * fwd - sin * strafe;
  const wishLen = Math.hypot(wishX, wishZ);
  const wishing = wishLen > 1e-6;
  if (wishing) {
    wishX /= wishLen;
    wishZ /= wishLen;
  }

  const sprinting = wishing && (b & Button.Sprint) !== 0;
  const speed = sprinting ? MOVEMENT.sprintSpeed : MOVEMENT.walkSpeed;
  const targetX = wishX * speed;
  const targetZ = wishZ * speed;

  // --- Horizontal acceleration toward the target velocity (gives smooth start/stop). ---
  const accel = state.grounded ? (wishing ? MOVEMENT.groundAccel : MOVEMENT.groundDecel) : MOVEMENT.airAccel;
  const dvx = targetX - state.vx;
  const dvz = targetZ - state.vz;
  const dvLen = Math.hypot(dvx, dvz);
  const maxDv = accel * dt;
  if (dvLen <= maxDv) {
    state.vx = targetX;
    state.vz = targetZ;
  } else if (state.grounded || wishing) {
    // In the air with no input we keep momentum instead of braking.
    state.vx += (dvx / dvLen) * maxDv;
    state.vz += (dvz / dvLen) * maxDv;
  }

  // --- Vertical: jump and gravity. Holding jump re-jumps on landing. ---
  if (state.grounded && (b & Button.Jump) !== 0) {
    state.vy = MOVEMENT.jumpSpeed;
  }
  state.vy = Math.max(state.vy - MOVEMENT.gravity * dt, -MOVEMENT.maxFallSpeed);

  // --- Collide-and-slide via Rapier's character controller. ---
  const ctrl = phys.controller;
  // Snap-to-ground keeps us glued when walking down steps/slopes, but must be
  // off while rising or it would cancel the jump.
  if (state.vy > 0) ctrl.disableSnapToGround();
  else ctrl.enableSnapToGround(PLAYER_SHAPE.snapToGround);

  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
  const desired = { x: state.vx * dt, y: state.vy * dt, z: state.vz * dt };
  ctrl.computeColliderMovement(collider, desired, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  const moved = ctrl.computedMovement();

  state.x += moved.x;
  state.y += moved.y;
  state.z += moved.z;

  // Horizontal velocity becomes what actually happened, so pushing into a wall
  // does not build up hidden velocity and sliding along it feels right.
  state.vx = moved.x / dt;
  state.vz = moved.z / dt;

  const groundedNow = ctrl.computedGrounded() && state.vy <= 0;
  if (groundedNow) {
    state.vy = 0;
  } else if (state.vy > 0 && moved.y < desired.y - 1e-4) {
    state.vy = 0; // bumped head on a ceiling
  }
  state.grounded = groundedNow;

  // Quantise to float32 to match how the state is serialised (schema float32).
  // The client resets to server values during reconciliation; if the server kept
  // extra double precision internally, replays would diverge by rounding error.
  state.x = Math.fround(state.x);
  state.y = Math.fround(state.y);
  state.z = Math.fround(state.z);
  state.vx = Math.fround(state.vx);
  state.vy = Math.fround(state.vy);
  state.vz = Math.fround(state.vz);

  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
}

/** Whether this input represents sprinting (used for animation/network flags). */
export function isSprinting(input: MoveInput): boolean {
  const b = input.buttons;
  const moving = (b & (Button.Forward | Button.Back | Button.Left | Button.Right)) !== 0;
  return moving && (b & Button.Sprint) !== 0;
}
