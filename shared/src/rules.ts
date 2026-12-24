import type { MatchPhase, Role, SurvivorStatus } from "./types/player.js";
import { ALL_BUTTONS_MASK, Button } from "./types/player.js";
import { BALANCE } from "./constants/balance.js";
import { PLAYER_CENTER_HEIGHT } from "./constants/movement.js";

/**
 * Which input buttons a player may use right now. Applied identically by the
 * server (authoritative) and by client prediction, so a held hunter or a
 * downed survivor never mispredicts.
 *  - The hunter is held at the spawn during the preparation phase (no moving, no swinging).
 *  - A downed survivor can only crawl (the four movement keys, at CRAWL_MOVE's speed): no sprint, jump,
 *    roll, transform, interact, attack or abilities; they still fall if mid-air.
 *  - A carried survivor does nothing at all (the server holds their body on the hunter's shoulder),
 *    and the hunter carrying them can't sprint (nor jump: HUNTER_CARRY_MOVE).
 *  - Abilities: the hunter's only while the round is active; survivors' in the head start and the
 *    round; warm-up players (lobby) may practise the burst (movement only), never a decoy.
 */
export function allowedButtons(role: Role, status: SurvivorStatus, phase: MatchPhase, carrying = false): number {
  if (role === "hunter" && (phase === "preparation" || phase === "countdown")) return 0;
  if (status === "downed") return Button.Forward | Button.Back | Button.Left | Button.Right;
  if (status === "carried") return 0;
  if (role === "hunter") {
    const abilities = phase === "active" ? 0 : Button.Ability1 | Button.Ability2;
    return ALL_BUTTONS_MASK & ~Button.Revert & ~abilities & ~(carrying ? Button.Sprint : 0);
  }
  if (role === "survivor") {
    const abilities = phase === "active" || phase === "preparation" ? 0 : Button.Ability1 | Button.Ability2;
    return ALL_BUTTONS_MASK & ~Button.Attack & ~abilities;
  }
  // Lobby warm-up (and anyone else): no attack, no decoys.
  return ALL_BUTTONS_MASK & ~Button.Attack & ~Button.Ability1;
}

/**
 * Where a carried survivor's body rides: on the hunter's shoulder, a little
 * behind them, facing the way they face. `hunter` is the hunter's collider
 * centre and heading; `centerToBase` / `radius` describe the carried body's
 * form. Returns the carried body's collider centre. The server holds the body
 * there every tick; the carried survivor's own client draws it there relative
 * to the (interpolated) hunter it sees, so the two never drift apart on screen.
 */
export function carryPose(
  hunter: { x: number; y: number; z: number; heading: number },
  centerToBase: number,
  radius: number,
  out: { x: number; y: number; z: number } = { x: 0, y: 0, z: 0 },
): { x: number; y: number; z: number } {
  const C = BALANCE.carry;
  const back = C.behind + radius * 0.5;
  // Forward for a heading is (-sin h, -cos h) (see viewDirection), so behind is the opposite.
  out.x = hunter.x + Math.sin(hunter.heading) * back;
  out.z = hunter.z + Math.cos(hunter.heading) * back;
  out.y = hunter.y - PLAYER_CENTER_HEIGHT + C.shoulderHeight - centerToBase;
  return out;
}
