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

/** Tunables of the tipping model (see TipProfile and definePropType()). */
export const TIPPING = {
  /** Gravity used for the restoring torque (m/s²). */
  gravity: 9.8,
  /** Global scales on the physically derived responses. */
  accelScale: 0.08,
  landingScale: 0.05,
  /**
   * Milestone 8: the landing kick is driven by at most this fall speed (m/s), about a
   * 1.2 m drop (the M3–M7 prop jump). Props now jump ~2 m (head-jump), and a landing
   * from there shouldn't snap the copy over harder than a normal hop did.
   */
  maxLandingFall: 7.0,
  takeoffScale: 0.12,
  /** In the air there is no ground to push the prop upright, only a little. */
  airStiffnessFactor: 0.3,
  /**
   * Per size class: `mass` scales how strongly it reacts, `recovery` how hard
   * it rights itself (small things snap back with a wobble, big things settle
   * slowly), plus damping and hard limits on tilt and tilt rate.
   */
  bySize: {
    small: { mass: 1.0, recovery: 3.0, dampingRatio: 0.45, maxTiltDeg: 18, maxAngVel: 5.0 },
    medium: { mass: 0.9, recovery: 2.5, dampingRatio: 0.6, maxTiltDeg: 13, maxAngVel: 3.5 },
    large: { mass: 1.6, recovery: 1.2, dampingRatio: 0.8, maxTiltDeg: 8, maxAngVel: 2.2 },
  },
} as const;

/** Movement by size class (speeds and jumps live in BALANCE.props). Props can't sprint. */
export function propMovement(size: PropSize) {
  const p = BALANCE.props[size];
  return { ...p, sprintSpeed: p.walkSpeed, minSlopeSlideDeg: 89, slopeKeepsSpeed: true };
}
