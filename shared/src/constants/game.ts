/**
 * Game-wide constants shared by client and server.
 * Anything both sides must agree on lives here, so there is one source of truth.
 */

/** Colyseus room name registered on the server. */
export const ROOM_NAME = "niddy_room";

export const MAX_PLAYERS = 6;

/** Authoritative simulation rate. Client prediction runs at the same fixed rate. */
export const SIM_HZ = 60;
export const FIXED_DT = 1 / SIM_HZ;
export const FIXED_DT_MS = 1000 / SIM_HZ;

/** State patch rate (server -> clients). 30 Hz is plenty with interpolation. */
export const PATCH_RATE_MS = 1000 / 30;

/**
 * Client input send rate. The client samples input every sim tick (60 Hz)
 * but batches them, so it sends ~30 messages/second carrying 2 frames each.
 */
export const INPUT_SEND_HZ = 30;
export const SIM_TICKS_PER_INPUT_SEND = SIM_HZ / INPUT_SEND_HZ;

/**
 * Remote players are rendered this far in the past so there are (almost) always
 * two snapshots to interpolate between. ~3 patch intervals absorbs jitter.
 */
export const INTERPOLATION_DELAY_MS = 100;

/** How long the server keeps a dropped (non-consented) player's slot for reconnection. */
export const RECONNECT_GRACE_SECONDS = 10;

export const PLAYER_NAME_MAX_LENGTH = 16;

/** Unambiguous alphabet (no 0/O, 1/I/L) so codes are easy to read aloud. */
export const ROOM_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const ROOM_CODE_LENGTH = 5;

/** Distinct, readable player colours; each player in a room gets a unique index. */
export const PLAYER_COLORS: readonly number[] = [
  0xe8553a, // red-orange
  0x3a9be8, // blue
  0x5fd068, // green
  0xf2c94c, // yellow
  0xb06be8, // purple
  0x4fd6c8, // teal
];
