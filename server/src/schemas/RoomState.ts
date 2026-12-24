import { schema, t, type SchemaType } from "@colyseus/schema";
import { STAMINA } from "@niddynight/shared";

/**
 * Synchronised state. Since Milestone 7 every client gets its own filtered
 * view (Colyseus StateView, see systems/VisibilitySystem.ts): fields and
 * collections marked `.view()` are only encoded for clients whose view holds
 * them. Unauthorised data is never sent, not merely hidden by the UI.
 *
 * Positions/velocities are float32 on the wire; the shared movement step quantises
 * to float32 too, so the client's reconciliation baseline is bit-identical.
 */

/** A player's movement state: only for clients allowed to know where (and what) they are. */
export const BodyState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    vx: t.float32().default(0),
    vy: t.float32().default(0),
    vz: t.float32().default(0),
    yaw: t.float32().default(0),
    pitch: t.float32().default(0),
    grounded: t.boolean().default(false),
    sprinting: t.boolean().default(false),
    /** Highest input sequence the server has simulated for this player (reconciliation). */
    ack: t.uint32().default(0),
    /** Prop instance id the player has become, -1 in normal form. */
    prop: t.int16().default(-1),
    /** Body facing; differs from yaw while a prop turns toward the camera. */
    heading: t.float32().default(0),
    /** Transformed prop's tip (pitch/roll) state. */
    tiltX: t.float32().default(0),
    tiltZ: t.float32().default(0),
    tiltVX: t.float32().default(0),
    tiltVZ: t.float32().default(0),
    /** Movement skill (F): cooldown and remaining ticks (part of the predicted move state). */
    skillCd: t.uint16().default(0),
    skillTicks: t.uint16().default(0),
    /** Milestone 8: head-jump stun ticks left (predicted like the skill). */
    stun: t.uint16().default(0),
    /** Sprint stamina (units; STAMINA.full = full) and winded (ran dry), predicted like the stun. */
    stamina: t.uint16().default(STAMINA.full),
    winded: t.boolean().default(false),
    /** Down or carried: everyone who sees the body sees it collapse (the player list still only says "in play"). */
    downed: t.boolean().default(false),
    /** C (Roll) held on the last step (a roll starts / ends on a fresh press; predicted). */
    rollHeld: t.boolean().default(false),
    /** Jump held on the last step, and the prop's one air jump used since it last stood on something (predicted). */
    jumpHeld: t.boolean().default(false),
    airJumped: t.boolean().default(false),
    steer: t.float32().default(0),
    /** Driving: the body is the tractor (TRACTOR_FORM), or with `truck` the pickup (TRUCK_FORM). */
    driving: t.boolean().default(false),
    truck: t.boolean().default(false),
    /** On a horse: its index + 1. */
    riding: t.uint8().default(0),
    /** Milking a cow: its index + 1; then drinking from the bucket. */
    milking: t.uint8().default(0),
    drinking: t.boolean().default(false),
    /** Prop body pose (0 upright, 1 falling over, 2 lying / rolling, 3 getting up) and ticks in it (predicted). */
    pose: t.uint8().default(0),
    poseTicks: t.uint16().default(0),
    /** Hunter: tick of the latest Prop Scan (drives the pulse others see). */
    scanTick: t.uint32().default(0),
    /** Disguised: the copy's prop state bits (PROP_FLAG: a cupboard's doors). */
    flags: t.uint8().default(0),
  },
  "BodyState",
);
export type BodyState = SchemaType<typeof BodyState>;

/** Round details only the player and their team may know. */
export const TeamState = schema(
  {
    health: t.uint8().default(100),
    /** Exact survivor state: none / active / downed / carried / captured / escaped / eliminated. */
    status: t.string().default("none"),
    captures: t.uint8().default(0),
    /** Current channel ("objective", "capture", "imprison", "rescue", "gate", "escape" or "") and its progress 0..1. */
    action: t.string().default(""),
    actionProgress: t.float32().default(0),
    /** Rescued survivors can't be hurt until this tick. */
    protectedUntil: t.uint32().default(0),
    /** Ability 1 (Q: scan / decoy) is ready again at this tick. */
    abilityReadyTick: t.uint32().default(0),
    decoysLeft: t.uint8().default(0),
    /** Health of the current disguise (0 in human form). */
    propHealth: t.uint8().default(0),
    /** Hunter: carrying a survivor right now. */
    carrying: t.boolean().default(false),
    /** Survivor: already had their tractor ride this round. */
    tractorUsed: t.boolean().default(false),
    /** Survivor: extra health from milk, whether they have had theirs this round, and how far along the milking is (0..1). */
    milkHealth: t.uint8().default(0),
    milked: t.boolean().default(false),
    milkProgress: t.float32().default(0),
    /** Survivor driving: fuel left (ticks). */
    tractorFuel: t.uint16().default(0),
    /** Downed survivor: the tick they went down and the tick they get up by themselves (0 = not down). Drive the health bar's red fill. */
    downedTick: t.uint32().default(0),
    recoverTick: t.uint32().default(0),
  },
  "TeamState",
);
export type TeamState = SchemaType<typeof TeamState>;

/** Public facts about a player. Their body and team details live in the gated `bodies` / `teams` maps. */
export const PlayerState = schema(
  {
    name: t.string().default(""),
    colorIndex: t.uint8().default(0),
    connected: t.boolean().default(true),
    role: t.string().default("none"),
    alive: t.boolean().default(true),
    ready: t.boolean().default(false),
    /** Bumped whenever the server teleports the player (match start/reset): clients snap instead of smoothing. */
    spawnSeq: t.uint8().default(0),
    /** Coarse, public: none / in_play / captured / escaped / eliminated (never "downed": the hunter must not learn that from afar). */
    publicStatus: t.string().default("none"),
    /** Rounds hunted in this room (lobby roster). */
    hunts: t.uint8().default(0),
    /** Lobby role choice ("" / "survivor" / "hunter"); public so everyone sees who holds the hunter slot. */
    pick: t.string().default(""),
    /** Microphone state ("off" / "live" / "muted" / "blocked"). */
    mic: t.string().default("off"),
    /** Lobby: in the character lineup (choosing a role), not yet on the farm warm-up. */
    lineup: t.boolean().default(false),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

/**
 * Original map props: resting pose only. Ownership is deliberately not synced
 * (survivors work it out from their teammates' bodies).
 */
export const PropState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    yaw: t.float32().default(0),
    /** PROP_FLAG bits (a cupboard's doors). */
    flags: t.uint8().default(0),
  },
  "PropState",
);
export type PropState = SchemaType<typeof PropState>;

/**
 * A moving prop that isn't an original: a disguised player's copy or a decoy.
 * Identical fields for both, an opaque random key, no owner: the data never
 * says which is which or whose it is.
 */
export const EntityState = schema(
  {
    type: t.string().default(""),
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    heading: t.float32().default(0),
    tiltX: t.float32().default(0),
    tiltZ: t.float32().default(0),
    /** PROP_FLAG bits, exactly as an original's (a cupboard's doors). */
    flags: t.uint8().default(0),
  },
  "EntityState",
);
export type EntityState = SchemaType<typeof EntityState>;

/** The farm dog: see NetDog. */
export const DogState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    heading: t.float32().default(0),
    mode: t.uint8().default(0),
    barks: t.uint8().default(0),
    bites: t.uint8().default(0),
  },
  "DogState",
);
export type DogState = SchemaType<typeof DogState>;

/** One of the cows: see NetCow. */
export const CowState = schema(
  {
    mode: t.uint8().default(0),
    moos: t.uint8().default(0),
  },
  "CowState",
);
export type CowState = SchemaType<typeof CowState>;

/** One of the horses: see NetHorse. */
export const HorseState = schema(
  {
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    heading: t.float32().default(0),
    mode: t.uint8().default(0),
    neighs: t.uint8().default(0),
  },
  "HorseState",
);
export type HorseState = SchemaType<typeof HorseState>;

/** One objective station: progress 0..1, done, and whether someone is working on it right now. */
export const ObjectiveState = schema(
  {
    progress: t.float32().default(0),
    done: t.boolean().default(false),
    busy: t.boolean().default(false),
  },
  "ObjectiveState",
);
export type ObjectiveState = SchemaType<typeof ObjectiveState>;

/** A prison: how many captives it holds (public; the cages are in plain sight). */
export const PrisonState = schema({ count: t.uint8().default(0) }, "PrisonState");
export type PrisonState = SchemaType<typeof PrisonState>;

export const DoorState = schema({ open: t.boolean().default(true) }, "DoorState");
export type DoorState = SchemaType<typeof DoorState>;

/** A switchable light group: on/off, and a flicker window (restoring, or an event). */
export const LightState = schema({ on: t.boolean().default(true), flickerUntil: t.uint32().default(0) }, "LightState");
export type LightState = SchemaType<typeof LightState>;

/** A distraction device: the tick it last went off. */
export const DeviceState = schema({ firedTick: t.uint32().default(0) }, "DeviceState");
export type DeviceState = SchemaType<typeof DeviceState>;

export const NiddyRoomState = schema(
  {
    tick: t.uint32().default(0),
    phase: t.string().default("lobby"),
    phaseEndsTick: t.uint32().default(0),
    round: t.uint16().default(0),
    result: t.string().default(""),
    winner: t.string().default(""),
    escapedCount: t.uint8().default(0),
    capturedCount: t.uint8().default(0),
    objectivesDone: t.uint8().default(0),
    roundSeconds: t.uint16().default(0),
    /** At least one escape gate is open. */
    escapeOpen: t.boolean().default(false),
    /** Enough machines repaired: the gate switches are live. */
    gatesPowered: t.boolean().default(false),
    /** Escape gates (map order): progress, open (done), busy. */
    gates: t.array(ObjectiveState),
    /** Milestone 8: seed of the current prop layout (0 = the authored layout). */
    layoutSeed: t.uint32().default(0),
    /** Global Voice: everyone hears everyone during a round (otherwise teammates only). */
    voiceGlobal: t.boolean().default(false),
    /** Testing branch: room switches (lobby), applied from the next round. Short timers: TESTING_SHORT_TIMERS. */
    shortTimers: t.boolean().default(false),
    /** Testing branch: the round time limit (BALANCE.match.roundTicks), on in a new room; off = the round only ends by escape or capture. */
    timeLimit: t.boolean().default(true),
    /** Room switch (lobby): survivors see their teammates on the minimap (they already receive their bodies). */
    teamMap: t.boolean().default(true),
    objectives: t.array(ObjectiveState),
    players: t.map(PlayerState),
    /**
     * Per-player movement (key = session id) and team details, each entry sent
     * only to clients whose view holds it. (Gated map entries, not child refs:
     * removing an entry from a view deletes it on that client.)
     */
    bodies: t.map(BodyState).view(),
    teams: t.map(TeamState).view(),
    props: t.array(PropState),
    /** Copies and decoys; each entry is sent only to clients whose view holds it. */
    entities: t.map(EntityState).view(),
    /** The farm dog (one entry). Gated: a chase far away would tell the hunter where a survivor is. */
    dogs: t.map(DogState).view(),
    /** The horses (key: index). Gated for the same reason: they shy from people. */
    horses: t.map(HorseState).view(),
    /** The cows (key: index), gated by earshot for everyone: a restless one means the hunter is beside it. */
    cows: t.map(CowState).view(),
    doors: t.array(DoorState),
    lights: t.array(LightState),
    devices: t.array(DeviceState),
    prisons: t.array(PrisonState),
    /** The barn tractor: where it is parked (or, while driven, where it is) and who drives it ("" = parked). */
    tractorX: t.float32().default(0),
    tractorY: t.float32().default(0),
    tractorZ: t.float32().default(0),
    tractorHeading: t.float32().default(0),
    tractorDriver: t.string().default(""),
    /** The broken pickup: the same, and whether its engine has died. */
    truckX: t.float32().default(0),
    truckY: t.float32().default(0),
    truckZ: t.float32().default(0),
    truckHeading: t.float32().default(0),
    truckDriver: t.string().default(""),
    truckDead: t.boolean().default(false),
  },
  "NiddyRoomState",
);
export type NiddyRoomState = SchemaType<typeof NiddyRoomState>;
