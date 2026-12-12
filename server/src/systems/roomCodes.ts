import { randomInt } from "node:crypto";
import { ROOM_CODE_ALPHABET, ROOM_CODE_LENGTH } from "@niddynight/shared";

/**
 * Room codes double as Colyseus room IDs, so clients can join with
 * `client.joinById(code)`.
 *
 * Uniqueness is tracked in-process. That is correct for a single server process;
 * a multi-process deployment would need to reserve codes via Presence instead.
 */
const activeCodes = new Set<string>();

export function allocateRoomCode(): string {
  // 31^5 ≈ 28.6M codes; collisions are rare, so a bounded retry is enough.
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = "";
    for (let i = 0; i < ROOM_CODE_LENGTH; i++) code += ROOM_CODE_ALPHABET[randomInt(ROOM_CODE_ALPHABET.length)];
    if (!activeCodes.has(code)) {
      activeCodes.add(code);
      return code;
    }
  }
  throw new Error("Unable to allocate a unique room code");
}

export function releaseRoomCode(code: string): void {
  activeCodes.delete(code);
}
