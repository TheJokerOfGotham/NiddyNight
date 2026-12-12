/**
 * Character movement tuning. Shared so client prediction and server simulation
 * produce identical results for identical inputs.
 */
export const MOVEMENT = {
  walkSpeed: 4.5, // m/s
  sprintSpeed: 7.5, // m/s
  groundAccel: 60, // m/s^2 toward target velocity while grounded and pushing a key
  groundDecel: 40, // m/s^2 braking while grounded with no input
  airAccel: 12, // m/s^2 limited air control
  jumpSpeed: 6.5, // initial upward velocity, ~1.05 m jump apex
  gravity: 20, // m/s^2 (snappier than 9.81, typical for games)
  maxFallSpeed: 40,
  /** Pitch is clamped just shy of straight up/down to avoid gimbal flip. */
  pitchLimit: Math.PI / 2 - 0.01,
} as const;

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
