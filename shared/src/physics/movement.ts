import type RAPIER from "@dimforge/rapier3d-compat";
import { HUMAN_MOVE, MOVEMENT, PLAYER_SHAPE, type MoveParams, type TipProfile } from "../constants/movement.js";
import { TIPPING } from "../constants/props.js";
import { normalizeAngle } from "../protocols/messages.js";
import { Button, type MoveInput, type MoveState } from "../types/player.js";
import type { PhysicsWorld } from "./world.js";

/**
 * Advances one player by one fixed timestep. This is the ONLY movement code in
 * the project: the server runs it authoritatively and the client runs the exact
 * same function for prediction and for replay during reconciliation. Keeping it
 * a pure function of (state, input, dt, static world) is what makes prediction work.
 *
 * Mutates `state` in place and moves `collider` to the new position.
 * `params` selects the form: HUMAN_MOVE / HUNTER_MOVE, or a prop's tuning while
 * transformed (the collider passed in is then the prop-shaped one).
 * `ignore` is a collider this body passes through: a prop copy starts inside
 * the original it copies and must be able to walk out of it.
 */
export function stepMovement(
  phys: PhysicsWorld,
  collider: RAPIER.Collider,
  state: MoveState,
  input: MoveInput,
  dt: number,
  params: MoveParams = HUMAN_MOVE,
  ignore?: RAPIER.Collider,
): void {
  let b = input.buttons;
  const vx0 = state.vx, vz0 = state.vz, grounded0 = state.grounded;

  // --- Head-jump stun (Milestone 8): frozen in place, no jumping, no skill. ---
  if (state.stun > 0) {
    state.stun--;
    b &= ~(Button.Forward | Button.Back | Button.Left | Button.Right | Button.Jump | Button.Sprint | Button.Ability2);
  }

  // --- Movement skill (F): burst for props, slam for the hunter. ---
  const skill = params.skill;
  if (state.skillCd > 0) state.skillCd--;
  if (state.skillTicks > 0) state.skillTicks--;
  if (skill && state.skillTicks === 0 && state.skillCd === 0 && state.grounded && (b & Button.Ability2) !== 0) {
    state.skillTicks = skill.ticks;
    state.skillCd = skill.cooldownTicks;
  }
  const bursting = skill?.kind === "burst" && state.skillTicks > 0;
  // A slam holds the hunter in place for its wind-up and recovery: no walking, no jumping.
  if (skill?.kind === "slam" && state.skillTicks > 0) b &= ~(Button.Forward | Button.Back | Button.Left | Button.Right | Button.Jump | Button.Sprint);

  // --- Wish direction from buttons and yaw (yaw 0 looks down -Z). ---
  let fwd = ((b & Button.Forward) !== 0 ? 1 : 0) - ((b & Button.Back) !== 0 ? 1 : 0);
  const strafe = ((b & Button.Right) !== 0 ? 1 : 0) - ((b & Button.Left) !== 0 ? 1 : 0);
  // A burst with no direction held goes the way the camera faces.
  if (bursting && fwd === 0 && strafe === 0) fwd = 1;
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

  // --- Body heading: instant for humans, rate-limited turn toward the view while moving for props. ---
  if (params.turnRate === Infinity) {
    state.heading = input.yaw;
  } else if (wishing) {
    const diff = normalizeAngle(input.yaw - state.heading);
    const maxTurn = params.turnRate * dt;
    state.heading = normalizeAngle(state.heading + (Math.abs(diff) <= maxTurn ? diff : Math.sign(diff) * maxTurn));
  }

  const sprinting = wishing && (b & Button.Sprint) !== 0;
  const speed = bursting ? (skill as { speed: number }).speed : sprinting ? params.sprintSpeed : params.walkSpeed;
  const targetX = wishX * speed;
  const targetZ = wishZ * speed;

  // --- Horizontal acceleration toward the target velocity (gives smooth start/stop). ---
  const accel = bursting ? (skill as { accel: number }).accel : state.grounded ? (wishing ? params.groundAccel : params.groundDecel) : params.airAccel;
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
  const jumped = state.grounded && (b & Button.Jump) !== 0;
  if (jumped) {
    state.vy = params.jumpSpeed;
  }
  state.vy = Math.max(state.vy - MOVEMENT.gravity * dt, -MOVEMENT.maxFallSpeed);
  const fallSpeed = Math.max(0, -state.vy);

  // --- Collide-and-slide via Rapier's character controller. ---
  const ctrl = phys.controller;
  ctrl.setMinSlopeSlideAngle((params.minSlopeSlideDeg * Math.PI) / 180);
  // Snap-to-ground keeps us glued when walking down steps/slopes, but must be
  // off while rising or it would cancel the jump.
  if (state.vy > 0) ctrl.disableSnapToGround();
  else ctrl.enableSnapToGround(PLAYER_SHAPE.snapToGround);

  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
  const desired = { x: state.vx * dt, y: state.vy * dt, z: state.vz * dt };
  if (ignore) {
    const skip = ignore.handle;
    ctrl.computeColliderMovement(collider, desired, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, (c) => c.handle !== skip);
  } else {
    ctrl.computeColliderMovement(collider, desired, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  }
  const moved = ctrl.computedMovement();

  state.x += moved.x;
  state.y += moved.y;
  state.z += moved.z;

  // Horizontal velocity becomes what actually happened, so pushing into a wall
  // does not build up hidden velocity and sliding along it feels right.
  // (Forms with slopeKeepsSpeed keep their velocity when the only contacts were
  // walkable ground: a slope then doesn't bleed speed every tick.)
  if (!params.slopeKeepsSpeed || touchedWall(ctrl)) {
    state.vx = moved.x / dt;
    state.vz = moved.z / dt;
  }

  const groundedNow = ctrl.computedGrounded() && state.vy <= 0;
  if (groundedNow) {
    state.vy = 0;
  } else if (state.vy > 0 && moved.y < desired.y - 1e-4) {
    state.vy = 0; // bumped head on a ceiling
  }
  state.grounded = groundedNow;

  if (params.tip) {
    stepTip(state, params.tip, state.vx - vx0, state.vz - vz0, jumped ? { vx: vx0, vz: vz0 } : null, !grounded0 && groundedNow ? Math.min(fallSpeed, TIPPING.maxLandingFall) : 0, dt);
  }

  // Quantise to float32 to match how the state is serialised (schema float32).
  // The client resets to server values during reconciliation; if the server kept
  // extra double precision internally, replays would diverge by rounding error.
  state.x = Math.fround(state.x);
  state.y = Math.fround(state.y);
  state.z = Math.fround(state.z);
  state.vx = Math.fround(state.vx);
  state.vy = Math.fround(state.vy);
  state.vz = Math.fround(state.vz);
  state.heading = Math.fround(state.heading);
  state.tiltX = Math.fround(state.tiltX);
  state.tiltZ = Math.fround(state.tiltZ);
  state.tiltVX = Math.fround(state.tiltVX);
  state.tiltVZ = Math.fround(state.tiltVZ);

  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
}

/**
 * Pitch/roll of a transformed prop: tilt about world X (`tiltX`, positive tips
 * the top toward +Z) and world Z (`tiltZ`, positive tips the top toward -X),
 * each a damped spring driven by what a real object would feel:
 *  - horizontal velocity changes (starting, stopping, hitting a wall): the top lags;
 *  - take-off: the base leaves first, the top tips back against the motion;
 *  - landing: the base stops falling, the top carries on in the direction of travel.
 * Angular velocity and tilt are clamped, and the spring always brings it back
 * upright; once almost still it snaps to exactly upright, so it never drifts.
 */
function stepTip(state: MoveState, tip: TipProfile, dvx: number, dvz: number, takeoff: { vx: number; vz: number } | null, landingFall: number, dt: number): void {
  let wx = state.tiltVX, wz = state.tiltVZ;
  // Inertia: accelerating toward +Z tips the top toward -Z (negative tiltX); toward +X tips it toward -X (positive tiltZ).
  wx += -tip.accelGain * dvz;
  wz += tip.accelGain * dvx;
  if (takeoff) {
    wx += -tip.takeoffGain * takeoff.vz;
    wz += tip.takeoffGain * takeoff.vx;
  }
  if (landingFall > 0) {
    wx += tip.landingGain * landingFall * state.vz;
    wz += -tip.landingGain * landingFall * state.vx;
  }
  const k = state.grounded ? tip.stiffness : tip.stiffness * TIPPING.airStiffnessFactor;
  wx += (-k * state.tiltX - tip.damping * wx) * dt;
  wz += (-k * state.tiltZ - tip.damping * wz) * dt;
  const w = Math.hypot(wx, wz);
  if (w > tip.maxAngVel) {
    wx *= tip.maxAngVel / w;
    wz *= tip.maxAngVel / w;
  }
  let tx = state.tiltX + wx * dt, tz = state.tiltZ + wz * dt;
  const t = Math.hypot(tx, tz);
  if (t > tip.maxTilt) {
    // At the limit: clamp, and drop the angular velocity that points further out.
    const nx = tx / t, nz = tz / t;
    tx = nx * tip.maxTilt;
    tz = nz * tip.maxTilt;
    const out = wx * nx + wz * nz;
    if (out > 0) {
      wx -= out * nx;
      wz -= out * nz;
    }
  }
  // Below ~0.17° and nearly still it is upright (invisibly small, and it stops it creeping forever).
  if (Math.hypot(tx, tz) < 0.003 && Math.hypot(wx, wz) < 0.03) tx = tz = wx = wz = 0;
  state.tiltX = tx;
  state.tiltZ = tz;
  state.tiltVX = wx;
  state.tiltVZ = wz;
}

/** Extra angular velocity for a struck prop (top pushed away along unit horizontal direction dx, dz). */
export function applyTipImpulse(state: MoveState, tip: TipProfile, dx: number, dz: number, strength: number): void {
  state.tiltVX = Math.fround(state.tiltVX + tip.hitGain * strength * dz);
  state.tiltVZ = Math.fround(state.tiltVZ - tip.hitGain * strength * dx);
}

/** True if the last controller move touched anything steeper than a climbable slope. */
function touchedWall(ctrl: RAPIER.KinematicCharacterController): boolean {
  const minUp = Math.cos((PLAYER_SHAPE.maxSlopeClimbDeg * Math.PI) / 180);
  for (let i = 0, n = ctrl.numComputedCollisions(); i < n; i++) {
    const c = ctrl.computedCollision(i);
    if (c && c.normal1.y < minUp) return true;
  }
  return false;
}

/** Whether this input represents sprinting (used for animation/network flags). */
export function isSprinting(input: MoveInput): boolean {
  const b = input.buttons;
  const moving = (b & (Button.Forward | Button.Back | Button.Left | Button.Right)) !== 0;
  return moving && (b & Button.Sprint) !== 0;
}
