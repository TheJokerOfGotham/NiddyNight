import { MOVEMENT } from "../constants/movement.js";
import { PLAYER_NAME_MAX_LENGTH, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "../constants/game.js";
import { ALL_BUTTONS_MASK, DRIVE_STEPS, type MoveInput } from "../types/player.js";
import { MIC_STATES, VOICE, type MicState } from "../social.js";

/** Client -> server message types. */
export const ClientMessage = {
  Input: "input",
  /** Lobby: payload `true` / `false` (ready to start the match). Needs a role pick first. */
  Ready: "ready",
  /** Lobby: payload "survivor" | "hunter" (the role this player wants; the hunter slot is exclusive). */
  PickRole: "pick_role",
  /**
   * Lobby: payload boolean. true = back to the character lineup (choosing a role;
   * clears ready), false = entered the farm warm-up (needs a role pick).
   */
  Lineup: "lineup",
  /** Lobby / countdown only: payload string (your new name; cleaned like the one you joined with, an empty one changes nothing). */
  Rename: "rename",
  /** Voice: payload MicState (the player's own microphone, shown to everyone). */
  VoiceMic: "voice_mic",
  /** Voice: payload VoiceSignalOut (WebRTC offer / answer / ICE / bye for one peer; relayed only if allowed). */
  VoiceSignal: "voice_signal",
  /** Voice: payload boolean (Global Voice on / off for the whole room). */
  VoiceMode: "voice_mode",
  /** Testing branch, lobby / countdown only: payload boolean ("Short timers" on / off for the whole room, from the next round). */
  ShortTimers: "short_timers",
  /** Testing branch, lobby / countdown only: payload boolean (the round time limit on / off for the whole room, from the next round). */
  TimeLimit: "time_limit",
  /** Lobby / countdown only: payload boolean (teammates shown on survivors' minimaps, for the whole room, from the next round). */
  TeamMap: "team_map",
  /** Answer to ServerMessage.Probe, at once: payload the same number. */
  ProbeReply: "probe_reply",
  /** Test hook (server must run with TEST_HOOKS=1): payload [x, y, z] feet position. */
  TestTeleport: "test_teleport",
} as const;

/** Server -> client message types. */
export const ServerMessage = {
  /** A transform/revert request was rejected; payload is a NoticeMessage. */
  Notice: "notice",
  /** Broadcast: the hunter swung (AttackMessage). Same for a hit, a wall or an ordinary prop. */
  Attack: "attack",
  /** Sent only to the survivor who was hit (HurtMessage). */
  Hurt: "hurt",
  /** Sent only to the hunter: their swing or slam hit this survivor or decoy (HitMessage). */
  Hit: "hit",
  /** Round events for the HUD feed (RoundEventMessage). Each kind goes only to the players it concerns. */
  Event: "event",
  /** The hunter's Prop Scan result (ScanResultMessage), sent to the hunter only. */
  Scan: "scan",
  /** A skill check starts (SkillCheckMessage), sent only to the survivor doing it. */
  SkillCheck: "skill_check",
  /** Voice: the session ids this client may have a voice connection with right now (string[]). */
  VoicePeers: "voice_peers",
  /** Voice: a relayed signal from an allowed peer (VoiceSignalIn). */
  VoiceSignal: "voice_signal",
  /** Voice: ICE servers (STUN / TURN) for this client's connections (VoiceConfigMessage), sent on join. */
  VoiceConfig: "voice_config",
  /** Hunter proximity level 0..PROXIMITY.levels (number), sent only to that survivor, only when it changes. */
  Dread: "dread",
  /** To each player in a round: a number to send straight back (ClientMessage.ProbeReply), so the server knows their ping. */
  Probe: "probe",
} as const;

export interface RoundEventMessage {
  kind:
    | "downed" | "got_up" | "captured" | "rescued" | "eliminated" | "escaped" | "objective_done" | "escape_open" | "hunter_released"
    // Milestone 6
    | "scanned" // to each survivor: the hunter scanned; `detected` only for those it counted
    | "decoy_found" // to the hunter and the decoy's owner: the hunter destroyed a decoy (`at`: where it stood)
    | "decoy_gone" // to the owner: their decoy expired
    | "rigged" // to the survivor who rigged a distraction (it goes off in a moment)
    | "thunder" // to everyone, at the same moment
    // Milestone 8
    | "skill_ok" | "skill_miss" // to the survivor who did the check
    | "machine_fail" // to everyone: a machine banged (failed skill check); `objective` says which, never who
    | "stunned" // to everyone: the hunter was jumped on; `who` = the hunter, `until` = server tick the stun ends
    | "jump_rescue" // to everyone: a head-jump made the hunter drop `who`, the survivor they were carrying
    | "head_bonk" // to everyone: something landed on the hunter's head without a stun (immune / cooldown)
    // Carrying and gates
    | "picked_up" // to everyone: the hunter picked up `who` (downed) and is carrying them
    | "wriggled_free" // to everyone: `who` struggled free after being carried too long
    | "put_down" // to everyone: the hunter put `who` down (still downed; their get-up time restarts)
    | "gates_powered" // to everyone: enough machines are repaired; the gate switches are live
    | "voice_mode" // to everyone: `who` switched Global Voice `global` on / off
    | "room_setting" // testing branch, to everyone: `who` switched `setting` to `on`
    // Prop variety
    | "birds" // to everyone: birds burst out of a birdhouse `at` (a public distraction)
    | "cupboard" // to everyone: a cupboard's doors at `at` were `open`ed / shut (for the creak)
    // The tractor
    | "tractor_on" // to everyone: `who` started the tractor (the engine is heard across the farm)
    | "tractor_off" // to everyone: `who` got off / was thrown off (`reason`) the tractor, parked `at`
    // The broken pickup
    | "truck_on" // to everyone: `who` got the pickup going (heard across the farm)
    | "truck_off" // to everyone: the ride ended (`reason`) and its engine died, parked `at`
    // The farm dog
    | "dog_chase" // to the survivor it picked: the dog is coming for you
    | "dog_lost" // to that survivor: it gave up
    // The horses
    | "horse_threw" // a horse threw `who` off: to them, and to clients that receive their body
    // The cows
    | "hay"; // to everyone within BALANCE.cow.feedHearRadius: hay rustled into a trough `at`; never who
  /** Player concerned (session id), if any. */
  who?: string;
  /** Objective station index, for objective_done. */
  objective?: number;
  /** Objectives done so far, for objective_done (events arrive before the state patch). */
  count?: number;
  /** scanned: you were among the detected. */
  detected?: boolean;
  /** thunder: drives the flash pattern and rumble so every client plays the same one. */
  seed?: number;
  /** escaped / escape_open: which escape gate (index into the map's escapes). */
  gate?: number;
  /** Prison index, for captured / rescued. */
  prison?: number;
  /** skill_ok / skill_miss: which check (SkillCheckMessage.id). */
  check?: number;
  /** stunned: the server tick the stun ends. */
  until?: number;
  /** stunned / head_bonk: where (the hunter's head), for positional sound. Never who jumped. */
  at?: [number, number, number];
  /** voice_mode: the new mode. */
  global?: boolean;
  /** room_setting (testing branch): which switch, and its new state. */
  setting?: "short_timers" | "time_limit" | "team_map";
  on?: boolean;
  /** cupboard: the doors' new state. */
  open?: boolean;
  /** tractor_off / truck_off: why the ride ended. */
  reason?: "left" | "fuel" | "hit" | "out";
}

/**
 * A skill check (sent only to the survivor doing it). The needle's position for
 * input frame `seq` is `(seq - startSeq - leadFrames) / travelFrames` along the
 * arc (0..1); the server judges the frame that carries a fresh press of E.
 */
export interface SkillCheckMessage {
  id: number;
  objective: number;
  startSeq: number;
  leadFrames: number;
  travelFrames: number;
  windowStart: number;
  windowSize: number;
}

/**
 * Prop Scan result: how many disguised survivors were within range, and which
 * quarters around the hunter (relative to where they faced: bit 0 front,
 * 1 right, 2 back, 3 left) held at least one. No positions, ids or distances.
 */
export interface ScanResultMessage {
  count: number;
  quadrants: number;
}

export interface AttackMessage {
  by: string;
  /** Where the swing landed, or null for a whiff (swing animation only). */
  impact: [number, number, number] | null;
}

export interface HurtMessage {
  /** Taken off the disguise if they wore one, else off milk and health. A break's penalty shows in `health`. */
  damage: number;
  health: number;
  /** Where the blow came from (hunter position), for the damage direction indicator. */
  fromX: number;
  fromZ: number;
  /** Health left in the disguise (0 in human form). */
  propHealth: number;
  /** This hit broke the disguise: the survivor is forced back to human form. */
  disguiseBroken: boolean;
  /** Absent: the hunter. */
  by?: "dog";
}

/**
 * The hunter hit someone: their health, for the bar over the target. One message per target.
 * Identical for a disguised survivor and a decoy; never says who a copy is.
 */
export interface HitMessage {
  /** What the hunter already receives: an entity key (copy or decoy), or a session id (human form). */
  target: string;
  damage: number;
  /** What is left of the pool that was hit. A copy or decoy: the disguise's. Human form: health, as if they had drunk no milk. */
  health: number;
  /** That pool when full: BALANCE.propHealth by the size of the prop, or BALANCE.survivor.maxHealth. */
  max: number;
}

/** Why the server refused a prop action. Clients map these to short HUD hints. */
export type NoticeCode =
  | "invalid" // no such prop, or not transformable
  | "taken" // another player is already a copy of it
  | "out_of_range"
  | "not_visible" // the view ray does not reach it (wall, other object in the way)
  | "no_room" // no room for the prop copy where the player stands
  | "cooldown"
  | "no_exit" // no room for a standing player here
  | "not_disguised" // decoy: only while disguised
  | "decoy_limit" // decoy: none left this round, or one already out
  | "decoy_spot" // decoy: no valid spot beside you
  | "disguise_broken" // a disguise just broke: no new one for a few seconds
  | "hunter_taken" // lobby: someone else already picked Hunter
  | "pick_role" // lobby: pick Survivor or Hunter before getting ready (or before entering the farm)
  | "role_locked" // roles can't change while a match is running
  | "voice_cooldown" // Global Voice was toggled a moment ago
  | "setting_locked" // testing branch: the room switches only change between rounds
  | "setting_cooldown"; // testing branch: a room switch was toggled a moment ago

export interface NoticeMessage {
  code: NoticeCode;
  /** Input sequence the request arrived with, so clients can match it. */
  seq: number;
}

/** A WebRTC signal for one peer (client -> server). ICE candidates travel in batches. */
/** One ICE server for voice (an RTCIceServer); TURN credentials may be short-lived, minted per player. */
export interface VoiceIceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

export interface VoiceConfigMessage {
  iceServers: VoiceIceServer[];
}

export type VoiceSignalOut =
  | { to: string; kind: "offer" | "answer"; sdp: string }
  | { to: string; kind: "ice"; candidates: string[] }
  | { to: string; kind: "bye" };
/** The same signal as the receiving client gets it (server -> client). */
export type VoiceSignalIn =
  | { from: string; kind: "offer" | "answer"; sdp: string }
  | { from: string; kind: "ice"; candidates: string[] }
  | { from: string; kind: "bye" };

/** Validates an untrusted voice signal (shape and size only; the server decides whether to relay it). */
export function parseVoiceSignal(raw: unknown): VoiceSignalOut | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.to !== "string" || r.to.length === 0 || r.to.length > 64) return null;
  if (r.kind === "offer" || r.kind === "answer") {
    if (typeof r.sdp !== "string" || r.sdp.length === 0 || r.sdp.length > VOICE.maxSdp) return null;
    return { to: r.to, kind: r.kind, sdp: r.sdp };
  }
  if (r.kind === "ice") {
    const c = r.candidates;
    if (!Array.isArray(c) || c.length === 0 || c.length > VOICE.maxCandidates) return null;
    if (!c.every((x) => typeof x === "string" && x.length <= VOICE.maxCandidate)) return null;
    return { to: r.to, kind: "ice", candidates: c as string[] };
  }
  if (r.kind === "bye") return { to: r.to, kind: "bye" };
  return null;
}

export function isMicState(v: unknown): v is MicState {
  return typeof v === "string" && (MIC_STATES as readonly string[]).includes(v);
}

/** Options sent with create/join. */
export interface JoinOptions {
  name?: string;
  /** Test hook, honoured only when the server runs with TEST_HOOKS=1: pick Hunter on joining (if the slot is free). */
  preferHunter?: boolean;
  /** Test hook (TEST_HOOKS=1, room creator only): short round timings for automated end-to-end tests. */
  fastRound?: boolean;
  /** Test hook (TEST_HOOKS=1, with fastRound): override the round length in seconds (time-up tests). */
  roundSeconds?: number;
  /** Test hook (TEST_HOOKS=1, with fastRound): distant thunder every this many seconds. */
  thunderSeconds?: number;
  /** Test hook (TEST_HOOKS=1, room creator only): use this prop-layout seed for every round (Milestone 8). */
  layoutSeed?: number;
  /** Test hook (TEST_HOOKS=1, room creator only): the farm dog sleeps by its kennel, so it can't walk into a test of something else. */
  calmDog?: boolean;
}

/**
 * One input frame on the wire: [seq, buttons, yaw, pitch] or, on the tick the
 * player clicks a prop, [seq, buttons, yaw, pitch, targetPropId]. Driving with
 * a controller: [seq, buttons, yaw, pitch, throttle, steer] (see DriveInput; a
 * driver can't transform, so a frame never needs both).
 * A tuple keeps msgpack payloads small (no repeated keys).
 *
 * Carrying actions inside the input stream means the server applies them at
 * exactly the tick the client clicked (same position, same view direction),
 * and the existing seq dedupe discards replayed or duplicated actions.
 */
export type InputFrame =
  | [seq: number, buttons: number, yaw: number, pitch: number]
  | [seq: number, buttons: number, yaw: number, pitch: number, target: number]
  | [seq: number, buttons: number, yaw: number, pitch: number, throttle: number, steer: number];

/** Payload of ClientMessage.Input: frames in ascending seq order. */
export type InputMessage = InputFrame[];

/**
 * Upper bound on frames in one message. Normal traffic is 2; extra headroom
 * covers a client tab that stalled briefly and is flushing a backlog.
 */
export const MAX_FRAMES_PER_MESSAGE = 8;

/** Upper bound for a prop id on the wire (ids are small array indices). */
export const MAX_PROP_ID = 4095;

export function encodeInputFrame(seq: number, input: MoveInput, target?: number): InputFrame {
  if (input.drive && target === undefined) return [seq, input.buttons, input.yaw, input.pitch, input.drive.throttle, input.drive.steer];
  return target === undefined ? [seq, input.buttons, input.yaw, input.pitch] : [seq, input.buttons, input.yaw, input.pitch, target];
}

const isDriveAxis = (v: unknown): v is number => Number.isInteger(v) && Math.abs(v as number) <= DRIVE_STEPS;

/** `target` is present only on a frame where the player asked to transform into that prop. */
export type ParsedFrame = { seq: number; input: MoveInput; target?: number };

/**
 * Validates an untrusted input message. Returns null if anything is malformed;
 * the server drops the whole message in that case rather than guessing.
 */
export function parseInputMessage(raw: unknown): ParsedFrame[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_FRAMES_PER_MESSAGE) return null;
  const out: ParsedFrame[] = [];
  let prevSeq = -Infinity;
  for (const frame of raw) {
    if (!Array.isArray(frame) || frame.length < 4 || frame.length > 6) return null;
    const [seq, buttons, yaw, pitch, target, steer] = frame as unknown[];
    if (!Number.isSafeInteger(seq) || (seq as number) < 0) return null;
    if (!Number.isInteger(buttons) || (buttons as number) < 0 || ((buttons as number) & ~ALL_BUTTONS_MASK) !== 0) {
      return null;
    }
    if (typeof yaw !== "number" || !Number.isFinite(yaw)) return null;
    if (typeof pitch !== "number" || !Number.isFinite(pitch)) return null;
    if (frame.length === 5 && (!Number.isInteger(target) || (target as number) < 0 || (target as number) > MAX_PROP_ID)) return null;
    if (frame.length === 6 && (!isDriveAxis(target) || !isDriveAxis(steer))) return null;
    if ((seq as number) <= prevSeq) return null; // must be strictly ascending within a message
    prevSeq = seq as number;
    const parsed: ParsedFrame = {
      seq: seq as number,
      input: {
        buttons: buttons as number,
        yaw: normalizeAngle(yaw),
        pitch: clamp(pitch, -MOVEMENT.pitchLimit, MOVEMENT.pitchLimit),
      },
    };
    if (frame.length === 5) parsed.target = target as number;
    if (frame.length === 6) parsed.input.drive = { throttle: target as number, steer: steer as number };
    out.push(parsed);
  }
  return out;
}

/** Wrap to (-PI, PI]. */
export function normalizeAngle(a: number): number {
  const TWO_PI = Math.PI * 2;
  a = a % TWO_PI;
  if (a > Math.PI) a -= TWO_PI;
  else if (a <= -Math.PI) a += TWO_PI;
  return a;
}

export function clamp(v: number, min: number, max: number): number {
  return v < min ? min : v > max ? max : v;
}

/** Trims, strips control characters and caps length. Falls back when empty. */
export function sanitizePlayerName(raw: unknown, fallback: string): string {
  if (typeof raw !== "string") return fallback;
  const cleaned = raw.replace(/[\u0000-\u001f\u007f]/g, "").trim().slice(0, PLAYER_NAME_MAX_LENGTH);
  return cleaned.length > 0 ? cleaned : fallback;
}

/** Uppercases and strips anything outside the room-code alphabet. */
export function normalizeRoomCode(raw: string): string {
  const upper = raw.toUpperCase();
  let out = "";
  for (const ch of upper) if (ROOM_CODE_ALPHABET.includes(ch)) out += ch;
  return out.slice(0, ROOM_CODE_LENGTH);
}

export function isValidRoomCode(code: string): boolean {
  return code.length === ROOM_CODE_LENGTH && normalizeRoomCode(code) === code;
}
