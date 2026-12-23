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
    /**
     * Slow natural recovery of human health (server-side): `perSecond` health
     * points per second, only after `delayTicks` without damage (a hit, a slam,
     * or being rescued / getting up restarts the wait), and only while the
     * survivor is active in a round (never downed, captured or out) and not
     * sprinting (which pauses it without restarting the wait).
     */
    regen: { perSecond: 1, delayTicks: 10 * 60 },
    /**
     * Sprint stamina (human form only): a full bar sprints for `sprintTicks`
     * and refills in `refillTicks` while not sprinting (also while disguised).
     * Running it dry leaves the survivor winded: no sprint until it is back to
     * `recoverFraction`. Without this a sprinting survivor (7.5) always
     * outran the hunter (6.4).
     */
    stamina: { sprintTicks: 4 * 60, refillTicks: 8 * 60, recoverFraction: 0.3 },
  },
  hunter: {
    /** A little faster than a walking survivor; slower than a sprinting one, who can only sprint in bursts (stamina). */
    walkSpeed: 4.9,
    sprintSpeed: 6.4,
  },
  /**
   * Transformed survivors, by prop size class. Props can't sprint; every size
   * stays slower than the hunter walking (4.9), let alone sprinting (6.4).
   * Speeds were 4.2 / 3.5 / 2.8 until the prop-physics update (+0.3 each).
   */
  props: {
    // Milestone 8: props jump high enough to land on the hunter's head (1.8 m): apex ~2.2 / 2.1 / 2.0 m measured
    // (v = sqrt(2 g h), g = 20). Bigger props still jump less high.
    small: { walkSpeed: 4.5, groundAccel: 35, groundDecel: 30, airAccel: 8, jumpSpeed: 9.6, turnRate: 7 },
    medium: { walkSpeed: 3.8, groundAccel: 20, groundDecel: 22, airAccel: 5, jumpSpeed: 9.35, turnRate: 4.5 },
    large: { walkSpeed: 3.1, groundAccel: 12, groundDecel: 14, airAccel: 3, jumpSpeed: 9.1, turnRate: 2.5 },
    /**
     * Double jump: once in the air a disguised survivor may jump again (a fresh press), at this
     * fraction of their size's jumpSpeed. One more only after standing on something again.
     */
    airJumpFactor: 0.75,
  },
  /**
   * A disguise's own health pool, by size: a small prop is hard to hit, a large one easy.
   * While disguised every kind of damage comes off this pool alone, never off the human
   * health: 1 / 2 / 3 swings break a small / medium / large disguise. Empty, the survivor is
   * forced back to human form; damage beyond what was left in the pool is lost.
   */
  propHealth: {
    small: 30,
    medium: 60,
    large: 90,
    /** A broken disguise costs this much human health (milk first), and never takes it below 1: only a hit on the human downs. */
    breakPenalty: 20,
    /** A worn disguise stays worn through reverting and transforming again, until this long without damage (10 s) or a break. */
    mendTicks: 10 * 60,
    /** After a disguise breaks, no new disguise for this long (5 s): no instant re-disguise. */
    breakLockoutTicks: 5 * 60,
  },
  /**
   * Bodies don't overlap (see physics/separation.ts): two players, disguised or not, and decoys
   * that touch are pushed apart a little each tick, so walking into someone shoves both of you,
   * and against a wall you only squeeze past slowly. Soft, so nobody can wall off a doorway.
   */
  bodyPush: {
    /** Share of the overlap removed per tick, split between the two bodies. */
    stiffness: 0.8,
    /** Most one body is pushed in a tick (metres): 3.6 m/s, under walking pace (4.5 m/s), so a body pinned against a wall can still be squeezed past. */
    maxPerTick: 0.06,
    /** Bodies must overlap vertically by more than this (metres): a prop on the hunter's head (head-jump) isn't pushed off. */
    minVerticalOverlap: 0.35,
    /** The dog and the horses are solid: whoever runs into one is put back outside at once, at most this far in a tick (metres; a tractor does 0.19). */
    maxBlock: 0.25,
    /** A disguised player bumps into an animal only while moving at least this fast (m/s); standing still, nothing about the copy changes. */
    blockPropSpeed: 0.5,
  },
  melee: {
    /** Reach from the hunter's eye to the target's surface (metres). */
    range: 2.4,
    /** Half-angle of the swing cone around the view direction. */
    coneHalfAngleDeg: 32,
    /** 0.75 s between swings. */
    cooldownTicks: 45,
    /** Three hits from full health down a survivor in human form; a disguise has its own pool (propHealth). */
    damage: 34,
    /** Knockback velocity given to the victim (horizontal along the swing, plus a hop). */
    knockbackHorizontal: 4.5,
    knockbackVertical: 2.5,
    /** Extra tip (angular velocity, rad/s) given to a struck prop, scaled by its tipping profile. */
    knockbackTilt: 3.0,
    /** Whether survivors in human form can be hit (full damage). */
    canHitHumanSurvivors: true,
    /**
     * Forgiveness: the target's body counts as this much wider (m) and this much taller at
     * the top and bottom (m) when judging reach and angle. Line of sight is still tested to
     * the real body, so the padding never reaches through a wall or a door.
     */
    reachPadding: 0.12,
    verticalTolerance: 0.15,
    /** Aim assist: within this distance (m) the swing angle widens to this half-angle. No camera movement. */
    assistRange: 1.8,
    assistConeHalfAngleDeg: 42,
    /**
     * Swept hit test: a swing is checked against where each survivor was over the last
     * this-many server ticks (100 ms), not only on this tick, so a fast mover can't slip
     * through between ticks and what the hunter saw (others are drawn ~100 ms in the past)
     * still counts. Fixed by the server, never claimed by the client. 0 = this tick only.
     */
    sweepTicks: 6,
    /**
     * The window above is moved back (not widened) by the hunter's ping, which the server measures,
     * up to this many ticks (150 ms). Higher is fairer to a hunter on a slow connection and less
     * so to survivors, who are hit where they were that much longer ago. 0 = ignore ping.
     */
    maxPingTicks: 9,
  },
  match: {
    /** One hunter and one survivor are enough to play. */
    minPlayers: 2,
    /** All players ready -> match starts after this countdown (3 s). */
    countdownTicks: 180,
    /** Survivors' head start: the hunter is held (and blinded) this long (20 s). */
    preparationTicks: 20 * 60,
    /** The round proper (9 minutes). */
    roundTicks: 9 * 60 * 60,
    /** Results screen before the room returns to the lobby (10 s). */
    endedHoldTicks: 10 * 60,
  },
  /** Where players appear (server/src/systems/SpawnSystem.ts; the points are in map/farm/farmMap.ts). */
  spawn: {
    /** Every survivor starts a match at least this far (m, across the ground) from the hunter. */
    hunterDistance: 25,
    /** A lobby spawn point is taken when someone is closer to it than their two bodies plus this (m). */
    clearance: 0.3,
    /** With every point taken: free ground is looked for this far (m) around them. */
    fallbackRadius: 6,
  },
  objectives: {
    /** Of the seven machines, this many must be repaired to open both escape doors (Milestone 8). */
    required: 5,
    /** Working time to repair one machine alone (90 s), skill checks aside; progress is kept if interrupted. */
    workTicks: 90 * 60,
    /** Max horizontal distance from a machine's stand point to work on it (m). */
    range: 1.7,
    /** How many survivors can work one machine at once... */
    maxWorkers: 4,
    /**
     * ...and how much work each adds per tick when two or more work together (alone: 1):
     * 90 s alone, 56 s with two, 37.5 s with three, 28 s with four.
     */
    pairRate: 0.8,
  },
  /**
   * Skill checks (Milestone 8). While a survivor works on a machine, every
   * `intervalTicks` (± jitter) of their work a needle sweeps along an arc; a
   * fresh press of E with the needle inside the highlighted window succeeds.
   * The needle's position is defined on the player's input-frame timeline (see
   * RoundSystem), so the server judges exactly the frame the press was in.
   */
  skillCheck: {
    intervalTicks: 4 * 60,
    jitterTicks: 60,
    /** Frames between the check starting and the needle moving (covers the network round trip). */
    leadFrames: 40,
    /** Frames for the needle to sweep the whole arc (1.1 s). */
    travelFrames: 66,
    /** Window size as a fraction of the arc, and where it may start. */
    windowSize: 0.16,
    windowMin: 0.42,
    windowMax: 0.8,
    /** Harder as the round goes on: per machine already repaired, the window shrinks and the needle speeds up by these fractions. */
    shrinkPerDone: 0.06,
    speedupPerDone: 0.05,
    /** Success adds this fraction of a machine's work; failure removes this much. */
    successBonus: 0.04,
    failPenalty: 0.1,
    /** How long the hunter's HUD marks a machine after a failed check (seconds). */
    failRevealSeconds: 6,
  },
  /**
   * Head-jump. A disguised survivor landing on the hunter's head stuns the
   * hunter, who drops the survivor they are carrying, if any (freed on the
   * spot). It never frees anyone from a prison. With the hunter immune or
   * already stunned, or the jumper cooling down, it's only a bonk.
   */
  headJump: {
    /** Stun length: exactly 3 s. */
    stunTicks: 3 * 60,
    /** After a stun ends, a short grace (3 s) before the hunter can be stunned again (no back-to-back chains). */
    immunityTicks: 3 * 60,
    /** Per survivor: time between successful head-jumps. */
    cooldownTicks: 30 * 60,
    /** The prop's base must pass down through this height below the top of the hunter's head (head and shoulders). */
    crownDrop: 0.3,
    /** Horizontal overlap: centre distance at most hunter radius + this fraction of the prop's radius (a shoulder or the hat brim counts). */
    overlap: 1.2,
    /** Minimum downward speed when crossing (m/s): a short hop off a crate onto them counts, sliding past doesn't. */
    minFallSpeed: 0.5,
    /**
     * A landing also counts where the jumper saw the hunter: others are drawn ~100 ms late, plus the
     * jumper's ping as the server measures it, up to this many ticks (150 ms). Higher is fairer to a
     * survivor on a slow connection, and stuns the hunter further behind where they are now.
     */
    maxPingTicks: 9,
    /** The jumper bounces off the head. */
    bounceSpeed: 6.0,
  },
  /**
   * The barn tractor: each survivor may drive it once a round (in normal form). Much faster
   * than the hunter's sprint, driven like a car (W throttle, S brake / reverse, A/D steer the
   * front wheels): it turns in arcs, never on the spot. A ride ends when the fuel runs out,
   * the driver gets off, or the hunter hits it (the driver is thrown off hurt).
   */
  tractor: {
    /** Top speed (m/s): the hunter sprints at 6.4. */
    maxSpeed: 11.5,
    /** Throttle (m/s²; eases off toward top speed), reverse top speed (m/s). */
    accel: 5.5,
    reverseSpeed: 4.5,
    /** S while rolling forward (or W while reversing), and coasting with nothing held (m/s²). */
    brake: 11,
    coast: 3,
    /** Front-to-rear axle distance (m): turning radius = wheelbase / tan(steer). */
    wheelbase: 2.4,
    /** Steering lock (rad) at a crawl and at top speed (less lock when fast: wide, stable arcs). */
    maxSteer: 0.62,
    minSteer: 0.2,
    /** How fast the wheels turn in (rad/s) and straighten back when A/D is let go. */
    steerRate: 2.2,
    steerReturn: 3.2,
    /** Rolls over things this high (m) instead of stopping dead at them (people step 0.35). */
    stepHeight: 0.45,
    /**
     * Scraping a wall: the nose swings round along it at up to this rate (rad/s) and it keeps its
     * speed along the wall. Within `headOnDeg` of square it just stops, unless steering away.
     */
    wallTurn: 2.6,
    headOnDeg: 20,
    /** Fuel per ride (20 s of driving). */
    fuelTicks: 20 * 60,
    /** A hunter's hit on the tractor throws the driver off with this much damage. */
    knockOffDamage: 45,
    /** Getting on: within this distance (m) of the tractor's middle. */
    mountRange: 2.8,
  },
  /**
   * The broken pickup by the backyard: one ride a round for the whole team, then its engine
   * dies for good. Slower and lazier than the tractor (still quicker than the hunter's 6.4
   * sprint), and so loud that nearly the whole farm hears where it is. A hit on the driver
   * costs `tractor.knockOffDamage`. Same meaning per field as the tractor's.
   */
  truck: {
    maxSpeed: 8.5,
    accel: 4,
    reverseSpeed: 3,
    brake: 9,
    coast: 2.5,
    wheelbase: 2.9,
    maxSteer: 0.62,
    minSteer: 0.24,
    steerRate: 1.8,
    steerReturn: 2.8,
    stepHeight: 0.45,
    wallTurn: 2.2,
    headOnDeg: 20,
    /** The engine's whole life (30 s). Getting off or being hit kills it early. */
    fuelTicks: 30 * 60,
    /** Longer than the tractor, so it is reached from a little further out. */
    mountRange: 3.2,
    /** Lobby warm-up: the dead engine can be cranked again after this long (10 s). */
    warmupRestTicks: 10 * 60,
    /** The engine is heard this far (m), so the driver's body is sent this far too. */
    earshot: 120,
  },
  /** The farm dog (DogSystem). It bothers survivors only, one at a time, and never downs anyone. */
  dog: {
    /** Chasing: between a survivor's walk (4.5) and sprint (7.5), so sprinting always gets away. */
    chaseSpeed: 5.6,
    walkSpeed: 1.3,
    /** Trotting home after a chase. */
    returnSpeed: 2.2,
    accel: 14,
    /** How fast it turns (rad/s). */
    turnRate: 8,
    /** It roams within this of the yard's middle (m). */
    roamRadius: 12,
    /** It notices a survivor this close with nothing solid between them (m)... */
    noticeRange: 8,
    /** ...but a disguised one only while they move faster than this (m/s). */
    noticePropSpeed: 0.5,
    /** It stands and growls this long before it runs (0.6 s): the warning. */
    alertTicks: 36,
    /** It gives up on a survivor this far from it (m), or this far from the yard's middle. */
    loseRange: 14,
    leash: 26,
    /** It also gives up on a disguised survivor who holds still this long (1.5 s), */
    loseStillTicks: 90,
    /** on one it can't get at (up on something, indoors) for this long (4 s), */
    unreachableTicks: 4 * 60,
    /** and gets tired after this long whatever happens (25 s). */
    maxChaseTicks: 25 * 60,
    /** After a chase it ignores everyone for this long (6 s). */
    calmTicks: 6 * 60,
    biteDamage: 5,
    /** Between bites (1.5 s); it stands still for the first part, which is the chance to run. */
    biteEveryTicks: 90,
    biteRecoverTicks: 36,
    /** From the survivor's surface (m). */
    biteReach: 0.8,
    /** Bites on a human never take health below this (on a disguise they wear its pool), and the dog loses interest in anyone at it. */
    minHealth: 10,
    /** How far its barking carries (m): the hunter is sent the dog this far away, or in plain sight. */
    earshot: 40,
  },
  /** The two horses in the field (HorseSystem). Nobody gets to ride them. */
  horse: {
    walkSpeed: 1.3,
    trotSpeed: 3.6,
    boltSpeed: 8.5,
    accel: 9,
    /** rad/s. */
    turnRate: 2.6,
    /** E works this close to the horse's middle (m). */
    mountRange: 2,
    /** Whoever gets on climbs up (0.5 s) and clings on while it bucks: 2.5 s in all... */
    mountTicks: 30,
    buckTicks: 150,
    /** ...spinning and shuffling this fast (rad/s, m/s)... */
    buckSpin: 2,
    buckSpeed: 0.9,
    /** ...then it rears (1.2 s), throws them this far into it, and bolts this far (m). */
    rearTicks: 72,
    throwAtTicks: 21,
    boltDistance: 14,
    /** The rider is thrown off over its tail this fast (m/s, sideways and up)... */
    throwHorizontal: 5.5,
    throwVertical: 4,
    /** ...and can't act until they have landed (0.8 s in all). */
    throwStunTicks: 48,
    /** The fall costs a survivor this much health in a round, but never takes them below `minHealth`: only the hunter downs people. */
    throwDamage: 20,
    minHealth: 1,
    /** It looks up at people this close, and trots away from anyone this close moving this fast (a sprint, or the hunter's). */
    lookRange: 6,
    shyRange: 5,
    shySpeed: 5.2,
    shyDistance: 8,
    /** It relieves itself every 1 to 2 minutes, standing for 3.5 s. */
    poopMinTicks: 60 * 60,
    poopMaxTicks: 120 * 60,
    poopTicks: 210,
    /** How far its neigh carries (m): the hunter is sent a horse this far away, or in plain sight. */
    earshot: 40,
  },
  /** The dairy barn's cows (CowSystem). */
  cow: {
    /** A cow is only sent to players this close (m): as far as its moo carries. */
    earshot: 30,
    /** The hunter this close makes it restless: it moos at once and then every few seconds, and settles a while after they leave. */
    warnRange: 9,
    warnMooMinTicks: 3 * 60,
    warnMooMaxTicks: 6 * 60,
    settleTicks: 3 * 60,
    /** Otherwise a cow moos now and then. */
    mooMinTicks: 60 * 60,
    mooMaxTicks: 150 * 60,
    /** How long it keeps doing one thing. */
    modeMinTicks: 12 * 60,
    modeMaxTicks: 40 * 60,
    /** Hay in its trough: E within this reach (m); it eats this long and doesn't make a sound, whoever comes near. */
    feedReach: 1.5,
    fedTicks: 40 * 60,
    /** The rustle of the hay carries this far. */
    feedHearRadius: 12,
  },
  /** Milking a cow: survivors, once per round each (as often as they like in the warm-up). */
  milk: {
    /** E works this close to where the stool goes (m). */
    reach: 1.3,
    /** Sitting down and milking; then lifting the bucket and drinking. */
    milkTicks: 8 * 60,
    drinkTicks: 130,
    /** Extra health on top of the normal one: lost first, never regenerated, gone when downed. */
    health: 20,
    /** The squirting carries this far: the hunter is sent the milker's body within it, seen or not. */
    earshot: 15,
  },
  downed: {
    /** A downed survivor nobody captures gets up again after this long (30 s)... */
    recoverTicks: 30 * 60,
    /** ...with this much health. */
    recoverHealth: 25,
    /** A downed survivor can crawl (movement keys only, no sprint or jump) this fast (m/s; walking is 4.5). */
    crawlSpeed: 0.9,
  },
  capture: {
    /** Hunter's reach from eye to the downed prop (m). */
    range: 2.2,
    /**
     * Picking a downed survivor up: a single E press (a one-tick channel, so range and
     * line of sight are still checked as for any channel).
     */
    channelTicks: 1,
    /** The second capture of the same survivor is permanent. */
    maxCaptures: 2,
    /** Left in a prison this long without rescue, a capture becomes permanent (90 s). */
    cageTimeoutTicks: 90 * 60,
  },
  rescue: {
    /** Max horizontal distance from a prison lock's stand point (m). */
    range: 1.7,
    /** Channel time (5 s); restarts if interrupted. */
    channelTicks: 5 * 60,
    /** Health of a rescued survivor... */
    health: 50,
    /** ...who can't be hurt for this long after release (4 s). */
    protectionTicks: 4 * 60,
  },
  /**
   * Carrying: a picked-up survivor rides on the hunter's shoulder until the
   * hunter locks them in a prison (hold E at any prison lock with a free slot).
   */
  carry: {
    /** Hold E at a prison lock this long to lock the carried survivor in (1 s). */
    imprisonTicks: 60,
    /** Max horizontal distance from a prison lock's stand point (m); a little more than a rescue's. */
    range: 2.4,
    /** Carried this long without being locked up, a survivor struggles free (25 s; no endless carrying). */
    maxTicks: 25 * 60,
    /** The hunter's speed while carrying, as a fraction of normal (and no sprint: allowedButtons). */
    speedFactor: 0.8,
    /** Freed from the hunter's grasp (head-jump or struggling free): health and protection, like a rescue. */
    freedHealth: 50,
    freedProtectionTicks: 4 * 60,
    /** Where the carried body rides: its base this high above the hunter's feet, this far behind the hunter's centre. */
    shoulderHeight: 1.45,
    behind: 0.25,
  },
  /**
   * Escape gates: with enough machines repaired, each gate's switch is live;
   * survivors open a gate by holding E at it for `workTicks` in total (progress
   * is kept when interrupted; two can work together). An open gate stays open.
   */
  gate: {
    workTicks: 30 * 60,
    /** Max horizontal distance from the switch's stand point (m). */
    range: 1.7,
    maxWorkers: 2,
    /** Work per tick each when two work together (alone: 1). */
    pairRate: 0.8,
  },
  escape: {
    /** Time to stand in an open escape gate's zone to escape (3 s); leaving the zone restarts it. */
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
    /** Hunter, F: a shockwave at the press (no wind-up, so nobody can run from it), then a recovery without moving or swinging. */
    slam: {
      recoveryTicks: 24,
      cooldownTicks: 18 * 60,
      /** Reach around the hunter's body centre (3D, metres, like the scan; walls and floors shield). Shorter than the scan's. */
      radius: 7,
      knockbackHorizontal: 6.5,
      knockbackVertical: 4,
      knockbackTilt: 5,
      damage: 10,
      /** A slam never downs: human health doesn't go below this. It can break a disguise. */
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
  atmosphere: {
    /** Server-timed distant thunder (everyone hears it together). */
    thunderMinTicks: 45 * 60,
    thunderMaxTicks: 100 * 60,
  },
  /** Prop variety: press-E on props themselves (cupboard doors, birdhouses). */
  propActions: {
    /** Reach from the player to the prop's edge (m). */
    reach: 1.3,
    /** A cupboard's doors can't be flapped faster than this. */
    doorCooldownTicks: 24,
    /** A birdhouse is empty for a while after its birds flew off (also stops spamming the distraction). */
    birdsCooldownTicks: 20 * 60,
  },
} as const;

/**
 * Testing branch only: the "Short timers" room switch (lobby). When it is on, these
 * replace the BALANCE values above for the next round; off (the default) plays with
 * the normal values. The server applies them; the hunter's slam cooldown is also
 * predicted on the client (HUNTER_FORM_QUICK).
 */
export const TESTING_SHORT_TIMERS = {
  /** Hunter blindfold / survivors' head start (normal: 20 s). */
  preparationTicks: 5 * 60,
  /** Prop Scan (normal: 25 s). */
  scanCooldownTicks: 5 * 60,
  /** Ground Slam (normal: 18 s). */
  slamCooldownTicks: 5 * 60,
  /** Per survivor, between successful head-jumps (normal: 30 s). */
  headJumpCooldownTicks: 60,
  /** A downed survivor gets up again (normal: 30 s). */
  downedRecoverTicks: 10 * 60,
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
  imprisonTicks: number;
  carryMaxTicks: number;
  gateWorkTicks: number;
  /** Skill-check intervals are multiplied by this (1 for real rounds; fast test rounds check more often). */
  skillCheckScale: number;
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
  imprisonTicks: BALANCE.carry.imprisonTicks,
  carryMaxTicks: BALANCE.carry.maxTicks,
  gateWorkTicks: BALANCE.gate.workTicks,
  skillCheckScale: 1,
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
  imprisonTicks: BALANCE.carry.imprisonTicks,
  carryMaxTicks: BALANCE.carry.maxTicks,
  gateWorkTicks: 3 * 60,
  // A 3 s machine keeps the check rate the tests were written for (a check every ~0.9 s),
  // whatever the real repair time is.
  skillCheckScale: (3 * 60) / (14 * 60),
};
