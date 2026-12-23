import { BALANCE, copyMoveState, createMoveState, headJumpRewind, type MoveState } from "@niddynight/shared";
import type { PlayerBodies } from "../physics/PlayerBodies.js";

/** Consecutive samples further apart than this (m) were a teleport (respawn, release): nothing is judged across them. */
export const TELEPORT_GAP = 2;

/** One remembered server tick of a body: where it was, in which form. */
export interface Sample { tick: number; prop: number; s: MoveState }

/** As far back as anything looks: a swing's window, and a head-jump's rewind with the tick before it (a crossing takes two). */
const KEEP = Math.max(BALANCE.melee.sweepTicks + BALANCE.melee.maxPingTicks, headJumpRewind(BALANCE.headJump.maxPingTicks) + 2);

/**
 * Where every body was over the last few server ticks, for what is judged by
 * what a player had on screen (swings, head-jumps). Only positions the server
 * itself simulated.
 */
export class MotionHistory {
  /** Per body: its last `KEEP` ticks, oldest first (entries are reused). */
  private readonly rings = new Map<string, Sample[]>();

  constructor(private readonly bodies: PlayerBodies) {}

  /** End of a server tick: remember where these bodies are. */
  record(tick: number, ids: Iterable<string>): void {
    for (const id of ids) {
      const b = this.bodies.get(id);
      if (!b) continue;
      let ring = this.rings.get(id);
      if (!ring) this.rings.set(id, (ring = []));
      const e = ring.length >= KEEP ? ring.shift()! : { tick: 0, prop: 0, s: createMoveState() };
      copyMoveState(b.state, e.s);
      e.tick = tick;
      e.prop = b.form.prop;
      ring.push(e);
    }
  }

  /** A body's remembered ticks, oldest first. */
  ring(id: string): Sample[] | undefined {
    return this.rings.get(id);
  }

  /** Where a body was `back` ticks before `tick`, if it can be followed there: remembered, and no teleport since. */
  at(id: string, tick: number, back: number): MoveState | null {
    const ring = this.rings.get(id), body = this.bodies.get(id);
    if (!ring || !body) return null;
    let newer: MoveState = body.state;
    for (let i = ring.length - 1; i >= 0; i--) {
      const e = ring[i]!;
      if (Math.hypot(e.s.x - newer.x, e.s.y - newer.y, e.s.z - newer.z) > TELEPORT_GAP) return null;
      if (tick - e.tick >= back) return tick - e.tick === back ? e.s : null;
      newer = e.s;
    }
    return null;
  }

  /** A body left (or was removed). */
  forget(id: string): void {
    this.rings.delete(id);
  }

  reset(): void {
    this.rings.clear();
  }
}
