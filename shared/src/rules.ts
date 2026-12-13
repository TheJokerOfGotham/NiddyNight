import type { MatchPhase, Role, SurvivorStatus } from "./types/player.js";
import { ALL_BUTTONS_MASK, Button } from "./types/player.js";

/**
 * Which input buttons a player may use right now. Applied identically by the
 * server (authoritative) and by client prediction, so a held hunter or a
 * downed survivor never mispredicts.
 *  - The hunter is held at the spawn during the preparation phase (no moving, no swinging).
 *  - A downed survivor can't move, jump, transform, interact, attack or use abilities; they still fall if mid-air.
 *  - Abilities: the hunter's only while the round is active; survivors' in the head start and the
 *    round; warm-up players (lobby) may practise the burst (movement only), never a decoy.
 */
export function allowedButtons(role: Role, status: SurvivorStatus, phase: MatchPhase): number {
  if (role === "hunter" && (phase === "preparation" || phase === "countdown")) return 0;
  if (status === "downed") return 0;
  if (role === "hunter") {
    const abilities = phase === "active" ? 0 : Button.Ability1 | Button.Ability2;
    return ALL_BUTTONS_MASK & ~Button.Revert & ~abilities;
  }
  if (role === "survivor") {
    const abilities = phase === "active" || phase === "preparation" ? 0 : Button.Ability1 | Button.Ability2;
    return ALL_BUTTONS_MASK & ~Button.Attack & ~abilities;
  }
  // Lobby warm-up (and anyone else): no attack, no decoys.
  return ALL_BUTTONS_MASK & ~Button.Attack & ~Button.Ability1;
}
