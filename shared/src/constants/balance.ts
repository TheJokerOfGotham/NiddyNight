/**
 * Gameplay balance: every value worth tuning after real playtests, in one place.
 * Shared by client and server (the server is authoritative; the client uses
 * the same numbers for prediction, cooldown display and HUD).
 *
 * Speeds are m/s, times are simulation ticks (60 per second) unless noted.
 */
export const BALANCE = {
  survivor: {
    /** Human-form survivor (unchanged from Milestone 1). */
    walkSpeed: 4.5,
    sprintSpeed: 7.5,
    maxHealth: 100,
  },
  hunter: {
    /** A little faster than a walking survivor; slower than a sprinting one. */
    walkSpeed: 4.9,
    sprintSpeed: 6.4,
  },
  /** Transformed survivors, by prop size class. Faster than M3 so the hunter (4.9/6.4) can be evaded. */
  props: {
    small: { walkSpeed: 4.2, groundAccel: 35, groundDecel: 30, airAccel: 8, jumpSpeed: 7.0, turnRate: 7 },
    medium: { walkSpeed: 3.5, groundAccel: 20, groundDecel: 22, airAccel: 5, jumpSpeed: 6.6, turnRate: 4.5 },
    large: { walkSpeed: 2.8, groundAccel: 12, groundDecel: 14, airAccel: 3, jumpSpeed: 6.2, turnRate: 2.5 },
  },
  melee: {
    /** Reach from the hunter's eye to the target's surface (metres). */
    range: 2.4,
    /** Half-angle of the swing cone around the view direction. */
    coneHalfAngleDeg: 32,
    /** 0.75 s between swings. */
    cooldownTicks: 45,
    /** Three hits from full health eliminate a survivor. */
    damage: 34,
    /** Knockback velocity given to the victim (horizontal along the swing, plus a hop). */
    knockbackHorizontal: 4.5,
    knockbackVertical: 2.5,
    /** Extra tip (angular velocity, rad/s) given to a struck prop, scaled by its tipping profile. */
    knockbackTilt: 3.0,
    /** Whether survivors in human form can be hit (spec: only disguised survivors). */
    canHitHumanSurvivors: false,
  },
  match: {
    minPlayers: 4,
    /** All players ready -> match starts after this countdown (3 s). */
    countdownTicks: 180,
    /** Survivors' head start: the hunter is held (and blinded) this long (20 s). */
    preparationTicks: 20 * 60,
    /** The round proper (9 minutes). */
    roundTicks: 9 * 60 * 60,
    /** Results screen before the room returns to the lobby (10 s). */
    endedHoldTicks: 10 * 60,
  },
  objectives: {
    /** Of the four stations, this many must be completed to open the escape gate. */
    required: 3,
    /** Working time to complete one station (15 s); progress is kept if interrupted. */
    workTicks: 15 * 60,
    /** Max horizontal distance from a station's stand point to work on it (m). */
    range: 1.7,
  },
  downed: {
    /** A downed survivor nobody captures gets up again after this long (30 s)... */
    recoverTicks: 30 * 60,
    /** ...with this much health. */
    recoverHealth: 25,
  },
  capture: {
    /** Hunter's reach from eye to the downed prop (m). */
    range: 2.2,
    /** Channel time (2 s). */
    channelTicks: 2 * 60,
    /** The second capture of the same survivor is permanent. */
    maxCaptures: 2,
    /** Left in the cage this long without rescue, a capture becomes permanent (90 s). */
    cageTimeoutTicks: 90 * 60,
  },
  rescue: {
    /** Max horizontal distance from the cage lock's stand point (m). */
    range: 1.7,
    /** Channel time (5 s); restarts if interrupted. */
    channelTicks: 5 * 60,
    /** Health of a rescued survivor... */
    health: 50,
    /** ...who can't be hurt for this long after release (4 s). */
    protectionTicks: 4 * 60,
  },
  escape: {
    /** Time to stand in the open gate's zone to escape (3 s); leaving the zone restarts it. */
    holdTicks: 3 * 60,
  },
  interaction: {
    /** Moving further than this from where a channel started interrupts it (m). */
    maxDrift: 0.35,
  },
  /** Milestone 6 abilities. Q = ability 1, F = ability 2 (see Button.Ability1/2). */
  abilities: {
    /** Hunter, Q: a pulse that counts disguised survivors nearby (never reveals positions or ids). */
    scan: {
      /** Detection radius around the hunter (3D, metres; through walls). */
      radius: 10,
      cooldownTicks: 25 * 60,
      /** Players this close to the hunter see the pulse sphere (the hunter's model is visible anyway). */
      visibleRadius: 30,
      /** How long the hunter's HUD shows the result (client, seconds). */
      resultSeconds: 3,
    },
    /** Hunter, F: wind-up, shockwave, recovery. The hunter can't move or swing during wind-up and recovery. */
    slam: {
      windupTicks: 36,
      recoveryTicks: 48,
      cooldownTicks: 18 * 60,
      /** Danger radius around the hunter's feet (horizontal, metres); shown to everyone during the wind-up. */
      radius: 4.5,
      /** Max height difference between the hunter's feet and a target's base (no slamming the floor above). */
      maxHeightDiff: 1.6,
      knockbackHorizontal: 6.5,
      knockbackVertical: 4,
      knockbackTilt: 5,
      damage: 10,
      /** A slam never downs: health doesn't go below this. */
      minHealthLeft: 1,
    },
    /** Survivor (disguised), Q: a stationary copy of your current prop, placed beside you. */
    decoy: {
      lifetimeTicks: 45 * 60,
      cooldownTicks: 20 * 60,
      maxActivePerSurvivor: 1,
      maxPerSurvivorPerRound: 2,
      maxActiveTotal: 6,
      /** Tried distances from the survivor (metres), nearest first. */
      placeDistances: [1.3, 1.8, 2.4],
      placeDirections: 12,
      /** Keep-out radii (metres) around objective stands and the cage lock, and margin around the escape zone / door swings. */
      keepOutObjective: 1.8,
      keepOutDoor: 1.4,
      keepOutEscape: 1.0,
      /** A decoy takes hits like a survivor (and freezes, "downed", at zero). */
      health: 100,
    },
    /** Survivor (disguised), F: a short dash. */
    burst: {
      ticks: 18,
      /** Burst speed = the prop's walk speed × this. */
      speedFactor: 2.0,
      /** Acceleration toward burst speed (m/s²): reaches it within a couple of ticks. */
      accel: 160,
      cooldownTicks: 6 * 60,
    },
  },
  environment: {
    door: {
      /** E press within this horizontal distance of the door's centre (metres), with line of sight. */
      range: 1.7,
      toggleCooldownTicks: 30,
      /** Client: visual swing time (s); collision switches immediately. */
      swingSeconds: 0.3,
    },
    lights: {
      range: 1.6,
      /** A group switched off comes back on by itself after this long... */
      offTicks: 40 * 60,
      /** ...flickering for this long. */
      restoreFlickerTicks: 2 * 60,
      toggleCooldownTicks: 10 * 60,
      /** Brief disturbances on events. */
      flickerObjectiveTicks: 60,
      flickerGateTicks: 2 * 60,
      flickerCaptureTicks: 90,
      flickerSlamTicks: 30,
      /** A slam flickers light groups whose light is within this distance (metres). */
      slamFlickerRadius: 12,
    },
    distraction: {
      range: 1.6,
      /** Goes off this long after it is rigged (the survivor can get away). */
      armDelayTicks: 3 * 60,
      deviceCooldownTicks: 45 * 60,
      survivorCooldownTicks: 20 * 60,
      usesPerRound: 4,
    },
  },
  /** Anti-camping: watch meters around the cage and the open gate. */
  camping: {
    cage: { radius: 9, fillTicks: 15 * 60, rescueScale: 0.5 },
    gate: { radius: 12, fillTicks: 20 * 60, escapeScale: 0.5 },
    /** Meters drain at this fraction of the fill rate while the hunter is away. */
    drainFactor: 0.5,
    /** "Guarded" starts at a full meter and ends when it drains below this. */
    releaseBelow: 0.4,
  },
  atmosphere: {
    /** Server-timed distant thunder (everyone hears it together). */
    thunderMinTicks: 45 * 60,
    thunderMaxTicks: 100 * 60,
  },
} as const;

/** Round and interaction durations in ticks. The server may scale them for tests (TEST_HOOKS). */
export interface RoundTiming {
  preparationTicks: number;
  roundTicks: number;
  endedHoldTicks: number;
  objectiveWorkTicks: number;
  captureTicks: number;
  rescueTicks: number;
  escapeTicks: number;
  downedRecoverTicks: number;
  cageTimeoutTicks: number;
}

export const DEFAULT_TIMING: RoundTiming = {
  preparationTicks: BALANCE.match.preparationTicks,
  roundTicks: BALANCE.match.roundTicks,
  endedHoldTicks: BALANCE.match.endedHoldTicks,
  objectiveWorkTicks: BALANCE.objectives.workTicks,
  captureTicks: BALANCE.capture.channelTicks,
  rescueTicks: BALANCE.rescue.channelTicks,
  escapeTicks: BALANCE.escape.holdTicks,
  downedRecoverTicks: BALANCE.downed.recoverTicks,
  cageTimeoutTicks: BALANCE.capture.cageTimeoutTicks,
};

/** Short timings for automated end-to-end tests (server started with TEST_HOOKS=1, room option fastRound). */
export const FAST_TEST_TIMING: RoundTiming = {
  preparationTicks: 3 * 60,
  roundTicks: 150 * 60,
  endedHoldTicks: 5 * 60,
  objectiveWorkTicks: 3 * 60,
  captureTicks: BALANCE.capture.channelTicks,
  rescueTicks: 2 * 60,
  escapeTicks: BALANCE.escape.holdTicks,
  downedRecoverTicks: 30 * 60,
  cageTimeoutTicks: 90 * 60,
};
