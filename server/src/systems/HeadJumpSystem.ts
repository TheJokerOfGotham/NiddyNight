import { BALANCE, NO_PROP, headJumpCrown, headJumpDrift, headJumpReach, headJumpRewind, type MoveState } from "@niddynight/shared";
import type { PlayerBodies } from "../physics/PlayerBodies.js";
import type { MotionHistory } from "./MotionHistory.js";

/** What the head-jump rules need to know about a player (or a decoy). */
export interface HeadJumpPlayer {
  role: string;
  status: string;
  alive: boolean;
  connected: boolean;
  decoy?: boolean;
}

export type HeadJumpOutcome =
  /** Landed on the head: the hunter is stunned (the caller makes them drop whoever they carry). */
  | { kind: "stun"; jumper: string; hunter: string }
  /** Landed on the head, but nothing happens (hunter stunned/immune, jumper cooling down). */
  | { kind: "bonk"; jumper: string; hunter: string; reason: "stunned" | "immune" | "cooldown" };

interface JumperState {
  /** Base height at the end of the previous tick. */
  prevBase: number;
  /** Set by a trigger; cleared once the jumper stands on the ground again (one landing triggers once). */
  spent: boolean;
  /** Tick from which this survivor may stun again. */
  readyAt: number;
}

/**
 * Head-jump stun, fully server-side (it frees only a survivor the hunter is
 * carrying, never a prisoner; see BALANCE.headJump). Each tick (after every body
 * has moved) it looks for a disguised survivor whose base passed down through
 * the hunter's crown while overlapping the hunter horizontally. Player
 * colliders are sensors (they pass through each other), so this is a crossing
 * test, not a contact: above the crown a tick ago, at or below it now, each
 * against the crown of its own tick (the hunter may be jumping too). It fires
 * once per descent, and a jumper must touch the ground again before another
 * landing counts. Stun state lives in the hunter's MoveState (`stun`), counted
 * down by the shared movement step.
 *
 * The hunter counts where they are, and where the jumper saw them: drawn in the
 * past, by the interpolation delay and the jumper's ping (measured by the
 * server, capped; `headJumpRewind`). The rewound position comes from the
 * server's own history, never across a teleport, and the jumper must be no
 * further from the hunter's present position than a sprint over that time explains.
 */
export class HeadJumpSystem {
  private readonly jumpers = new Map<string, JumperState>();
  /** Per hunter: tick until which a new stun is refused (stun + immunity). */
  private readonly immuneUntil = new Map<string, number>();

  /** Per survivor, between successful head-jumps. Testing branch: the room's Short timers switch sets it. */
  cooldownTicks: number = BALANCE.headJump.cooldownTicks;

  /** `history` must hold this tick already when `update` runs. Without one, only the hunter's present position counts. */
  constructor(private readonly bodies: PlayerBodies, private readonly history: MotionHistory | null = null) {}

  /** A hunter's stun ticks left (0 = free). */
  stunOf(id: string): number {
    return this.bodies.get(id)?.state.stun ?? 0;
  }

  /** Tick until which this hunter can't be stunned again (0 if never stunned). */
  immunityOf(id: string): number {
    return this.immuneUntil.get(id) ?? 0;
  }

  /** Tick from which this survivor may stun again. */
  readyAt(id: string): number {
    return this.jumpers.get(id)?.readyAt ?? 0;
  }

  /** Round reset / player left. */
  forget(id: string): void {
    this.jumpers.delete(id);
    this.immuneUntil.delete(id);
  }

  reset(): void {
    this.jumpers.clear();
    this.immuneUntil.clear();
  }

  /**
   * One tick. Returns what happened; a "stun" has already stunned the hunter,
   * and the caller makes them drop whoever they carry and sends feedback.
   * `pingTicks`: a jumper's round trip as the server measured it.
   */
  update(tick: number, players: ReadonlyMap<string, HeadJumpPlayer>, active: boolean, pingTicks: (id: string) => number = () => 0): HeadJumpOutcome[] {
    const H = BALANCE.headJump;
    const out: HeadJumpOutcome[] = [];
    const hunters: Array<[string, MoveState]> = [];
    for (const [id, p] of players) {
      if (p.role !== "hunter" || !p.alive || !p.connected) continue;
      const b = this.bodies.get(id);
      if (b) hunters.push([id, b.state]);
    }
    for (const [id, p] of players) {
      if (p.role !== "survivor" || p.decoy) continue;
      const body = this.bodies.get(id);
      if (!body || body.form.prop === NO_PROP || !p.alive || !p.connected || p.status !== "active") {
        this.jumpers.delete(id);
        continue;
      }
      const s = body.state;
      const base = s.y + body.form.centerToBase;
      let j = this.jumpers.get(id);
      if (!j) {
        j = { prevBase: base, spent: false, readyAt: 0 };
        this.jumpers.set(id, j);
        continue;
      }
      const prevBase = j.prevBase;
      j.prevBase = base;
      if (j.spent) {
        // Re-armed only by standing on real ground (not still bouncing about on the head).
        if (s.grounded) j.spent = false;
        continue;
      }
      if (!active || hunters.length === 0 || s.vy > -H.minFallSpeed) continue;
      const reach = headJumpReach(body.form.shape.radius);
      const back = headJumpRewind(pingTicks(id));
      for (const [hid, hs] of hunters) {
        // Where they are (just placed there: as if they had stood there); else where the jumper saw them, if they can have come from there.
        let crown = this.landing(prevBase, base, s, reach, hs, this.history?.at(hid, tick, 1) ?? hs);
        if (crown === null && this.history && Math.hypot(s.x - hs.x, s.z - hs.z) <= reach + headJumpDrift(back)) {
          const seen = this.history.at(hid, tick, back), before = this.history.at(hid, tick, back + 1);
          if (seen && before) crown = this.landing(prevBase, base, s, reach, seen, before);
        }
        if (crown === null) continue;
        j.spent = true;
        // Bounce off the head (the client reconciles to this like any server-side push).
        s.vy = Math.fround(H.bounceSpeed);
        s.y = Math.fround(s.y + (crown - base));
        s.grounded = false;
        const hunterBody = this.bodies.get(hid)!;
        let reason: (HeadJumpOutcome & { kind: "bonk" })["reason"] | null = null;
        if (hunterBody.state.stun > 0) reason = "stunned";
        else if (tick < (this.immuneUntil.get(hid) ?? 0)) reason = "immune";
        else if (tick < j.readyAt) reason = "cooldown";
        if (reason) {
          out.push({ kind: "bonk", jumper: id, hunter: hid, reason });
        } else {
          this.stun(hid, tick);
          j.readyAt = tick + this.cooldownTicks;
          out.push({ kind: "stun", jumper: id, hunter: hid });
        }
        break;
      }
    }
    for (const id of [...this.jumpers.keys()]) if (!players.has(id)) this.jumpers.delete(id);
    return out;
  }

  /** The crown a jumper's base came down through, on a hunter at `h` who was at `before` a tick earlier; null if it didn't. */
  private landing(prevBase: number, base: number, at: MoveState, reach: number, h: MoveState, before: MoveState): number | null {
    const crown = headJumpCrown(h.y);
    if (!(prevBase > headJumpCrown(before.y) && base <= crown)) return null;
    return Math.hypot(at.x - h.x, at.z - h.z) <= reach ? crown : null;
  }

  /** Stuns a hunter for exactly `stunTicks` (cancelling a slam in progress); immunity starts when it ends. */
  private stun(hid: string, tick: number): void {
    const H = BALANCE.headJump;
    const st = this.bodies.get(hid)!.state;
    st.stun = H.stunTicks;
    st.skillTicks = 0;
    st.vx = st.vz = 0;
    this.immuneUntil.set(hid, tick + H.stunTicks + H.immunityTicks);
  }
}
