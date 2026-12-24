import type RAPIER from "@dimforge/rapier3d-compat";
import { HUMAN_MOVE, MOVEMENT, PLAYER_SHAPE, SLIDE, STAMINA, type MoveParams, type PoseProfile, type TipProfile, type VehicleParams } from "../constants/movement.js";
import { POSE, ROLLING, TIPPING } from "../constants/props.js";
import { yawToQuat } from "../map/geometry.js";
import { normalizeAngle } from "../protocols/messages.js";
import { Button, DRIVE_STEPS, type MoveInput, type MoveState } from "../types/player.js";
import { leanOf, poseOffset, poseReach, poseRotation } from "./pose.js";
import type { PhysicsWorld, SlipperyShape } from "./world.js";

/**
 * Advances one player by one fixed timestep. This is the ONLY movement code in
 * the project: the server runs it authoritatively and the client runs the exact
 * same function for prediction and for replay during reconciliation. Keeping it
 * a pure function of (state, input, dt, static world) is what makes prediction work.
 *
 * Mutates `state` in place and moves `collider` to the new position.
 * `params` selects the form: HUMAN_MOVE / HUNTER_MOVE, or a prop's tuning while
 * transformed (the collider passed in is then the prop-shaped one).
 * `ignore` is an optional collider this body passes through. The game no
 * longer passes one: a prop copy appears beside its original and collides with
 * it like any other prop.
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
  // C (Roll) toggles: one press tips a rollable prop into a roll, the next one ends it. A press
  // stays armed while C is held until it does something (so holding C, then moving off, still
  // tips it); `rollHeld` marks a hold that has been used, cleared when C is let go.
  const rollDown = (input.buttons & Button.Roll) !== 0;
  if (!rollDown) state.rollHeld = false;
  const rollPressed = rollDown && !state.rollHeld;
  // The air jump takes a press made on this very step, in any pose or form.
  const jumpDown = (input.buttons & Button.Jump) !== 0;
  const jumpPressed = jumpDown && !state.jumpHeld;
  state.jumpHeld = jumpDown;
  if (params.vehicle) {
    stepVehicle(phys, collider, state, input, dt, params, params.vehicle);
    return;
  }
  const pose = params.pose;
  if (pose) {
    if (state.pose !== POSE.upright) {
      stepStamina(state, params, false);
      stepDown(phys, collider, state, input, dt, params, pose, ignore, rollPressed);
      return;
    }
    setUpright(collider, pose);
  }
  let b = input.buttons;
  const vx0 = state.vx, vz0 = state.vz, grounded0 = state.grounded;

  // --- Head-jump stun (Milestone 8): frozen in place, no jumping, no skill. ---
  if (state.stun > 0) {
    state.stun--;
    b &= ~(Button.Forward | Button.Back | Button.Left | Button.Right | Button.Jump | Button.Sprint | Button.Ability2 | Button.Roll);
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
  // A slam holds the hunter in place for its recovery: no walking, no jumping.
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
  const heading0 = state.heading;
  if (params.turnRate === Infinity) {
    state.heading = input.yaw;
  } else if (wishing) {
    const diff = normalizeAngle(input.yaw - state.heading);
    const maxTurn = params.turnRate * dt;
    state.heading = normalizeAngle(state.heading + (Math.abs(diff) <= maxTurn ? diff : Math.sign(diff) * maxTurn));
  }

  // A box-shaped prop body turns with its heading, but never into a wall or another prop: then it keeps its heading.
  if (pose?.box) {
    if (state.heading !== heading0 && !fits(phys, shapes(phys, pose).uprightProbe, state.x, state.y, state.z, yawToQuat(state.heading), ignore)) state.heading = heading0;
    collider.setRotation(yawToQuat(state.heading));
  }

  const sprinting = wishing && (b & Button.Sprint) !== 0 && canSprint(state, params);
  stepStamina(state, params, sprinting);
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

  // --- Vertical: jump and gravity. Holding jump re-jumps on landing. A jumpSpeed of 0 is a body that can't jump. ---
  const jumped = state.grounded && (b & Button.Jump) !== 0 && params.jumpSpeed > 0;
  // Disguised: one more in the air, on a fresh press (also after walking off a ledge).
  const airJumped = !jumped && !state.grounded && jumpPressed && (b & Button.Jump) !== 0 && !state.airJumped && params.airJumpSpeed > 0;
  if (jumped) {
    state.vy = params.jumpSpeed;
  } else if (airJumped) {
    state.vy = params.airJumpSpeed;
    state.airJumped = true;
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
  // Walking (a direction held) on walkable ground, ask for no downward motion: snap-to-ground keeps the body on the
  // floor (also down steps and slopes). Pushing gravity's little step into the floor it already
  // rests on made Rapier report a zero-distance ground hit now and then and refuse the whole
  // move, so a walking body stopped dead for a tick. Otherwise (standing, coasting to a stop) it
  // keeps the push: a zero or tiny move would make Rapier shove a body out of anything it
  // overlaps, sliding it away unasked.
  // (Too-steep slopes aren't "grounded", so gravity still slides bodies off them.)
  const restOnGround = grounded0 && !jumped && wishing;
  const desired = { x: state.vx * dt, y: restOnGround ? 0 : state.vy * dt, z: state.vz * dt };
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
  const preVx = state.vx, preVz = state.vz;
  const hitWall = touchedWall(ctrl);
  if (!params.slopeKeepsSpeed || hitWall) {
    state.vx = moved.x / dt;
    state.vz = moved.z / dt;
  }

  const groundedNow = !slideOff(phys, collider, state, dt) && ctrl.computedGrounded() && state.vy <= 0;
  if (groundedNow) {
    state.vy = 0;
  } else if (state.vy > 0 && moved.y < desired.y - 1e-4) {
    state.vy = 0; // bumped head on a ceiling
  }
  setGrounded(state, groundedNow);

  // Top-heavy props (a ladder) running into a wall hard enough go over, toward the wall.
  if (pose && params.tip && params.tip.bumpTopple > 0 && hitWall && groundedNow && grounded0) {
    const pre = Math.hypot(preVx, preVz);
    if (pre - Math.hypot(state.vx, state.vz) >= params.tip.bumpTopple) {
      knockOver(state, -preVx / pre, -preVz / pre); // it bounces back off the wall and falls away from it
      quantizeState(state);
      collider.setTranslation({ x: state.x, y: state.y, z: state.z });
      return;
    }
  }

  if (params.tip) {
    const landed = !grounded0 && groundedNow;
    // Only a real landing (from a jump or a drop) can tip it over, not the little hop of a knockback.
    const topple = stepTip(state, params.tip, state.vx - vx0, state.vz - vz0, jumped || airJumped ? { vx: vx0, vz: vz0 } : null, landed && fallSpeed >= TIPPING.toppleMinFall, landed ? Math.min(fallSpeed, TIPPING.maxLandingFall) : 0, dt);
    if (pose && topple) beginFall(state);
    // C (Roll): a rollable prop moving along tips over sideways onto its side and rolls on.
    else if (pose?.rollable && groundedNow && !jumped && !bursting && rollPressed && (b & Button.Roll) !== 0 && Math.hypot(state.vx, state.vz) >= ROLLING.tipIntoRollSpeed * params.walkSpeed) {
      state.rollHeld = true; // this press is used: keep holding C and it rolls on
      // Fall to the side the body already leans toward (or the left of its motion).
      const sp = Math.hypot(state.vx, state.vz);
      let dx = state.vz / sp, dz = -state.vx / sp;
      if (dx * -state.tiltZ + dz * state.tiltX < 0) { dx = -dx; dz = -dz; }
      const t = Math.max(Math.hypot(state.tiltX, state.tiltZ), 0.06);
      state.tiltX = t * dz;
      state.tiltZ = -t * dx;
      state.tiltVX = 2.5;
      state.tiltVZ = 0;
      state.pose = POSE.falling;
      state.poseTicks = 0;
    }
  }

  quantizeState(state);

  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
}

/** After a move: whether it ended standing on something. Only that gives the air jump back (not a wall, a slippery top, a bounce or a new form). */
function setGrounded(state: MoveState, grounded: boolean): void {
  state.grounded = grounded;
  if (grounded) state.airJumped = false;
}

/**
 * Pitch/roll of a transformed prop: tilt about world X (`tiltX`, positive tips
 * the top toward +Z) and world Z (`tiltZ`, positive tips the top toward -X),
 * each a damped spring driven by what a real object would feel:
 *  - horizontal velocity changes (starting, stopping, hitting a wall): the top lags;
 *  - take-off: the base leaves first, the top tips back against the motion;
 *  - in the air: only a weak, lightly damped pull upright, so the prop keeps
 *    turning through the jump (up to its air tilt limit);
 *  - landing: the base stops falling, the top carries on in the direction of travel.
 * Angular velocity and tilt are clamped, and the spring always brings it back
 * upright; once almost still it snaps to exactly upright, so it never drifts.
 * A landing leaning past the critical angle (see TIPPING.toppleLookAhead)
 * returns true: the caller tips the body over.
 */
function stepTip(state: MoveState, tip: TipProfile, dvx: number, dvz: number, takeoff: { vx: number; vz: number } | null, landed: boolean, landingFall: number, dt: number): boolean {
  let wx = state.tiltVX, wz = state.tiltVZ;
  // Inertia: accelerating toward +Z tips the top toward -Z (negative tiltX); toward +X tips it toward -X (positive tiltZ).
  // In the air, steering swings the body round more (nothing underneath holds it).
  const ag = state.grounded ? tip.accelGain : tip.accelGain * TIPPING.airSteerFactor;
  wx += -ag * dvz;
  wz += ag * dvx;
  if (takeoff) {
    wx += -tip.takeoffGain * takeoff.vz;
    wz += tip.takeoffGain * takeoff.vx;
  }
  if (landingFall > 0) {
    wx += tip.landingGain * landingFall * state.vz;
    wz += -tip.landingGain * landingFall * state.vx;
  }
  const air = !state.grounded;
  const k = air ? tip.stiffness * TIPPING.airStiffnessFactor : tip.stiffness;
  const c = air ? tip.damping * TIPPING.airDampingFactor : tip.damping;
  wx += (-k * state.tiltX - c * wx) * dt;
  wz += (-k * state.tiltZ - c * wz) * dt;

  if (landed) {
    // Topple test, before any clamping: where the landing is carrying the lean a
    // moment from now (tilt + rate × look-ahead). Past the critical angle (centre
    // of mass beyond the base edge) it goes over, in that direction.
    const wl = Math.hypot(wx, wz), cap = wl > tip.maxAngVel ? tip.maxAngVel / wl : 1;
    const lx = state.tiltX + wx * cap * TIPPING.toppleLookAhead, lz = state.tiltZ + wz * cap * TIPPING.toppleLookAhead;
    const lean = Math.hypot(lx, lz);
    if (lean >= tip.critical) {
      const nx = lx / lean, nz = lz / lean;
      // Start the fall from the current tilt along that direction (continuous when they agree).
      const t0 = Math.max(0.03, state.tiltX * nx + state.tiltZ * nz);
      state.tiltX = t0 * nx;
      state.tiltZ = t0 * nz;
      state.tiltVX = Math.min(Math.max((wx * nx + wz * nz) * cap, 1.5), ROLLING.maxFallRate);
      state.tiltVZ = 0;
      return true;
    }
  }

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
  } else if (!air && t > tip.groundMaxTilt) {
    // Landed leaning further than the ground allows: no snap, it just can't lean further out.
    const nx = tx / t, nz = tz / t;
    const out = wx * nx + wz * nz;
    if (out > 0) {
      wx -= out * nx;
      wz -= out * nz;
      tx = state.tiltX;
      tz = state.tiltZ;
    }
  }
  // Below ~0.17° and nearly still it is upright (invisibly small, and it stops it creeping forever).
  if (Math.hypot(tx, tz) < 0.003 && Math.hypot(wx, wz) < 0.03) tx = tz = wx = wz = 0;
  state.tiltX = tx;
  state.tiltZ = tz;
  state.tiltVX = wx;
  state.tiltVZ = wz;
  return false;
}

/**
 * Starts tipping over (pose FALLING) from the tilt stepTip left. While falling,
 * the tilt's direction is where the top goes and its size the angle; the fall
 * rate (rad/s) is kept in tiltVX.
 */
function beginFall(state: MoveState): void {
  if (Math.hypot(state.tiltX, state.tiltZ) < 0.02) {
    // Practically upright: fall the way it moves (or toward +Z).
    const sp = Math.hypot(state.vx, state.vz);
    const dx = sp > 1e-3 ? state.vx / sp : 0, dz = sp > 1e-3 ? state.vz / sp : 1;
    state.tiltX = 0.02 * dz;
    state.tiltZ = -0.02 * dx;
  }
  state.pose = POSE.falling;
  state.poseTicks = 0;
}

// ---------------------------------------------------------------------------
// Falling over, lying, rolling and getting up (prop bodies only).
//
// The body's position stays the upright collider's centre ("anchor") in every
// pose, so its base (anchor + form.centerToBase) is on the ground whatever it
// does. Falling, lying and getting up, the controlled collider is the prop's own
// body, leaning exactly as it is drawn (pose.ts). Lying, its axis is along the
// lean direction d; it rolls (if rollable) square to d, with its spin kept in
// `heading` (the copy is drawn yaw-then-tilt, so yaw about its own axis is
// exactly the roll).
// ---------------------------------------------------------------------------

const IDENTITY_ROT = { x: 0, y: 0, z: 0, w: 1 };
const scratchPos = { x: 0, y: 0, z: 0 };
const scratchMove = { x: 0, y: 0, z: 0 };
const down = { x: 0, y: -1, z: 0 };

interface PoseShapes { upright: RAPIER.Shape; leaning: RAPIER.Shape; leaningProbe: RAPIER.Shape; uprightProbe: RAPIER.Shape }
const shapesByProfile = new WeakMap<PoseProfile, PoseShapes>();
/** Which profile's leaning shape (falling, lying, getting up) a collider currently has (absent: its upright form shape). */
const leaningColliders = new WeakMap<RAPIER.Collider, PoseProfile>();
let probeRay: RAPIER.Ray | null = null;
let blocked = false;
const onBlocked = (): boolean => { blocked = true; return false; };

function shapes(phys: PhysicsWorld, p: PoseProfile): PoseShapes {
  let s = shapesByProfile.get(p);
  if (!s) {
    const R = phys.rapier;
    s = {
      upright: p.box ? new R.Cuboid(p.box.hx, p.uprightHalf, p.box.hz) : new R.Cylinder(p.uprightHalf, p.radius),
      leaning: p.lieBox ? new R.Cuboid(p.lieBox.hx, p.length / 2, p.lieBox.hz) : new R.Cylinder(p.length / 2, p.radius),
      // Fit tests use slightly smaller shapes, so resting contact doesn't count as blocked.
      leaningProbe: p.lieBox ? new R.Cuboid(p.lieBox.hx - 0.01, p.length / 2 - 0.01, p.lieBox.hz - 0.01) : new R.Cylinder(p.length / 2 - 0.01, p.radius - 0.01),
      uprightProbe: p.box ? new R.Cuboid(p.box.hx - 0.01, p.uprightHalf - 0.01, p.box.hz - 0.01) : new R.Cylinder(p.uprightHalf - 0.01, p.radius - 0.01),
    };
    shapesByProfile.set(p, s);
  }
  return s;
}

/** Called when a collider is (re)given its form's shape: it is upright again. */
export function resetColliderPose(collider: RAPIER.Collider): void {
  if (!leaningColliders.has(collider)) return;
  leaningColliders.delete(collider);
  collider.setRotation(IDENTITY_ROT);
}

function setUpright(collider: RAPIER.Collider, p: PoseProfile): void {
  if (!leaningColliders.has(collider)) return;
  const s = shapesByProfile.get(p);
  if (s) collider.setShape(s.upright);
  leaningColliders.delete(collider);
  collider.setRotation(IDENTITY_ROT);
}

/** Gives a body that isn't upright its collider, leaning by `tilt` toward (dx, dz), at its state's position. */
function setLeaning(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, p: PoseProfile, dx: number, dz: number, tilt: number): void {
  if (leaningColliders.get(collider) !== p) {
    collider.setShape(shapes(phys, p).leaning);
    leaningColliders.set(collider, p);
  }
  collider.setRotation(poseRotation(p, state.heading, dx, dz, tilt));
  const o = poseOffset(p, state.pose, state.heading, dx, dz, tilt);
  collider.setTranslation({ x: state.x + o.x, y: state.y + o.y, z: state.z + o.z });
}

/**
 * Shapes, turns and places a body's collider as its state says (its pose included), for moving it
 * outside its own step (the body push).
 */
export function placeCollider(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, params: MoveParams): void {
  const p = params.pose;
  if (p && state.pose !== POSE.upright) {
    const { dx, dz, tilt } = leanOf(state);
    setLeaning(phys, collider, state, p, dx, dz, state.pose === POSE.lying ? LYING : tilt);
    return;
  }
  if (p) {
    setUpright(collider, p);
    if (p.box) collider.setRotation(yawToQuat(state.heading));
  } else if (params.vehicle) collider.setRotation(yawToQuat(state.heading));
  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
}
const LYING = Math.PI / 2;

/** There is room for a body leaning like this with its anchor at (x, state.y, z). */
function fitsLeaning(phys: PhysicsWorld, state: MoveState, p: PoseProfile, pose: number, x: number, z: number, dx: number, dz: number, tilt: number, ignore?: RAPIER.Collider): boolean {
  const o = poseOffset(p, pose, state.heading, dx, dz, tilt);
  return fits(phys, shapes(phys, p).leaningProbe, x + o.x, state.y + o.y + 0.01, z + o.z, poseRotation(p, state.heading, dx, dz, tilt), ignore);
}

function fits(phys: PhysicsWorld, shape: RAPIER.Shape, x: number, y: number, z: number, rot: RAPIER.Rotation, ignore?: RAPIER.Collider): boolean {
  blocked = false;
  scratchPos.x = x; scratchPos.y = y; scratchPos.z = z;
  phys.world.intersectionsWithShape(scratchPos, rot, shape, onBlocked, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore);
  return !blocked;
}

/**
 * Driving (the tractor): car controls, independent of the camera. W / S are throttle and
 * brake / reverse, A / D steer (or `input.drive`, the analog version from a controller:
 * half a trigger is half the speed, half the stick half the lock). It turns in arcs, only
 * while rolling. Nothing held: it coasts to a stop. Low things are rolled over; a wall met
 * at an angle turns the nose along it, one met square stops it (steering away swings it
 * round). No jumping, sprinting or skills.
 *
 * The collider is the vehicle's box, turned with its heading (`turnVehicle`).
 */
function stepVehicle(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, input: MoveInput, dt: number, params: MoveParams, v: VehicleParams): void {
  let b = input.buttons;
  let drive = input.drive;
  if (state.stun > 0) {
    state.stun--;
    b = 0;
    drive = undefined;
  }
  if (state.skillCd > 0) state.skillCd--;
  if (state.skillTicks > 0) state.skillTicks--;
  stepStamina(state, params, false);
  const grounded0 = state.grounded;

  // Throttle (+) / brake and reverse (-), and steering (+ = left), each -1..1.
  const throttle = drive ? drive.throttle / DRIVE_STEPS : ((b & Button.Forward) !== 0 ? 1 : 0) - ((b & Button.Back) !== 0 ? 1 : 0);
  const steerIn = drive ? drive.steer / DRIVE_STEPS : ((b & Button.Left) !== 0 ? 1 : 0) - ((b & Button.Right) !== 0 ? 1 : 0);

  // Signed speed along the heading (forward for heading h is (-sin h, -cos h)); negative = reversing.
  let hx = -Math.sin(state.heading), hz = -Math.cos(state.heading);
  let speed = state.vx * hx + state.vz * hz;
  if (state.grounded) {
    // A light touch of the brake still slows it at least as much as coasting.
    const brakeBy = Math.max(v.coast, v.brake * Math.abs(throttle)) * dt;
    if (throttle > 0) {
      // Forward: brake first if rolling backwards; ease off toward top speed (no hard cap feel).
      const top = v.maxSpeed * throttle;
      if (speed < 0) speed = Math.min(0, speed + brakeBy);
      else if (speed > top) speed = Math.max(top, speed - v.coast * dt); // eased off the trigger
      else speed = Math.min(top, speed + v.accel * dt * (1 - 0.55 * (speed / v.maxSpeed)));
    } else if (throttle < 0) {
      // S: brake hard while rolling forward, then reverse (slowly).
      const top = v.reverseSpeed * throttle;
      if (speed > 0.05) speed = Math.max(0, speed - brakeBy);
      else if (speed < top) speed = Math.min(top, speed + v.coast * dt);
      else speed = Math.max(top, speed - v.accel * 0.6 * dt);
    } else {
      speed = speed > 0 ? Math.max(0, speed - v.coast * dt) : Math.min(0, speed + v.coast * dt);
    }
  }

  // Steering: the front wheels turn in (and straighten) at a limited rate; less lock at speed.
  const lock = v.maxSteer + (v.minSteer - v.maxSteer) * Math.min(1, Math.abs(speed) / v.maxSpeed);
  const target = steerIn * lock;
  const rate = (steerIn === 0 || Math.sign(target) !== Math.sign(state.steer) || Math.abs(target) < Math.abs(state.steer) ? v.steerReturn : v.steerRate) * dt;
  state.steer = Math.fround(state.steer + Math.max(-rate, Math.min(rate, target - state.steer)));
  if (Math.abs(state.steer) > lock) state.steer = Math.fround(Math.sign(state.steer) * lock);
  // Bicycle model: it turns only while rolling, along an arc of radius wheelbase / tan(steer)
  // (reversing swings the nose the other way, like a real one).
  const heading0 = state.heading;
  if (state.grounded) state.heading = normalizeAngle(state.heading + (speed / v.wheelbase) * Math.tan(state.steer) * dt);
  turnVehicle(phys, collider, state, v, heading0);

  hx = -Math.sin(state.heading);
  hz = -Math.cos(state.heading);
  if (state.grounded) {
    state.vx = hx * speed;
    state.vz = hz * speed;
  }
  state.vy = Math.max(state.vy - MOVEMENT.gravity * dt, -MOVEMENT.maxFallSpeed);

  const ctrl = phys.controller;
  ctrl.setMinSlopeSlideAngle((params.minSlopeSlideDeg * Math.PI) / 180);
  if (state.vy > 0) ctrl.disableSnapToGround();
  else ctrl.enableSnapToGround(PLAYER_SHAPE.snapToGround);
  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
  // As on foot: driving on the ground asks for no downward motion (snap-to-ground keeps it down).
  const desired = { x: state.vx * dt, y: grounded0 && Math.abs(speed) > 0.05 ? 0 : state.vy * dt, z: state.vz * dt };
  // Big wheels: higher steps than on foot (the controller is shared, so put it back).
  ctrl.enableAutostep(v.stepHeight, PLAYER_SHAPE.minStepWidth, false);
  ctrl.computeColliderMovement(collider, desired, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  ctrl.enableAutostep(PLAYER_SHAPE.maxStepHeight, PLAYER_SHAPE.minStepWidth, false);
  const moved = ctrl.computedMovement();
  const blockedAhead = touchedWall(ctrl);
  if (blockedAhead && grounded0 && Math.hypot(moved.x, moved.z) < 0.5 * Math.hypot(desired.x, desired.z) && rollOver(phys, collider, state, desired.x, desired.z, v)) {
    finishVehicle(collider, state);
    return;
  }
  state.x += moved.x;
  state.y += moved.y;
  state.z += moved.z;
  const groundedNow = ctrl.computedGrounded() && state.vy <= 0;
  if (blockedAhead) {
    if (groundedNow && grounded0) {
      const before = state.heading;
      const kept = scrapeWall(ctrl, state, speed, steerIn, Math.hypot(moved.x, moved.z) / dt, dt, v);
      turnVehicle(phys, collider, state, v, before);
      state.vx = -Math.sin(state.heading) * kept;
      state.vz = -Math.cos(state.heading) * kept;
    } else {
      state.vx = moved.x / dt;
      state.vz = moved.z / dt;
    }
  }
  if (groundedNow) state.vy = 0;
  else if (state.vy > 0 && moved.y < desired.y - 1e-4) state.vy = 0;
  setGrounded(state, groundedNow);
  finishVehicle(collider, state);
}

/** A vehicle never leans or lies; its collider goes where it is now. */
function finishVehicle(collider: RAPIER.Collider, state: MoveState): void {
  state.tiltX = state.tiltZ = state.tiltVX = state.tiltVZ = 0;
  state.pose = state.poseTicks = 0;
  quantizeState(state);
  collider.setTranslation({ x: state.x, y: state.y, z: state.z });
}

/**
 * The controller's own step-up often refuses so wide a box. What blocked a vehicle is no higher
 * than its step height, with room on top: it drives up onto it, at the speed it has. False: a wall.
 */
function rollOver(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, mx: number, mz: number, v: VehicleParams): boolean {
  const half = collider.halfExtents();
  if (!half) return false;
  let box = vehicleBoxes.get(v);
  if (!box) vehicleBoxes.set(v, (box = new phys.rapier.Cuboid(half.x - 0.01, half.y - 0.01, half.z - 0.01)));
  const x = state.x + mx, z = state.z + mz, top = state.y + v.stepHeight, rot = yawToQuat(state.heading);
  if (!fits(phys, box, x, top, z, rot)) return false;
  scratchPos.x = x; scratchPos.y = top; scratchPos.z = z;
  const hit = phys.world.castShape(scratchPos, rot, down, box, 0, v.stepHeight, true, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  if (!hit) return false;
  state.x = x;
  state.y = top - hit.time_of_impact - 0.01 + PLAYER_SHAPE.skin;
  state.z = z;
  state.vy = 0;
  state.grounded = true;
  return true;
}
const vehicleBoxes = new WeakMap<VehicleParams, RAPIER.Shape>();

/**
 * Turns a vehicle's box from `heading0` to its new heading. A corner that would swing into
 * something moves the vehicle over a little first; with no room for that it doesn't turn.
 */
function turnVehicle(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, v: VehicleParams, heading0: number): void {
  if (state.heading !== heading0 && !makeRoom(phys, collider, state, v)) state.heading = heading0;
  collider.setRotation(yawToQuat(state.heading));
}

/** Room for a vehicle's box at its heading, here or (moving it there) a few centimetres away. */
function makeRoom(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, v: VehicleParams): boolean {
  const half = collider.halfExtents();
  if (!half) return true;
  let probe = vehicleProbes.get(v);
  // What it can roll over doesn't keep it from turning: from its step height up, a little slimmer.
  const up = v.stepHeight / 2;
  if (!probe) vehicleProbes.set(v, (probe = new phys.rapier.Cuboid(half.x - 0.01, half.y - up - 0.01, half.z - 0.01)));
  const rot = yawToQuat(state.heading), sin = Math.sin(state.heading), cos = Math.cos(state.heading);
  if (fits(phys, probe, state.x, state.y + up, state.z, rot)) return true;
  for (const d of TURN_SHIFTS) for (const [r, f] of TURN_SIDES) {
    const x = state.x + (cos * r - sin * f) * d, z = state.z + (-sin * r - cos * f) * d;
    if (!fits(phys, probe, x, state.y + up, z, rot)) continue;
    state.x = x;
    state.z = z;
    return true;
  }
  return false;
}
const vehicleProbes = new WeakMap<VehicleParams, RAPIER.Shape>();
/** How far a turning vehicle may be moved over in a tick (m), and which way: (right, forward). */
const TURN_SHIFTS = [0.02, 0.05, 0.09] as const;
const TURN_SIDES = [[1, 0], [-1, 0], [0, -1], [0, 1], [0.7, -0.7], [-0.7, -0.7], [0.7, 0.7], [-0.7, 0.7]] as const;

/**
 * A vehicle rolling at `speed` touched a wall and really moved at `slid` m/s along it. The nose
 * (the tail, in reverse) swings toward the way along the wall while its speed along the wall
 * carries on. Keeping only the part of that along the heading, tick after tick, would bleed it
 * dry and leave it stuck to the wall, too slow to steer off. Turns `state.heading` and returns
 * the speed it keeps along it.
 */
function scrapeWall(ctrl: RAPIER.KinematicCharacterController, state: MoveState, speed: number, steerIn: number, slid: number, dt: number, v: VehicleParams): number {
  const dir = speed < 0 ? -1 : 1;
  const tx = -Math.sin(state.heading) * dir, tz = -Math.cos(state.heading) * dir; // direction of travel
  // The wall it runs into most squarely.
  const minUp = Math.cos((PLAYER_SHAPE.maxSlopeClimbDeg * Math.PI) / 180);
  let into = 0, nx = 0, nz = 0;
  for (let i = 0, n = ctrl.numComputedCollisions(); i < n; i++) {
    const normal = ctrl.computedCollision(i)?.normal1;
    if (!normal || normal.y >= minUp) continue;
    const len = Math.hypot(normal.x, normal.z);
    if (len < 1e-6) continue;
    const d = -(tx * normal.x + tz * normal.z) / len;
    if (d > into) { into = d; nx = normal.x / len; nz = normal.z / len; }
  }
  let kept = Math.min(slid, Math.abs(speed));
  if (into > 0 && Math.abs(speed) > 0.05) {
    // Which way round: where it already slides, or, met square, where the driver steers
    // (+1 turns left, as `heading` grows; reversing, the wheels swing the travel the other way).
    const side = tz * nx - tx * nz;
    const headOn = into > Math.cos((v.headOnDeg * Math.PI) / 180);
    const turn = headOn ? Math.sign(steerIn) * dir : Math.sign(side);
    let left = Math.asin(Math.min(1, into)); // angle still to go to run along the wall
    const along = Math.abs(speed) * Math.cos(left);
    if (turn !== 0) {
      const by = Math.min(left, v.wallTurn * dt);
      left -= by;
      state.heading = normalizeAngle(state.heading + turn * by);
    }
    // Rapier refuses a whole move now and then while in contact: one such tick costs a little
    // speed, only being really blocked (a corner) stops it.
    const real = slid >= along * 0.5 ? slid : Math.max(slid, along * 0.8);
    // The speed along the new heading that has this much along the wall (never a gain).
    kept = Math.min(Math.abs(speed), real / Math.max(Math.cos(left), 0.34));
  }
  return kept * dir;
}

/** Collide-and-slide of the controlled collider (already shaped and placed) by v·dt; returns the movement. */
function slide(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, dt: number, ignore?: RAPIER.Collider): { x: number; y: number; z: number } {
  const ctrl = phys.controller;
  ctrl.setMinSlopeSlideAngle(Math.PI / 2 - 0.01);
  if (state.vy > 0) ctrl.disableSnapToGround();
  else ctrl.enableSnapToGround(PLAYER_SHAPE.snapToGround);
  scratchMove.x = state.vx * dt; scratchMove.y = state.vy * dt; scratchMove.z = state.vz * dt;
  if (ignore) {
    const skip = ignore.handle;
    ctrl.computeColliderMovement(collider, scratchMove, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, (c) => c.handle !== skip);
  } else {
    ctrl.computeColliderMovement(collider, scratchMove, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  }
  return ctrl.computedMovement();
}

/**
 * Nobody stays on top of a `slippery` shape (tree canopies, the corn). A body whose last move left
 * it on one, with nothing else under it, gets a velocity outward and down from the shape's middle
 * (along a wall, if one is in the way), can't hold or climb back, and doesn't count as standing:
 * no jump from there. True if it is sliding. Call it right after the move; `collider` is still
 * shaped for it but not moved.
 */
function slideOff(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, dt: number): boolean {
  if (phys.slippery.size === 0 || state.vy > 0) return false;
  const ctrl = phys.controller, n = ctrl.numComputedCollisions();
  // Away from the middle of what it rests on (of both, between two of them).
  let dx = 0, dz = 0, tx = 0, tz = 0, on = false;
  for (let i = 0; i < n; i++) {
    const c = ctrl.computedCollision(i);
    const top = c?.collider && c.normal1.y > SLIDE.minUp ? phys.slippery.get(c.collider.handle) : undefined;
    if (!top) continue;
    on = true;
    const { x, z } = fromRidge(top, state), d = Math.hypot(x, z);
    if (d < 1e-3) {
      // On the ridge of a long one: off it to a side.
      const l = Math.hypot(top.ax, top.az);
      if (l > 0) { tx = -top.az / l; tz = top.ax / l; }
      continue;
    }
    tx = -z / d; tz = x / d;
    dx += x / d; dz += z / d;
  }
  if (!on) {
    // Balanced on the point, the controller often says "grounded" without naming what on.
    if (!ctrl.computedGrounded()) return false;
    let near: number = SLIDE.reach;
    for (const s of phys.slippery.values()) {
      if (Math.abs(state.x - s.x) > s.ax + s.radius + near || Math.abs(state.z - s.z) > s.az + s.radius + near) continue;
      const { x, z } = fromRidge(s, state), d = Math.hypot(x, z) - s.radius;
      if (d >= near || state.y < s.bottom || state.y > s.top + SLIDE.reach) continue;
      near = d;
      on = true;
      dx = x; dz = z;
    }
    if (!on) return false;
  }
  const at = collider.translation(), m = ctrl.computedMovement();
  // Anything else right under it holds it: the ground beside a pile, a crate, a floor.
  scratchPos.x = at.x + m.x; scratchPos.y = at.y + m.y; scratchPos.z = at.z + m.z;
  const held = phys.world.castShape(scratchPos, collider.rotation(), down, collider.shape, 0, SLIDE.holdWithin, false, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
    undefined, undefined, undefined, (c) => !phys.slippery.has(c.handle));
  if (held) return false;

  const d = Math.hypot(dx, dz);
  if (d > 1e-3) { dx /= d; dz /= d; }
  else if (tx !== 0 || tz !== 0) { dx = tx; dz = tz; } // squarely between two: out to the side
  else { dx = 1; dz = 0; } // exactly on the point
  // Walls in the way: along them. Shut in on two sides (a corner), it is let go: it may jump out.
  let walls = 0;
  for (; ; walls++) {
    scratchMove.x = dx; scratchMove.y = 0; scratchMove.z = dz;
    const wall = phys.world.castShape(scratchPos, collider.rotation(), scratchMove, collider.shape, 0, SLIDE.holdWithin, false, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS,
      undefined, undefined, undefined, (c) => !phys.slippery.has(c.handle));
    if (!wall) break;
    const len = Math.hypot(wall.normal1.x, wall.normal1.z);
    if (walls === 2 || len < 0.1) return false;
    const nx = wall.normal1.x / len, nz = wall.normal1.z / len, into = Math.min(0, dx * nx + dz * nz);
    dx -= nx * into; dz -= nz * into;
    const along = Math.hypot(dx, dz);
    if (along > 0.1) { dx /= along; dz /= along; } else { dx = -nz; dz = nx; } // squarely against it: pick a side
  }
  const out = state.vx * dx + state.vz * dz;
  const speed = Math.min(Math.max(out, SLIDE.minSpeed) + SLIDE.accel * dt, SLIDE.maxSpeed);
  state.vx += dx * (speed - out);
  state.vz += dz * (speed - out);
  // Pressed down between the slope and a wall it would jam, and the controller then refuses every move: a small hop frees it.
  const jammed = Math.hypot(m.x, m.y, m.z) < 1e-3;
  state.vy = jammed ? SLIDE.hop : walls > 0 ? 0 : -speed * SLIDE.fall;
  return true;
}

/** From the nearest point of a slippery shape's ridge (its middle, if it has none) to a body. */
function fromRidge(s: SlipperyShape, at: { x: number; z: number }): { x: number; z: number } {
  const x = at.x - s.x, z = at.z - s.z;
  return { x: x - Math.max(-s.ax, Math.min(s.ax, x)), z: z - Math.max(-s.az, Math.min(s.az, z)) };
}

/** Brakes horizontal velocity by up to `decel`·dt. */
function brake(state: MoveState, decel: number, dt: number): void {
  const sp = Math.hypot(state.vx, state.vz);
  if (sp <= decel * dt) {
    state.vx = state.vz = 0;
  } else {
    const k = (sp - decel * dt) / sp;
    state.vx *= k;
    state.vz *= k;
  }
}

/** Falling (tipping over), lying / rolling, or getting up. */
function stepDown(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, input: MoveInput, dt: number, params: MoveParams, p: PoseProfile, ignore?: RAPIER.Collider, rollPressed = false): void {
  let b = input.buttons;
  if (state.stun > 0) {
    state.stun--;
    b = 0;
  }
  if (state.skillCd > 0) state.skillCd--;
  if (state.skillTicks > 0) state.skillTicks--;
  state.poseTicks = Math.min(state.poseTicks + 1, 60000);

  // Lean direction d (where the top points) and tilt angle.
  let tilt = Math.hypot(state.tiltX, state.tiltZ);
  let dx = tilt > 1e-6 ? -state.tiltZ / tilt : 0, dz = tilt > 1e-6 ? state.tiltX / tilt : 1;

  if (state.pose === POSE.falling || state.pose === POSE.rising) {
    const sp = Math.hypot(state.vx, state.vz);
    const rolls = state.pose === POSE.falling && p.rollable && sp >= ROLLING.minRollSpeed;
    if (rolls) {
      // Turn the axis toward square to the motion, so it rolls on along it.
      let px = -state.vz / sp, pz = state.vx / sp;
      if (px * dx + pz * dz < 0) { px = -px; pz = -pz; }
      const ang = Math.atan2(dx * pz - dz * px, dx * px + dz * pz);
      const turn = Math.max(-ROLLING.fallTurnRate * dt, Math.min(ROLLING.fallTurnRate * dt, ang));
      const c = Math.cos(turn), s = Math.sin(turn);
      const nx = dx * c - dz * s, nz = dx * s + dz * c;
      dx = nx; dz = nz;
      brake(state, p.rollResistance, dt);
    } else if (state.grounded) {
      brake(state, ROLLING.slideDecel, dt);
    }
    let w = state.tiltVX;
    if (state.pose === POSE.falling) {
      w = Math.min(Math.max(w, 1) + p.fallAccel * (0.4 + Math.sin(tilt)) * dt, ROLLING.maxFallRate);
      tilt += w * dt;
    } else {
      w = -ROLLING.riseRate * (0.45 + Math.sin(tilt));
      tilt += w * dt;
    }
    state.vy = Math.max(state.vy - MOVEMENT.gravity * dt, -MOVEMENT.maxFallSpeed);
    // The body leans as far as it is drawn. What its top tips against pushes its foot away; with
    // no room for that either, a falling one rocks back up and a rising one stays on its spot.
    const shown = Math.min(tilt, ROLLING.lieRampFrom);
    let room = false;
    for (const back of TIP_SLIPS) {
      const x = state.x - dx * back, z = state.z - dz * back;
      if (!fitsLeaning(phys, state, p, state.pose, x, z, dx, dz, shown, ignore)) continue;
      state.x = x; state.z = z;
      room = true;
      break;
    }
    if (!room && state.pose === POSE.falling) {
      state.pose = POSE.rising;
      state.poseTicks = 0;
      tilt = Math.min(Math.hypot(state.tiltX, state.tiltZ), ROLLING.lieRampFrom - 0.05);
      w = 0;
    }
    if (room) {
      setLeaning(phys, collider, state, p, dx, dz, shown);
      const moved = slide(phys, collider, state, dt, ignore);
      state.x += moved.x; state.y += moved.y; state.z += moved.z;
      if (touchedWall(phys.controller)) { state.vx = moved.x / dt; state.vz = moved.z / dt; }
      setGrounded(state, !slideOff(phys, collider, state, dt) && phys.controller.computedGrounded() && state.vy <= 0);
      if (state.grounded) state.vy = 0;
    } else {
      state.vx = state.vz = 0;
      if (state.grounded) state.vy = 0;
    }

    if (state.pose === POSE.falling && tilt >= ROLLING.lieRampFrom) {
      if (!lieDown(phys, collider, state, p, dx, dz, ignore)) {
        // No room to lie down here (a wall in the way): it rocks back up instead.
        tilt = ROLLING.lieRampFrom - 0.05;
        state.pose = POSE.rising;
        state.poseTicks = 0;
        w = 0;
      } else {
        quantizeState(state);
        return;
      }
    }
    if (state.pose === POSE.rising && tilt <= p.handoff) {
      // Back upright: the tipping spring takes over with a little swing toward upright.
      state.pose = POSE.upright;
      state.poseTicks = 0;
      state.tiltX = tilt * dz;
      state.tiltZ = -tilt * dx;
      state.tiltVX = -1.2 * dz;
      state.tiltVZ = 1.2 * dx;
      quantizeState(state);
      placeCollider(phys, collider, state, params);
      return;
    }
    state.tiltX = tilt * dz;
    state.tiltZ = -tilt * dx;
    state.tiltVX = w;
    state.tiltVZ = 0;
    quantizeState(state);
    placeCollider(phys, collider, state, params);
    return;
  }

  // ---- Lying (and rolling, if it can) ----
  setLeaning(phys, collider, state, p, dx, dz, LYING);
  // Roll direction e is square to the axis d; spinning about +d by s rolls the body along e at s·r.
  let ex = -dz, ez = dx;
  let fwd = ((b & Button.Forward) !== 0 ? 1 : 0) - ((b & Button.Back) !== 0 ? 1 : 0);
  const strafe = ((b & Button.Right) !== 0 ? 1 : 0) - ((b & Button.Left) !== 0 ? 1 : 0);
  const sin = Math.sin(input.yaw), cos = Math.cos(input.yaw);
  let wishX = -sin * fwd + cos * strafe, wishZ = -cos * fwd - sin * strafe;
  const wishLen = Math.hypot(wishX, wishZ);
  const wishing = wishLen > 1e-6;
  if (wishing) { wishX /= wishLen; wishZ /= wishLen; }
  let vE = state.vx * ex + state.vz * ez;
  let vD = state.vx * dx + state.vz * dz;
  const sp = Math.hypot(state.vx, state.vz);

  if (p.rollable) {
    if (wishing && state.grounded) {
      // Steer: turn the axis so the roll direction (whichever way it rolls) swings toward the input.
      const along = wishX * ex + wishZ * ez;
      const sign = Math.abs(along) > 0.05 ? Math.sign(along) : vE >= 0 ? 1 : -1;
      const rx = ex * sign, rz = ez * sign;
      const ang = Math.atan2(rx * wishZ - rz * wishX, rx * wishX + rz * wishZ);
      // Steering gets harder the faster it rolls (turnLoss: a fast tyre runs away with you).
      const rate = p.rollTurnRate * (1 - p.turnLoss * Math.min(1, Math.abs(vE) / p.maxRollSpeed));
      const turn = Math.max(-rate * dt, Math.min(rate * dt, ang));
      if (Math.abs(turn) > 1e-5) {
        const c = Math.cos(turn), s = Math.sin(turn);
        const ndx = dx * c - dz * s, ndz = dx * s + dz * c;
        // Only if the turned cylinder still fits (its ends sweep sideways).
        if (fitsLeaning(phys, state, p, POSE.lying, state.x, state.z, ndx, ndz, LYING, ignore)) {
          dx = ndx; dz = ndz; ex = -dz; ez = dx;
        }
      }
      // Push along the roll toward the input.
      const push = Math.max(0, wishX * ex * sign + wishZ * ez * sign);
      const target = sign * p.maxRollSpeed * push;
      const dv = target - vE;
      if (push > 0 && Math.sign(dv) === sign) vE += Math.sign(dv) * Math.min(Math.abs(dv), ROLLING.rollAccel * dt);
    }
    if (state.grounded) {
      // Slopes: gravity along the ground accelerates the roll (downhill = where the normal leans).
      const n = groundNormal(phys, state, p, dx, dz, ignore);
      if (n) vE += ROLLING.rollGravity * MOVEMENT.gravity * (n.x * ex + n.z * ez) * dt;
      // Rolling resistance and a little damping: it slows down and stops.
      const res = p.rollResistance * dt;
      vE = Math.abs(vE) <= res ? 0 : vE - Math.sign(vE) * res;
      vE *= 1 - p.rollDamping * dt;
      // Sideways (along the axis) it slides with friction.
      const sd = ROLLING.slideDecel * dt;
      vD = Math.abs(vD) <= sd ? 0 : vD - Math.sign(vD) * sd;
    }
    vE = Math.max(-p.maxRollSpeed, Math.min(p.maxRollSpeed, vE));
    state.vx = ex * vE + dx * vD;
    state.vz = ez * vE + dz * vD;
  } else if (state.grounded) {
    brake(state, ROLLING.slideDecel, dt);
  }

  // Jump: slow (or a body that can't roll) gets up; rolling fast, it hops.
  const jump = state.grounded && (b & Button.Jump) !== 0;
  let rose = false;
  if (jump) {
    if (!p.rollable || sp < ROLLING.standUpSpeed) rose = standUp(phys, collider, state, p, dx, dz, ignore);
    else state.vy = params.jumpSpeed * ROLLING.hopFactor;
  }
  if (rose) {
    quantizeState(state);
    return;
  }

  state.vy = Math.max(state.vy - MOVEMENT.gravity * dt, -MOVEMENT.maxFallSpeed);
  setLeaning(phys, collider, state, p, dx, dz, LYING);
  const moved = slide(phys, collider, state, dt, ignore);
  state.x += moved.x; state.y += moved.y; state.z += moved.z;
  if (touchedWall(phys.controller)) {
    // A wall stops the roll (no bounce: nothing to jitter).
    state.vx = moved.x / dt;
    state.vz = moved.z / dt;
  }
  const groundedNow = !slideOff(phys, collider, state, dt) && phys.controller.computedGrounded() && state.vy <= 0;
  if (groundedNow) state.vy = 0;
  else if (state.vy > 0 && moved.y < state.vy * dt - 1e-4) state.vy = 0;
  setGrounded(state, groundedNow);
  // The spin follows the distance actually rolled (no slip).
  if (p.rollable) state.heading = normalizeAngle(state.heading + (moved.x * ex + moved.z * ez) / p.radius);
  state.tiltX = ROLLING.lieTilt * dz;
  state.tiltZ = -ROLLING.lieTilt * dx;
  state.tiltVX = state.tiltVZ = 0;

  // C again while rolling: it stops and stands back up (if there's room; otherwise it rolls on).
  if (rollPressed && (b & Button.Roll) !== 0 && p.rollable && state.grounded) {
    const vx = state.vx, vz = state.vz;
    state.vx = state.vz = 0;
    if (standUp(phys, collider, state, p, dx, dz, ignore)) {
      state.rollHeld = true;
      quantizeState(state);
      return;
    }
    state.vx = vx;
    state.vz = vz;
  }

  // Lying still for a moment (or landed still after a fall), it gets up by itself.
  if (state.grounded && Math.hypot(state.vx, state.vz) < ROLLING.stillSpeed) {
    if (state.poseTicks >= p.getUpTicks) {
      if (standUp(phys, collider, state, p, dx, dz, ignore)) {
        quantizeState(state);
        return;
      }
      state.poseTicks = p.getUpTicks >> 1; // no room: try again a little later
    }
  } else {
    state.poseTicks = 0;
  }
  quantizeState(state);
  placeCollider(phys, collider, state, params);
}

/**
 * The fall reached the ground: switch to the lying collider. The anchor moves
 * half the length along d, where the fallen body's middle now is (the drawn
 * copy stays put: renderers shift its base back by the same amount); if that
 * spot is blocked, a shorter shift or none at all. False if there is no room.
 */
function lieDown(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, p: PoseProfile, dx: number, dz: number, ignore?: RAPIER.Collider): boolean {
  for (const f of LIE_SHIFTS) {
    const k = (p.length / 2) * f;
    const x = state.x + dx * k, z = state.z + dz * k;
    if (!fitsLeaning(phys, state, p, POSE.lying, x, z, dx, dz, LYING, ignore)) continue;
    state.x = x;
    state.z = z;
    state.pose = POSE.lying;
    state.poseTicks = 0;
    state.tiltX = ROLLING.lieTilt * dz;
    state.tiltZ = -ROLLING.lieTilt * dx;
    state.tiltVX = state.tiltVZ = 0;
    if (p.rollable) {
      // Momentum carries on as rolling along e (square to the axis); sliding along the axis is lost to friction later.
      const ex = -dz, ez = dx;
      const vE = Math.max(-p.maxRollSpeed, Math.min(p.maxRollSpeed, state.vx * ex + state.vz * ez));
      const vD = state.vx * dx + state.vz * dz;
      state.vx = ex * vE + dx * vD;
      state.vz = ez * vE + dz * vD;
    }
    setLeaning(phys, collider, state, p, dx, dz, LYING);
    return true;
  }
  return false;
}
const LIE_SHIFTS = [1, 0.5, 0] as const;
/** How far the foot of a falling body may slip away in a tick when its top tips against something (m). */
const TIP_SLIPS = [0, 0.03, 0.07, 0.12, 0.2] as const;

/**
 * Lying -> getting up: back to the upright collider, standing where its base
 * is (half the length back along d), or failing that where its middle is.
 * False if neither has room (it stays lying and tries again later).
 */
function standUp(phys: PhysicsWorld, collider: RAPIER.Collider, state: MoveState, p: PoseProfile, dx: number, dz: number, ignore?: RAPIER.Collider): boolean {
  const probe = shapes(phys, p).uprightProbe;
  for (const f of STAND_SHIFTS) {
    const k = (p.length / 2) * f;
    const x = state.x + dx * k, z = state.z + dz * k;
    if (!fits(phys, probe, x, state.y + 0.01, z, p.box ? yawToQuat(state.heading) : IDENTITY_ROT, ignore)) continue;
    state.x = x;
    state.z = z;
    state.pose = POSE.rising;
    state.poseTicks = 0;
    state.tiltX = (ROLLING.lieRampFrom - 0.01) * dz;
    state.tiltZ = -(ROLLING.lieRampFrom - 0.01) * dx;
    state.tiltVX = state.tiltVZ = 0;
    setLeaning(phys, collider, state, p, dx, dz, ROLLING.lieRampFrom - 0.01);
    return true;
  }
  return false;
}
const STAND_SHIFTS = [-1, 0, 1] as const;

/** Ground normal under a lying body (null in the air or on nothing). */
function groundNormal(phys: PhysicsWorld, state: MoveState, p: PoseProfile, dx: number, dz: number, ignore?: RAPIER.Collider): { x: number; y: number; z: number } | null {
  if (!probeRay) probeRay = new phys.rapier.Ray({ x: 0, y: 0, z: 0 }, down);
  const o = probeRay.origin;
  o.x = state.x; o.y = state.y + poseReach(p, state.heading, dx, dz) - p.uprightHalf; o.z = state.z;
  const hit = phys.world.castRayAndGetNormal(probeRay, p.radius + 0.25, true, phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore);
  return hit && hit.normal.y > 0.5 ? hit.normal : null;
}

/** Quantise to float32 to match how the state is serialised (schema float32). */
function quantizeState(state: MoveState): void {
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
}

/**
 * Knocks an upright prop body over toward the unit horizontal direction (dx, dz):
 * it starts FALLING from a small lean with some fall rate (then lies, and rolls
 * if it can and is moving). No effect unless it is upright.
 */
export function knockOver(state: MoveState, dx: number, dz: number): void {
  if (state.pose !== POSE.upright) return;
  state.tiltX = Math.fround(0.06 * dz);
  state.tiltZ = Math.fround(-0.06 * dx);
  state.tiltVX = 2.5;
  state.tiltVZ = 0;
  state.pose = POSE.falling;
  state.poseTicks = 0;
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

/** Stamina allows a sprint right now (always, for forms without stamina). */
export function canSprint(state: MoveState, params: MoveParams): boolean {
  return !params.stamina || (!state.winded && state.stamina > 0);
}

/** One tick of sprint stamina: spend while sprinting (survivors only), else refill; running dry leaves you winded. */
function stepStamina(state: MoveState, params: MoveParams, sprinting: boolean): void {
  if (sprinting && params.stamina) {
    state.stamina = Math.max(0, state.stamina - STAMINA.drain);
    if (state.stamina === 0) state.winded = true;
  } else if (state.stamina < STAMINA.full || state.winded) {
    state.stamina = Math.min(STAMINA.full, state.stamina + 1);
    if (state.winded && state.stamina >= STAMINA.recover) state.winded = false;
  }
}

/** Whether this input represents sprinting (used for animation/network flags). */
export function isSprinting(input: MoveInput): boolean {
  const b = input.buttons;
  const moving = (b & (Button.Forward | Button.Back | Button.Left | Button.Right)) !== 0;
  return moving && (b & Button.Sprint) !== 0;
}
