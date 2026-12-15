import type { MatchPhase, Role } from "./types/player.js";

/**
 * Lobby role selection, voice chat permissions and the hunter-proximity
 * ("dread") effect: the rules the server enforces, shared so the client shows
 * exactly what the server decides and tests can check both against one source.
 */

/** A player's lobby choice: nothing yet, or the role they want for the next match. */
export type RolePick = "" | "survivor" | "hunter";

export function isRolePick(v: unknown): v is Exclude<RolePick, ""> {
  return v === "survivor" || v === "hunter";
}

/** Microphone state a client reports (shown to everyone in the room). */
export type MicState = "off" | "live" | "muted" | "blocked";
/** No voice system running (never asked), mic live, mic muted by its owner, or no permission / no device. */
export const MIC_STATES: readonly MicState[] = ["off", "live", "muted", "blocked"];

export const VOICE = {
  /** Largest accepted SDP (offer / answer) in characters. */
  maxSdp: 16_000,
  /** ICE candidates per signal message (clients batch them), and the size of one. */
  maxCandidates: 16,
  maxCandidate: 600,
  /** Minimum time between two Global Voice toggles by one player (60 ticks/s). */
  modeCooldownTicks: 60,
  /** Opus target bitrate per peer (bits/s): speech quality, a small fraction of a broadband uplink. */
  maxBitrate: 32_000,
} as const;

/** Voice group of a role while a round is running: survivors, the hunter, and everyone else (mid-round spectators). */
function voiceTeam(role: Role): "s" | "h" | "x" {
  return role === "survivor" ? "s" : role === "hunter" ? "h" : "x";
}

/**
 * May players with these roles hear each other? (Symmetric: a pair either has
 * a voice connection or not.) Lobby, countdown and results: everyone. During a
 * round (head start and live): teammates only, unless Global Voice is on.
 */
export function voiceAllowed(phase: MatchPhase, a: Role, b: Role, global: boolean): boolean {
  if (phase !== "preparation" && phase !== "active") return true;
  if (global) return true;
  return voiceTeam(a) === voiceTeam(b);
}

/** Voice mode as the HUD names it. */
export function voiceModeLabel(phase: MatchPhase, global: boolean): "lobby" | "global" | "team" {
  if (phase !== "preparation" && phase !== "active") return "lobby";
  return global ? "global" : "team";
}

export const PROXIMITY = {
  /** Beyond this distance (metres, hunter to survivor) there is no effect. */
  startDistance: 22,
  /** At or inside this distance the effect is at full strength. */
  fullDistance: 3,
  /** The server sends a coarse level 0..levels (never a distance): smoothed on the client. */
  levels: 16,
  /** At most one level update per survivor this often (ticks). */
  minIntervalTicks: 6,
  /** Client smoothing time constants (seconds): rising (dread builds) and falling (it eases off). */
  riseSeconds: 0.7,
  fallSeconds: 1.6,
  /** Strongest vignette (edge opacity at full intensity): dark enough to feel, never hiding the view. */
  maxVignette: 0.85,
  /** Heartbeat rate from first hint to full (beats per minute). */
  minBpm: 58,
  maxBpm: 138,
  /** Heartbeat loudness at first hint and at full (gain on the ambience bus): never louder than gameplay sounds. */
  minBeatGain: 0.08,
  maxBeatGain: 0.32,
  /** How far the music bed dips at full intensity (fraction of its normal level kept). */
  musicFloor: 0.15,
} as const;

/** Distance (metres) to a dread level 0..PROXIMITY.levels: smoothstep between start and full distance, quantised. */
export function dreadLevel(distance: number): number {
  if (!Number.isFinite(distance) || distance >= PROXIMITY.startDistance) return 0;
  const t = Math.min(1, (PROXIMITY.startDistance - distance) / (PROXIMITY.startDistance - PROXIMITY.fullDistance));
  const s = t * t * (3 - 2 * t);
  return Math.max(t > 0 ? 1 : 0, Math.round(s * PROXIMITY.levels));
}

/** Level to intensity 0..1. */
export function dreadIntensity(level: number): number {
  return Math.min(1, Math.max(0, level / PROXIMITY.levels));
}

/** One step of the client's smoothing toward `target` (0..1) over `dt` seconds. */
export function smoothDread(current: number, target: number, dt: number): number {
  const tau = target > current ? PROXIMITY.riseSeconds : PROXIMITY.fallSeconds;
  const next = current + (target - current) * (1 - Math.exp(-dt / tau));
  return Math.abs(next - target) < 1e-4 ? target : next;
}

/** Edge opacity of the vignette for a smoothed intensity (eased in, so the first hint is subtle). */
export function vignetteOpacity(intensity: number): number {
  const i = Math.min(1, Math.max(0, intensity));
  return PROXIMITY.maxVignette * i * (0.35 + 0.65 * i);
}

/** Heartbeat for a smoothed intensity: beats per minute, gain, and how much of the music bed remains. */
export function heartbeat(intensity: number): { bpm: number; gain: number; music: number } {
  const i = Math.min(1, Math.max(0, intensity));
  if (i <= 0.01) return { bpm: 0, gain: 0, music: 1 };
  return {
    bpm: PROXIMITY.minBpm + (PROXIMITY.maxBpm - PROXIMITY.minBpm) * i,
    gain: PROXIMITY.minBeatGain + (PROXIMITY.maxBeatGain - PROXIMITY.minBeatGain) * i,
    music: 1 - (1 - PROXIMITY.musicFloor) * i,
  };
}
