import { MOVEMENT } from "../constants/movement.js";
import { PLAYER_NAME_MAX_LENGTH, ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "../constants/game.js";
import { ALL_BUTTONS_MASK, type MoveInput } from "../types/player.js";

/** Client -> server message types. */
export const ClientMessage = {
  Input: "input",
} as const;

/** Options sent with create/join. */
export interface JoinOptions {
  name?: string;
}

/**
 * One input frame on the wire: [seq, buttons, yaw, pitch].
 * A tuple keeps msgpack payloads small (no repeated keys).
 */
export type InputFrame = [seq: number, buttons: number, yaw: number, pitch: number];

/** Payload of ClientMessage.Input: frames in ascending seq order. */
export type InputMessage = InputFrame[];

/**
 * Upper bound on frames in one message. Normal traffic is 2; extra headroom
 * covers a client tab that stalled briefly and is flushing a backlog.
 */
export const MAX_FRAMES_PER_MESSAGE = 8;

export function encodeInputFrame(seq: number, input: MoveInput): InputFrame {
  return [seq, input.buttons, input.yaw, input.pitch];
}

export type ParsedFrame = { seq: number; input: MoveInput };

/**
 * Validates an untrusted input message. Returns null if anything is malformed;
 * the server drops the whole message in that case rather than guessing.
 */
export function parseInputMessage(raw: unknown): ParsedFrame[] | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > MAX_FRAMES_PER_MESSAGE) return null;
  const out: ParsedFrame[] = [];
  let prevSeq = -Infinity;
  for (const frame of raw) {
    if (!Array.isArray(frame) || frame.length !== 4) return null;
    const [seq, buttons, yaw, pitch] = frame as unknown[];
    if (!Number.isSafeInteger(seq) || (seq as number) < 0) return null;
    if (!Number.isInteger(buttons) || (buttons as number) < 0 || ((buttons as number) & ~ALL_BUTTONS_MASK) !== 0) {
      return null;
    }
    if (typeof yaw !== "number" || !Number.isFinite(yaw)) return null;
    if (typeof pitch !== "number" || !Number.isFinite(pitch)) return null;
    if ((seq as number) <= prevSeq) return null; // must be strictly ascending within a message
    prevSeq = seq as number;
    out.push({
      seq: seq as number,
      input: {
        buttons: buttons as number,
        yaw: normalizeAngle(yaw),
        pitch: clamp(pitch, -MOVEMENT.pitchLimit, MOVEMENT.pitchLimit),
      },
    });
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
