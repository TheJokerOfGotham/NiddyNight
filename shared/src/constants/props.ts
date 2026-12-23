import { BALANCE } from "./balance.js";

/** `prop` value of a player in normal (human) form. */
export const NO_PROP = -1;

/** Rules for transforming into props. Shared so the client's crosshair agrees with the server's validation. */
export const PROP_RULES = {
  /** Max distance (metres) from the eye to the point on the prop under the crosshair. */
  transformRange: 4.5,
  /** Minimum time between two form changes (60 ticks/s): stops rapid-click double transforms. */
  cooldownTicks: 30,
  /** Height of the camera's pivot (what it orbits) above the top of the prop while transformed. */
  eyeAboveTop: 0.12,
  /**
   * The controlled collider extends this far above the eye, so the camera is
   * always inside the player's own collision volume and can never end up
   * inside a wall, ceiling or table top (which would expose its interior).
   */
  headroomAboveEye: 0.06,
  /** Free-spot search (transform / return to normal when the exact spot is blocked): ring distances and directions. */
  freeSpotDistances: [0.35, 0.7, 1.1, 1.6, 2.2] as readonly number[],
  freeSpotDirections: 16,
  /**
   * Where a new copy appears: beside its original, never on it. Centre
   * distance = 2·radius (the two cylinders touch) + gap + one of the ring
   * extras; directions are the original's own sides first, then its
   * diagonals, then its front/back, the sides facing the transforming player
   * first. The copy must rest on the original's level (±maxStep).
   */
  copyGap: 0.1,
  copyRingExtras: [0, 0.25, 0.6] as readonly number[],
  copyMaxStep: 0.15,
  /** Steepest ground (rise per metre, ≈ 19°) a copy may appear on: its rim must be supported within this slope. */
  copySlope: 0.35,
  /** Clearance kept from other players' bodies (sensors, so physics queries don't see them). */
  copyPlayerClearance: 0.05,
  /** Third-person camera distance = base + perRadius·radius + perHeight·height (metres). */
  cameraBase: 1.7,
  cameraPerRadius: 2.0,
  cameraPerHeight: 0.6,
  /** The camera stops this far in front of a wall between it and the prop, and never closer than the minimum. */
  cameraWallGap: 0.2,
  /** The camera orbits this far above the prop's pivot, so the crosshair passes over the prop. */
  cameraLift: 0.55,
  cameraMinDistance: 0.35,
} as const;

export type PropSize = "small" | "medium" | "large";

/** Synced per-prop state bits (originals' PropState.flags, copies' and decoys' flags). */
export const PROP_FLAG = {
  /** A cupboard's doors are open. */
  doorsOpen: 1,
} as const;

/** Tunables of the tipping model (see TipProfile and definePropType()). */
export const TIPPING = {
  /** Gravity used for the restoring torque and the topple test (m/s²). */
  gravity: 9.8,
  /** Global scales on the physically derived responses. */
  accelScale: 0.08,
  landingScale: 0.05,
  /**
   * The landing kick is driven by at most this fall speed (m/s). Milestone 8 set
   * 7.0 (about a 1.2 m drop, the old M3–M7 hop) when props started jumping ~2 m.
   * Adapted for the higher jump: a full prop jump lands at ~9.1–9.6 m/s, which is
   * now felt in full; only drops from higher than about 3 m are capped.
   */
  maxLandingFall: 11.0,
  /** Take-off kick (the base leaves first). Raised from 0.12 for livelier jumps. */
  takeoffScale: 0.2,
  /** In the air there is no ground to push the prop upright, only a little (was 0.3). */
  airStiffnessFactor: 0.12,
  /** Air damping as a fraction of ground damping: a prop keeps turning through the jump. */
  airDampingFactor: 0.5,
  /**
   * Topple test on landing: the prop goes over if its lean a moment after
   * touching down (tilt + tilt rate × this look-ahead, in seconds) is past its
   * critical angle, where the centre of mass passes the base edge (atan(2r/h)):
   * tall, narrow props topple far more easily than squat, wide ones.
   */
  toppleLookAhead: 0.15,
  /** Only landings faster than this (m/s, a drop of about 0.9 m or any jump) can topple: a knockback hop can't. */
  toppleMinFall: 6,
  /** In the air, changing direction swings the prop round this many times more than on the ground. */
  airSteerFactor: 6,
  /**
   * Per size class: `mass` scales how strongly it reacts, `recovery` how hard
   * it rights itself (small things snap back with a wobble, big things settle
   * slowly), plus damping and hard limits on tilt and tilt rate. `maxTiltDeg`
   * is the limit on the ground; in the air a prop may tip up to `airMaxTiltDeg`.
   */
  bySize: {
    small: { mass: 1.0, recovery: 3.0, dampingRatio: 0.45, maxTiltDeg: 18, airMaxTiltDeg: 28, maxAngVel: 5.0 },
    medium: { mass: 0.9, recovery: 2.5, dampingRatio: 0.6, maxTiltDeg: 13, airMaxTiltDeg: 24, maxAngVel: 3.5 },
    large: { mass: 1.6, recovery: 1.2, dampingRatio: 0.8, maxTiltDeg: 8, airMaxTiltDeg: 15, maxAngVel: 2.2 },
  },
} as const;

/**
 * Pose of a transformed prop's body (MoveState.pose). Simulated in the shared
 * movement step, so it is predicted and reconciled like position.
 *   UPRIGHT --landing past the topple limit / rollable + C (Roll) while moving--> FALLING
 *   FALLING (tips over its base edge, upright collider) --> LYING (lying collider; rolls if rollable)
 *   LYING --Jump when slow, or lying still a moment--> RISING (upright collider) --> UPRIGHT
 */
export const POSE = { upright: 0, falling: 1, lying: 2, rising: 3 } as const;

/** Toppling, lying and rolling tunables (see stepMovement). */
export const ROLLING = {
  /** Tilt of a lying prop (rad): on its side. */
  lieTilt: Math.PI / 2,
  /**
   * While falling the tilt stays below this; the switch to the lying collider
   * jumps it to lieTilt. Renderers slide the copy's base back by h/2 between
   * the two, which keeps the drawn body continuous when the body's anchor
   * moves to the lying cylinder's centre.
   */
  lieRampFrom: 1.45,
  /** Falling over: angular acceleration about the base edge (× (0.4 + sin tilt)), rad/s², and the top rate. */
  fallAccelScale: 1.0,
  maxFallRate: 8,
  /** A rolling body falling over turns its axis toward square to its motion at most this fast (rad/s). */
  fallTurnRate: 6,
  /** Getting back up: tilt rate (rad/s) and the tilt at which the upright spring takes over (≤ the ground tilt limit). */
  riseRate: 3.2,
  riseHandoffMax: 0.24,
  /** Friction on a falling / lying body sliding (m/s²) and on a rolling body (rolling resistance, m/s²; damping 1/s). */
  slideDecel: 9,
  rollResistance: 1.4,
  rollDamping: 0.15,
  /** Rolling under player control: push acceleration (m/s²), steering rate (rad/s), top speed. */
  rollAccel: 7,
  rollTurnRate: 1.6,
  /**
   * Top rolling speed: the prop's upright walk speed × this (rolling is always faster than
   * walking upright), at most `speedCap`: below the hunter's sprint, so a sprinting
   * hunter always catches a rolling prop (and so never faster than a survivor either).
   */
  speedFactor: 1.35,
  speedCap: BALANCE.hunter.sprintSpeed - 0.4,
  /** Fraction of gravity along a slope that accelerates a roll (a rolling cylinder: 1/(1 + I/mr²) ≈ 0.6). */
  rollGravity: 0.6,
  /** Landing / tipping over with at least this horizontal speed (m/s), a rollable prop rolls on. */
  minRollSpeed: 1.2,
  /** C (Button.Roll) tips a rollable prop over into a roll when it moves at least this fraction of its walk speed. */
  tipIntoRollSpeed: 0.6,
  /** Jump while lying: below this speed (m/s) the prop stands up; faster, a rolling prop hops (× jump speed). */
  standUpSpeed: 1.0,
  hopFactor: 0.5,
  /** Lying this still (m/s) for this long, a prop gets up by itself (ticks). */
  stillSpeed: 0.3,
  getUpTicks: { rollable: 90, other: 45 },
  /** The camera pivot of a lying prop sits this far under the top of its lying body (inside its collider). */
  lyingEyeBelowTop: 0.04,
} as const;

/** Movement by size class (speeds and jumps live in BALANCE.props). Props can't sprint. */
export function propMovement(size: PropSize) {
  const p = BALANCE.props[size];
  return { ...p, airJumpSpeed: p.jumpSpeed * BALANCE.props.airJumpFactor, sprintSpeed: p.walkSpeed, minSlopeSlideDeg: 89, slopeKeepsSpeed: true };
}
