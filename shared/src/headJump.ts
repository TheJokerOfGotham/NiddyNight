import { BALANCE } from "./constants/balance.js";
import { FIXED_DT, FIXED_DT_MS, INTERPOLATION_DELAY_MS, SIM_TICKS_PER_INPUT_SEND } from "./constants/game.js";
import { HUNTER_FORM } from "./props/physics.js";

/**
 * Head-jump geometry (BALANCE.headJump): the rules the server enforces, shared
 * so the client's landing cue shows what the server will accept.
 */

const H = BALANCE.headJump;

/**
 * How far behind the server's present a survivor sees the hunter even without any ping, in ticks:
 * remote players are drawn INTERPOLATION_DELAY_MS late, and an input waits for the
 * rest of its message and then for its turn on the server.
 */
export const HEAD_JUMP_DRAW_TICKS = Math.round(INTERPOLATION_DELAY_MS / FIXED_DT_MS) + SIM_TICKS_PER_INPUT_SEND;

/** How many ticks ago the hunter stood where a survivor with this ping (in ticks) sees them. The ping counts up to a cap. */
export function headJumpRewind(pingTicks: number): number {
  return HEAD_JUMP_DRAW_TICKS + Math.max(0, Math.min(H.maxPingTicks, Math.round(pingTicks)));
}

/** Height a prop's base must pass down through to land on a hunter whose centre is at `y`. */
export function headJumpCrown(y: number): number {
  return y + HUNTER_FORM.shape.halfHeight + HUNTER_FORM.shape.radius - H.crownDrop;
}

/** Largest horizontal distance between the centres that still counts as on the head. */
export function headJumpReach(propRadius: number): number {
  return HUNTER_FORM.shape.radius + H.overlap * propRadius;
}

/** The furthest a hunter can have run in that many ticks (m). */
export function headJumpDrift(ticks: number): number {
  return BALANCE.hunter.sprintSpeed * ticks * FIXED_DT;
}
