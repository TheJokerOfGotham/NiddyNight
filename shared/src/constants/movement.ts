/**
 * Character movement tuning. Shared so client prediction and server simulation
 * produce identical results for identical inputs.
 */
import { BALANCE, TESTING_SHORT_TIMERS } from "./balance.js";

export const MOVEMENT = {
  walkSpeed: BALANCE.survivor.walkSpeed, // m/s
  sprintSpeed: BALANCE.survivor.sprintSpeed, // m/s
  groundAccel: 60, // m/s^2 toward target velocity while grounded and pushing a key
  groundDecel: 40, // m/s^2 braking while grounded with no input
  airAccel: 12, // m/s^2 limited air control
  jumpSpeed: 6.5, // initial upward velocity, ~1.05 m jump apex
  gravity: 20, // m/s^2 (snappier than 9.81, typical for games)
  maxFallSpeed: 40,
  /** Pitch is clamped just shy of straight up/down to avoid gimbal flip. */
  pitchLimit: Math.PI / 2 - 0.01,
} as const;

/**
 * Tunables the shared movement step reads. Humans use HUMAN_MOVE; each prop
 * size class has its own set (see constants/props.ts), so a transformed
 * player runs the very same step function with different numbers.
 */
export interface MoveParams {
  walkSpeed: number;
  /** Equal to walkSpeed for forms that cannot sprint. */
  sprintSpeed: number;
  groundAccel: number;
  groundDecel: number;
  airAccel: number;
  jumpSpeed: number;
  /** Upward speed of the one extra jump in the air (disguised survivors); 0 = none. */
  airJumpSpeed: number;
  /** Max body turn rate (rad/s) toward the view yaw while moving. Infinity = faces the camera instantly. */
  turnRate: number;
  /**
   * Ground steeper than this makes the character slide down. Props use ~90°
   * (never slide): a wide flat-bottomed cylinder touching stair edges reports
   * steep contact normals, and sliding on those would push it back down stairs.
   */
  minSlopeSlideDeg: number;
  /**
   * On walkable slopes, keep the intended horizontal speed instead of adopting
   * the slightly shorter slope-projected movement. Humans re-accelerate within
   * a tick anyway (and keep their M1 behaviour bit for bit); slowly
   * accelerating props would otherwise crawl up ramps at a fraction of their
   * speed. Walls still stop the velocity as before.
   */
  slopeKeepsSpeed: boolean;
  /** Visual tipping (pitch/roll) dynamics; null = never tips (humans). */
  tip: TipProfile | null;
  /** Toppling / lying / rolling of a prop body; null = always upright (humans). */
  pose: PoseProfile | null;
  /** Movement skill on Ability2 (F): props burst, the hunter slams; null = none (humans). */
  skill: SkillParams | null;
  /** Sprinting uses stamina (human survivors). Absent / false: unlimited (the hunter; props can't sprint). */
  stamina?: boolean;
  /** A vehicle (the tractor, the pickup): driven, not walked (see stepVehicle). */
  vehicle?: VehicleParams;
}

/** Driving (see stepVehicle): car controls, bicycle-model steering (BALANCE.tractor, BALANCE.truck). */
export interface VehicleParams {
  maxSpeed: number;
  accel: number;
  reverseSpeed: number;
  brake: number;
  coast: number;
  wheelbase: number;
  maxSteer: number;
  minSteer: number;
  steerRate: number;
  steerReturn: number;
  stepHeight: number;
  wallTurn: number;
  headOnDeg: number;
}

/**
 * Sprint stamina in whole units (so client and server agree exactly): a full
 * bar is `full` units, sprinting spends `drain` a tick, resting refills 1 a
 * tick; below `recover` after running dry, no sprint.
 */
export const STAMINA = (() => {
  const s = BALANCE.survivor.stamina;
  const full = s.refillTicks;
  return { full, drain: Math.max(1, Math.round(s.refillTicks / s.sprintTicks)), recover: Math.round(full * s.recoverFraction) };
})();

/**
 * A movement skill, simulated in the shared step (predicted like walking).
 *  - burst: for `ticks`, the target speed is `speed` along the input (or facing) direction;
 *  - slam: the server resolves the shockwave on the tick it starts; for `ticks`
 *    (the recovery) the body is held in place.
 * Both start only on the ground and only when the cooldown is over.
 */
export type SkillParams =
  | { kind: "burst"; ticks: number; cooldownTicks: number; speed: number; accel: number }
  | { kind: "slam"; ticks: number; cooldownTicks: number };

/** A prop's burst, scaled from its walk speed (same feel for every size class). */
export function burstSkill(walkSpeed: number): SkillParams {
  const b = BALANCE.abilities.burst;
  return { kind: "burst", ticks: b.ticks, cooldownTicks: b.cooldownTicks, speed: walkSpeed * b.speedFactor, accel: b.accel };
}

export const SLAM_SKILL: SkillParams = {
  kind: "slam",
  ticks: BALANCE.abilities.slam.recoveryTicks,
  cooldownTicks: BALANCE.abilities.slam.cooldownTicks,
};

/** Testing branch: the slam with the "Short timers" room switch on (same recovery). */
export const SLAM_SKILL_QUICK: SkillParams = { ...SLAM_SKILL, cooldownTicks: TESTING_SHORT_TIMERS.slamCooldownTicks };

/**
 * Pitch/roll dynamics of a transformed prop: a damped spring per world axis
 * (tilt about X and Z). Simulated in the shared movement step, so it is
 * deterministic, predicted and reconciled like position. Visual only: the
 * collider stays upright. Derived from the prop's geometry in catalog.ts.
 */
export interface TipProfile {
  /** Angular velocity gained per m/s of horizontal velocity change (inertia: top lags). */
  accelGain: number;
  /** Angular velocity kick per (m/s of fall speed × m/s of horizontal speed) on landing (top carries on). */
  landingGain: number;
  /** Angular velocity kick per m/s of horizontal speed on take-off (base leaves first, top tips back). */
  takeoffGain: number;
  /** Angular velocity kick per unit of hit strength (hunter knockback). */
  hitGain: number;
  /** Restoring stiffness (rad/s² per rad) on the ground; in the air only `airStiffnessFactor` of it. */
  stiffness: number;
  /** Damping (rad/s² per rad/s). */
  damping: number;
  /** Max tilt from upright (rad): absolute limit (in the air), and the limit on the ground. Max tilt rate (rad/s). */
  maxTilt: number;
  groundMaxTilt: number;
  maxAngVel: number;
  /** Critical tilt (rad): the centre of mass is over the base edge (atan(2r/h)). */
  critical: number;
  /** A hunter's hit knocks it over (top-heavy or round things: ladder, drums, barrels) instead of only tipping it. */
  hitTopple: boolean;
  /** Running into a wall losing at least this much speed (m/s) knocks it over; 0 = never. */
  bumpTopple: number;
}

/**
 * A prop body's toppling and rolling (derived from its collision cylinder in
 * catalog.ts). The body's position stays its "anchor": the upright collider's
 * centre, so the base (anchor + centerToBase) is on the ground in every pose.
 * Falling and lying, the collider leans with it: physics/pose.ts says where.
 */
export interface PoseProfile {
  /** Collision cylinder (radius, height) of the prop itself. A roller that isn't quite round (a keg and its tap): the radius it rolls on. */
  radius: number;
  /** Upright, the body collides as this box (half extents, turned with its heading) instead of the cylinder; null: round. */
  box: { hx: number; hz: number } | null;
  /** Falling and lying: the same box, or null for a cylinder (round props, and everything that rolls). */
  lieBox: { hx: number; hz: number } | null;
  length: number;
  /** Half-height of the upright (controlled, camera-headroom) collider. */
  uprightHalf: number;
  /** Tyres, drums, barrels and other round bodies roll on their side; the rest just lie and slide. */
  rollable: boolean;
  /** Angular acceleration falling over its base edge (rad/s²). */
  fallAccel: number;
  /** Top rolling speed (m/s). */
  maxRollSpeed: number;
  /** Lying still this long (ticks) it gets up by itself. */
  getUpTicks: number;
  /** Tilt (rad) at which a rising prop hands over to the upright spring. */
  handoff: number;
  /** Rolling friction (m/s²) and damping (1/s): low keeps momentum (a drum coasts), high stops it soon. */
  rollResistance: number;
  rollDamping: number;
  /** Steering rate while rolling (rad/s) and how much of it is lost at top speed (0..1: a fast tyre is hard to steer). */
  rollTurnRate: number;
  turnLoss: number;
}

export const HUMAN_MOVE: MoveParams = {
  walkSpeed: MOVEMENT.walkSpeed,
  sprintSpeed: MOVEMENT.sprintSpeed,
  groundAccel: MOVEMENT.groundAccel,
  groundDecel: MOVEMENT.groundDecel,
  airAccel: MOVEMENT.airAccel,
  jumpSpeed: MOVEMENT.jumpSpeed,
  airJumpSpeed: 0,
  turnRate: Infinity,
  minSlopeSlideDeg: 50,
  slopeKeepsSpeed: false,
  tip: null,
  pose: null,
  skill: null,
  stamina: true,
};

/**
 * A downed survivor crawling: the human body at BALANCE.downed.crawlSpeed, no sprint
 * (allowedButtons also masks sprint and jump), no stamina use. Chosen by moveParams().
 */
export const CRAWL_MOVE: MoveParams = {
  ...HUMAN_MOVE,
  walkSpeed: BALANCE.downed.crawlSpeed,
  sprintSpeed: BALANCE.downed.crawlSpeed,
  groundAccel: 12,
  groundDecel: 14,
  stamina: false,
};

/** The hunter: same body as a human, tuned to chase (see BALANCE.hunter); unlimited sprint. */
export const HUNTER_MOVE: MoveParams = {
  ...HUMAN_MOVE,
  walkSpeed: BALANCE.hunter.walkSpeed,
  sprintSpeed: BALANCE.hunter.sprintSpeed,
  skill: SLAM_SKILL,
  stamina: false,
};

/** Testing branch: the hunter with the "Short timers" room switch on. */
export const HUNTER_MOVE_QUICK: MoveParams = { ...HUNTER_MOVE, skill: SLAM_SKILL_QUICK };

/** The hunter with a survivor on their shoulder: BALANCE.carry.speedFactor of either speed, and no jump. Chosen by moveParams(). */
const carryMove = (m: MoveParams): MoveParams => ({ ...m, walkSpeed: m.walkSpeed * BALANCE.carry.speedFactor, sprintSpeed: m.sprintSpeed * BALANCE.carry.speedFactor, jumpSpeed: 0 });
export const HUNTER_CARRY_MOVE: MoveParams = carryMove(HUNTER_MOVE);
export const HUNTER_CARRY_MOVE_QUICK: MoveParams = carryMove(HUNTER_MOVE_QUICK);

/** A driven vehicle's movement: no jumping, sprinting, tipping or skills. */
function vehicleMove(v: VehicleParams): MoveParams {
  const { maxSpeed, accel, reverseSpeed, brake, coast, wheelbase, maxSteer, minSteer, steerRate, steerReturn, stepHeight, wallTurn, headOnDeg } = v;
  return {
    ...HUMAN_MOVE,
    walkSpeed: maxSpeed,
    sprintSpeed: maxSpeed,
    jumpSpeed: 0,
    minSlopeSlideDeg: 89,
    slopeKeepsSpeed: true,
    stamina: false,
    vehicle: { maxSpeed, accel, reverseSpeed, brake, coast, wheelbase, maxSteer, minSteer, steerRate, steerReturn, stepHeight, wallTurn, headOnDeg },
  };
}

/** Sliding off things nobody can stay on (map shapes marked `slippery`: tree canopies, the corn). */
export const SLIDE = {
  /** Speed away from the shape's middle (m/s): at once, its growth (m/s²) and its top. */
  minSpeed: 1.6,
  accel: 9,
  maxSpeed: 4.5,
  /** Downward speed per unit of that: steeper than any slippery slope, so the body stays on it. */
  fall: 1.8,
  /** Upward speed that frees a body jammed between the slope and a wall. */
  hop: 1.2,
  /** Upward part of a contact's normal that counts as resting on the shape (less: it is only touched from the side). */
  minUp: 0.2,
  /** Anything solid this close underneath holds the body up instead (m). */
  holdWithin: 0.1,
  /** A body this near a slippery shape (m, beside or above) may be resting on it. */
  reach: 1.5,
} as const;

/** The tractor (see BALANCE.tractor) and the broken pickup (see BALANCE.truck). */
export const TRACTOR_MOVE: MoveParams = vehicleMove(BALANCE.tractor);
export const TRUCK_MOVE: MoveParams = vehicleMove(BALANCE.truck);

/** Player capsule dimensions (Rapier capsules are defined by half-height + radius). */
export const PLAYER_SHAPE = {
  radius: 0.35,
  halfHeight: 0.55, // cylinder half-height; total height = 2*(halfHeight+radius) = 1.8 m
  /** Camera height above the capsule centre. Centre is at 0.9 m, eyes at ~1.6 m. */
  eyeOffset: 0.7,
  /** Character-controller skin; keeps the shape slightly off surfaces for stable casts. */
  skin: 0.02,
  maxStepHeight: 0.35,
  minStepWidth: 0.2,
  snapToGround: 0.3,
  maxSlopeClimbDeg: 45,
  minSlopeSlideDeg: 50,
} as const;

/** Capsule centre height when standing on y = 0 ground. */
export const PLAYER_CENTER_HEIGHT = PLAYER_SHAPE.halfHeight + PLAYER_SHAPE.radius;
