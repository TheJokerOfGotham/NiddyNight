import { STAMINA } from "../constants/movement.js";

/** Bit flags for held buttons in one input frame. */
export const Button = {
  Forward: 1 << 0,
  Back: 1 << 1,
  Left: 1 << 2,
  Right: 1 << 3,
  Jump: 1 << 4,
  Sprint: 1 << 5,
  /** Return to normal form (R). Held: retried every tick until it succeeds or the key is released. */
  Revert: 1 << 6,
  /** Hunter melee swing (left click). The server judges the swing from this frame's position and view. */
  Attack: 1 << 7,
  /** Hold to interact (E): repair a machine, rescue at a prison lock, or (hunter) capture a downed survivor. A fresh press stops a skill check's needle. */
  Interact: 1 << 8,
  /** Q: hunter Prop Scan / survivor Decoy (server-resolved). */
  Ability1: 1 << 9,
  /** F: hunter Ground Slam / survivor Burst (part of the shared movement step, so it is predicted). */
  Ability2: 1 << 10,
  /** C: a rollable prop (tyre, drum, barrel, cans...) moving along tips over onto its side and rolls (part of the shared movement step). */
  Roll: 1 << 11,
} as const;

export const ALL_BUTTONS_MASK =
  Button.Forward | Button.Back | Button.Left | Button.Right | Button.Jump | Button.Sprint | Button.Revert | Button.Attack | Button.Interact |
  Button.Ability1 | Button.Ability2 | Button.Roll;

/**
 * A survivor's state in the round ("none" outside a round and for the hunter).
 * active → downed (0 health) → captured (in a prison) → active (rescued)
 *                         └→ active (got up)     └→ eliminated (second capture / prison timeout)
 * active → escaped (through the open gate).
 */
/** "carried": downed, then picked up; the hunter is taking them to a prison. */
export type SurvivorStatus = "none" | "active" | "downed" | "carried" | "captured" | "escaped" | "eliminated";
/** What a player is channelling right now (shown as a progress bar). */
/** capture = the hunter picking a downed survivor up; imprison = locking the carried one in a prison; gate = opening an escape gate. */
export type ActionKind = "" | "objective" | "capture" | "imprison" | "rescue" | "gate" | "escape";

/** "none" in the lobby; "spectator" for someone who joined a match in progress. */
export type Role = "none" | "hunter" | "survivor" | "spectator";
export type MatchPhase = "lobby" | "countdown" | "preparation" | "active" | "ended";

/** One fixed-timestep worth of player intent. */
export interface MoveInput {
  buttons: number;
  /** Radians, rotation about +Y. 0 faces -Z (Three.js camera convention). */
  yaw: number;
  /** Radians, clamped to +/- MOVEMENT.pitchLimit. */
  pitch: number;
  /** Analog driving controls (a controller on the tractor); absent: the direction buttons drive. Ignored on foot. */
  drive?: DriveInput;
}

/** Analog driving controls in whole steps of 1 / DRIVE_STEPS, so client and server read exactly the same value. */
export interface DriveInput {
  /** -DRIVE_STEPS (full brake / reverse) .. DRIVE_STEPS (full throttle). */
  throttle: number;
  /** -DRIVE_STEPS (full right) .. DRIVE_STEPS (full left), like the steering angle. */
  steer: number;
}
export const DRIVE_STEPS = 100;

/** The physical state the movement step reads and writes. Position is the capsule centre. */
export interface MoveState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
  /**
   * Body facing (radians, same convention as yaw). Humans face the camera
   * instantly; a transformed prop turns toward the camera at a limited rate.
   */
  heading: number;
  /** Visual tip of a transformed prop: tilt about world X and Z (rad) and their rates (rad/s). 0 for humans. */
  tiltX: number;
  tiltZ: number;
  tiltVX: number;
  tiltVZ: number;
  /**
   * Movement skill (F): ticks until it can be used again, and ticks left of
   * the one in progress (prop burst, or the hunter's slam recovery).
   * Integers; part of the shared step so prediction matches the server.
   */
  skillCd: number;
  skillTicks: number;
  /**
   * Milestone 8: ticks left of a head-jump stun (the hunter can't move, jump or
   * use skills). Set by the server; counted down in the shared step so the
   * stunned player's prediction matches.
   */
  stun: number;
  /**
   * Sprint stamina (units, STAMINA.full = a full bar) and whether the
   * survivor ran it dry and can't sprint until it recovers. Counted in the
   * shared step so prediction matches the server.
   */
  stamina: number;
  winded: boolean;
  /**
   * Prop body pose (POSE: 0 upright, 1 falling over, 2 lying / rolling,
   * 3 getting up) and ticks spent in it (lying: ticks lying still). Always 0
   * for humans. While lying, the tilt is a quarter turn and `heading` is the
   * spin about the prop's own axis (the roll).
   */
  pose: number;
  poseTicks: number;
  /** C (Roll) was held on the previous step: a roll starts / ends only on a fresh press. */
  rollHeld: boolean;
  /** Jump was held on the previous step: the air jump takes a fresh press (holding it only re-jumps on landing). */
  jumpHeld: boolean;
  /** Disguised: the one air jump since the last real landing is used. Kept through form changes; only standing on something clears it. */
  airJumped: boolean;
  /** Driving: front-wheel steering angle (rad, + = left), eased toward the A/D input. */
  steer: number;
}

/** Coarse public status of a player (never "downed": the hunter must not learn that from afar). */
export type PublicStatus = "none" | "in_play" | "captured" | "escaped" | "eliminated" | "spectator";

/**
 * Public facts about a networked player (everyone receives these). The client
 * decodes state via reflection, so it types it through these interfaces instead
 * of importing the server schema classes.
 */
export interface NetPlayer {
  name: string;
  colorIndex: number;
  /** False while the player is in the reconnection grace window. */
  connected: boolean;
  role: Role;
  /** False once escaped / out (or while spectating): not simulated, not drawn. */
  alive: boolean;
  /** Lobby: ready to start. */
  ready: boolean;
  /** Bumped when the server teleports the player (match start/reset). */
  spawnSeq: number;
  publicStatus: PublicStatus;
  /** Rounds hunted in this room. */
  hunts: number;
  /** Lobby role choice: "" (not yet), "survivor" or "hunter". Public, so everyone sees who holds the hunter slot. */
  pick: string;
  /** Microphone: "off" (no voice), "live", "muted" or "blocked" (no permission / no device). */
  mic: string;
  /** Lobby: in the character lineup (choosing a role), not yet on the farm warm-up. */
  lineup: boolean;
}

/**
 * A player's movement (state.bodies, keyed by session id). Only sent to clients
 * allowed to know where the player is (and what they are disguised as).
 */
export interface NetBody extends MoveState {
  yaw: number;
  pitch: number;
  sprinting: boolean;
  /** Highest input sequence number the server has simulated for this player. */
  ack: number;
  /** Prop instance id this player has become, or NO_PROP (-1) in normal form. */
  prop: number;
  /** Hunter: tick of their latest scan (a change plays the pulse). */
  scanTick: number;
  /** Disguised: the copy's PROP_FLAG bits (a cupboard's doors). */
  flags: number;
  /** Down or being carried: the body collapses for everyone who can see it (always in human form). */
  downed?: boolean;
  /** Driving: the body moves as the vehicle (form TRACTOR_FORM, or TRUCK_FORM with `truck`), drawn with its driver. */
  driving?: boolean;
  /** What they drive is the broken pickup. */
  truck?: boolean;
  /** On a horse's back (its index in HORSES.home + 1; 0: not): the server holds the body there until it throws them. */
  riding?: number;
  /** Milking a cow (its index in COWS + 1; 0: not): seated at it, held there by the server. */
  milking?: number;
  /** Milking done: drinking from the bucket. */
  drinking?: boolean;
}

/** Round details only the player and their team receive (state.teams, keyed by session id). */
export interface NetTeam {
  health: number;
  status: SurvivorStatus;
  /** Times captured this round. */
  captures: number;
  /** Current channel and its progress 0..1 (objective work shows the station's total progress). */
  action: ActionKind;
  actionProgress: number;
  /** Rescued survivors can't be hurt until this tick. */
  protectedUntil: number;
  /** Ability 1 (scan / decoy) can be used again from this server tick. */
  abilityReadyTick: number;
  /** Survivor: decoys left this round. */
  decoysLeft: number;
  /** Health of the current disguise (0 in human form); at zero the survivor is forced back to human form. */
  propHealth: number;
  /** Hunter: carrying a survivor right now. */
  carrying?: boolean;
  /** Survivor: already had their tractor ride this round. */
  tractorUsed?: boolean;
  /** Survivor: extra health from drinking milk (0: none), and whether they have had their milk this round. */
  milkHealth?: number;
  milked?: boolean;
  /** While milking and drinking: 0..1 of the whole. */
  milkProgress?: number;
  /** Driving (the tractor or the pickup): fuel left (ticks). */
  tractorFuel?: number;
  /** Downed survivor: the server tick they went down, and the tick they get up by themselves (0 = not down). */
  downedTick?: number;
  recoverTick?: number;
}

/**
 * A moving prop that is not an original: a disguised player's copy or a decoy
 * (state.entities, random keys). Identical fields for both, no owner.
 */
export interface NetEntity {
  type: string;
  x: number;
  y: number;
  z: number;
  heading: number;
  tiltX: number;
  tiltZ: number;
  /** PROP_FLAG bits (a cupboard's doors). */
  flags: number;
}

export interface NetDoor {
  open: boolean;
}

export interface NetLightGroup {
  on: boolean;
  /** Server tick until which the group flickers (restoring, or an event). */
  flickerUntil: number;
}

export interface NetDevice {
  /** Server tick the distraction last went off (0 = never). */
  firedTick: number;
}

/** A survivor objective station's networked state (index = station index in the map). */
export interface NetObjective {
  progress: number;
  done: boolean;
  /** Someone is working on it right now (visible to everyone: sparks and noise). */
  busy: boolean;
}

/** Networked prop instance, matching the server's PropState schema. Index = prop instance id. */
export interface NetProp {
  /** Resting pose: base centre (feet) and yaw. Originals never move. (No owner: that is never synced.) */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** PROP_FLAG bits (a cupboard's doors). */
  flags: number;
}

export interface NetMap<T> {
  get(key: string): T | undefined;
  forEach(cb: (value: T, key: string) => void): void;
  readonly size: number;
}

/** The farm dog (one entry, key DOG.key): feet position, heading (0 faces -z), what it is doing. */
export interface NetDog {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** DogMode. */
  mode: number;
  /** Counters (wrapping): each change is one bark / one bite. */
  barks: number;
  bites: number;
}

/** One cow (key `cow` + index in COWS); where it stands is fixed. */
export interface NetCow {
  /** CowMode. */
  mode: number;
  /** Counts its moos. */
  moos: number;
}

/** One horse (key `horse` + index in HORSES.home): feet position, heading (0 faces -z), what it is doing. */
export interface NetHorse {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** HorseMode. */
  mode: number;
  /** Counter (wrapping): each change is one neigh. */
  neighs: number;
}

export interface NetRoomState {
  /** Server simulation tick; used by clients as the interpolation timeline. */
  tick: number;
  players: {
    get(sessionId: string): NetPlayer | undefined;
    forEach(cb: (player: NetPlayer, sessionId: string) => void): void;
    readonly size: number;
  };
  phase: MatchPhase;
  /** Server tick at which the countdown ends (phase "countdown") or the room returns to the lobby (phase "ended"). */
  phaseEndsTick: number;
  round: number;
  /** Why the last round ended ("escaped", "all_captured", "time_up", "hunter_left", "not_enough_players"), "" otherwise. */
  result: string;
  /** Results of the last round. */
  winner: string;
  escapedCount: number;
  capturedCount: number;
  objectivesDone: number;
  roundSeconds: number;
  /** At least one escape gate is open. */
  escapeOpen: boolean;
  /** Enough machines repaired: the escape gates' switches are live (each still has to be opened). */
  gatesPowered: boolean;
  /** Per escape gate (map order): opening progress 0..1, open (`done`), someone at its switch (`busy`). */
  gates: {
    at(index: number): NetObjective | undefined;
    forEach(cb: (o: NetObjective, index: number) => void): void;
    readonly length: number;
  };
  /** Milestone 8: seed of this match's prop layout (the poses themselves are in `props`). */
  layoutSeed: number;
  /** Global Voice: everyone hears everyone during a round (otherwise teammates only). */
  voiceGlobal: boolean;
  /** Testing branch: the room switches (lobby), applied from the next round. Short timers: TESTING_SHORT_TIMERS. */
  shortTimers: boolean;
  timeLimit: boolean;
  /** Room switch (lobby): survivors see their teammates (position and facing) on the minimap. */
  teamMap: boolean;
  /** The barn tractor: base point and heading (parked, or where the server has it while driven); driver ("" = parked). */
  tractorX?: number;
  tractorY?: number;
  tractorZ?: number;
  tractorHeading?: number;
  tractorDriver?: string;
  /** The broken pickup: the same, and whether its engine has died. */
  truckX?: number;
  truckY?: number;
  truckZ?: number;
  truckHeading?: number;
  truckDriver?: string;
  truckDead?: boolean;
  /** Milestone 8: how many captives each prison holds (public: the cages are in plain sight). */
  prisons: { at(i: number): NetPrison | undefined; forEach(cb: (p: NetPrison, i: number) => void): void; readonly length: number };
  objectives: {
    at(index: number): NetObjective | undefined;
    forEach(cb: (o: NetObjective, index: number) => void): void;
    readonly length: number;
  };
  props: {
    at(index: number): NetProp | undefined;
    forEach(cb: (prop: NetProp, index: number) => void): void;
    readonly length: number;
  };
  /** Gated maps: present (and holding entries) only for what this client may receive. */
  bodies?: NetMap<NetBody>;
  teams?: NetMap<NetTeam>;
  entities?: NetMap<NetEntity>;
  /** The farm dog, while this client may know where it is (the hunter: in earshot or in sight). */
  dogs?: NetMap<NetDog>;
  /** The horses, under the same rule. */
  horses?: NetMap<NetHorse>;
  /** The cows within earshot (their moods give the hunter's presence away). */
  cows?: NetMap<NetCow>;
  doors: { at(i: number): NetDoor | undefined; forEach(cb: (d: NetDoor, i: number) => void): void; readonly length: number };
  lights: { at(i: number): NetLightGroup | undefined; forEach(cb: (l: NetLightGroup, i: number) => void): void; readonly length: number };
  devices: { at(i: number): NetDevice | undefined; forEach(cb: (d: NetDevice, i: number) => void): void; readonly length: number };
}

export interface NetPrison {
  count: number;
}

export function createMoveState(x = 0, y = 0, z = 0): MoveState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: false, heading: 0, tiltX: 0, tiltZ: 0, tiltVX: 0, tiltVZ: 0, skillCd: 0, skillTicks: 0, stun: 0, stamina: STAMINA.full, winded: false, pose: 0, poseTicks: 0, rollHeld: false, jumpHeld: false, airJumped: false, steer: 0 };
}

export function copyMoveState(from: MoveState, to: MoveState): MoveState {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.vx = from.vx;
  to.vy = from.vy;
  to.vz = from.vz;
  to.grounded = from.grounded;
  to.heading = from.heading;
  to.tiltX = from.tiltX;
  to.tiltZ = from.tiltZ;
  to.tiltVX = from.tiltVX;
  to.tiltVZ = from.tiltVZ;
  to.skillCd = from.skillCd;
  to.skillTicks = from.skillTicks;
  to.stun = from.stun;
  to.stamina = from.stamina;
  to.winded = from.winded;
  to.pose = from.pose;
  to.poseTicks = from.poseTicks;
  to.rollHeld = from.rollHeld;
  to.jumpHeld = from.jumpHeld;
  to.airJumped = from.airJumped;
  to.steer = from.steer;
  return to;
}
