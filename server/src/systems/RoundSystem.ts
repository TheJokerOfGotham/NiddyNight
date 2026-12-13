import RAPIER from "@dimforge/rapier3d-compat";
import {
  BALANCE,
  DEFAULT_TIMING,
  NO_PROP,
  insideRect,
  type ActionKind,
  type RoundEventMessage,
  type RoundSites,
  type RoundTiming,
  type SkillCheckMessage,
  type SurvivorStatus,
  type Vec3,
} from "@niddynight/shared";
import type { Body, PlayerBodies } from "../physics/PlayerBodies.js";

type V3 = { x: number; y: number; z: number };

/** The fields of a player the round logic reads and writes (the room's PlayerState has them all). */
export interface RoundPlayer {
  role: string;
  status: SurvivorStatus;
  alive: boolean;
  connected: boolean;
  health: number;
  captures: number;
  action: ActionKind;
  actionProgress: number;
  protectedUntil: number;
  /** A decoy (Milestone 6): can be hit, downed and "captured" (which reveals it), never escapes or rescues. */
  decoy?: boolean;
}

export interface ObjectiveRecord {
  /** Work done, in ticks of one survivor's work (kept when interrupted). */
  work: number;
  done: boolean;
  /** How many survivors worked on it this tick. */
  workers: number;
}

/** A running skill check (see BALANCE.skillCheck and SkillCheckMessage). */
interface ActiveCheck {
  id: number;
  startSeq: number;
  leadFrames: number;
  travelFrames: number;
  windowStart: number;
  windowSize: number;
}

interface Channel {
  kind: Exclude<ActionKind, "" | "escape">;
  /** Machine index, the downed survivor's id for a capture, or the prison index for a rescue. */
  target: number | string;
  ticks: number;
  startPos: V3;
  startHealth: number;
  /** Objective work: this survivor's work ticks since the last skill check, and when the next one comes. */
  sinceCheck: number;
  nextCheck: number;
  check: ActiveCheck | null;
}

/** One player's input this tick, as the room simulated it. */
export interface RoundInput {
  /** The latest simulated frame holds Interact (after the role/state button rules). */
  holding: boolean;
  /** Sequence number of a frame simulated this tick that pressed Interact (rising edge), else null. */
  pressedSeq: number | null;
  /** Last input sequence number simulated for this player. */
  seq: number;
}

/** What the room must do in the world when round state changes. */
export interface RoundEffects {
  /** Move a captured survivor into a prison slot (feet position) and end their disguise. */
  capture(id: string, slot: Vec3): void;
  /** Put a rescued survivor back near their prison. */
  release(id: string, near: Vec3): void;
  /** Take a player out of the world (escaped / permanently captured). */
  remove(id: string): void;
  /** Round event for clients' feeds. `survivorsOnly` events are not sent to the hunter. */
  event(e: RoundEventMessage, survivorsOnly?: boolean): void;
  /** An event for one player only. */
  private(id: string, e: RoundEventMessage): void;
  /** A skill check starts for this survivor (sent to them only). */
  skillCheck(id: string, msg: SkillCheckMessage): void;
  /** The hunter "captured" a decoy: it crumbles (the room removes it and tells the hunter and the owner). */
  decoyFound(id: string): void;
}

interface Captive {
  prison: number;
  slot: number;
  at: number;
}

/**
 * Machines, capture, prisons, rescue and escape. All decided here, on the
 * server, from the authoritative positions and each player's simulated input
 * (Interact held / freshly pressed, with the frame's sequence number); clients
 * only hold and press the key.
 *
 * Channels (hold E): survivors repair machines (up to two per machine) or open
 * a prison lock; the hunter captures a downed survivor. Each tick a channel
 * continues only if the player still holds E, is still in range, still sees
 * the target, has not drifted from where they started, and has not been hurt;
 * otherwise it is interrupted. Machine work is kept when interrupted; capture
 * and rescue restart.
 *
 * Skill checks: while repairing, every few seconds of a survivor's own work a
 * needle sweeps along an arc. Its position is defined per input frame
 * (`(seq - startSeq - lead) / travel`), so the frame carrying the survivor's
 * fresh press of E is judged exactly; nothing the client reports is trusted.
 * Inside the window: a bonus. Outside, or no press before the needle reaches
 * the end: progress lost and the machine bangs (everyone hears it at the
 * machine; the hunter's HUD marks it). Work pauses during the check, and E
 * needn't be held.
 *
 * Escape is passive: with the doors open, a survivor standing in either
 * escape zone for a moment escapes.
 */
export class RoundSystem {
  readonly objectives: ObjectiveRecord[];
  escapeOpen = false;
  private readonly channels = new Map<string, Channel>();
  private readonly escapeHold = new Map<string, number>();
  private readonly downedAt = new Map<string, number>();
  private readonly captives = new Map<string, Captive>();
  /** Players whose channel was interrupted: they must let go of E before starting another. */
  private readonly needsRelease = new Set<string>();
  private checkIds = 0;
  /** Randomness for skill-check timing and windows (replaceable in tests). */
  random: () => number = Math.random;
  /** Skill checks on (always in real rounds; unit tests of plain timing switch them off). */
  skillChecksEnabled = true;

  constructor(
    private readonly bodies: PlayerBodies,
    private readonly sites: RoundSites,
    readonly timing: RoundTiming = DEFAULT_TIMING,
  ) {
    this.objectives = sites.objectives.map(() => ({ work: 0, done: false, workers: 0 }));
  }

  get objectivesDone(): number {
    return this.objectives.filter((o) => o.done).length;
  }

  /** Captives per prison. */
  prisonCounts(): number[] {
    const n = this.sites.prisons.map(() => 0);
    for (const c of this.captives.values()) n[c.prison]!++;
    return n;
  }

  /** Which prison (index) a captured survivor is in, or -1. */
  prisonOf(id: string): number {
    return this.captives.get(id)?.prison ?? -1;
  }

  /** The running skill check of a survivor (tests and debugging). */
  checkOf(id: string): Readonly<ActiveCheck> | null {
    return this.channels.get(id)?.check ?? null;
  }

  /** New round: every machine back to zero, doors closed, no channels, empty prisons. */
  reset(): void {
    for (const o of this.objectives) {
      o.work = 0;
      o.done = false;
      o.workers = 0;
    }
    this.escapeOpen = false;
    this.channels.clear();
    this.escapeHold.clear();
    this.downedAt.clear();
    this.captives.clear();
    this.needsRelease.clear();
  }

  /** A survivor's health reached zero: downed (frozen in place, copy still visible). */
  down(id: string, p: RoundPlayer, tick: number, fx: RoundEffects): void {
    p.status = "downed";
    p.health = 0;
    this.downedAt.set(id, tick);
    this.cancel(id, p);
    if (!p.decoy) fx.event({ kind: "downed", who: id }, true);
  }

  /** The player pressed E for something else (a door, a switch): treat E as needing a release first. */
  consume(id: string): void {
    this.needsRelease.add(id);
  }

  /** Damage interrupts whatever the player was channelling (they must press E again). */
  interrupt(id: string, p: RoundPlayer): void {
    if (this.channels.has(id)) this.needsRelease.add(id);
    this.cancel(id, p);
  }

  /** The player left (or the round ended): drop their channels and any claims. Captives keep their place. */
  forget(id: string): void {
    this.channels.delete(id);
    this.escapeHold.delete(id);
    this.downedAt.delete(id);
    this.needsRelease.delete(id);
  }

  /** A captive leaves the game for good (left the room): frees their slot. */
  dropCaptive(id: string): void {
    this.captives.delete(id);
  }

  /**
   * One server tick of the round. `input(id)` is that player's simulated
   * input this tick (Interact held, a fresh press and its frame sequence).
   */
  update(tick: number, players: ReadonlyMap<string, RoundPlayer>, input: (id: string) => RoundInput, active: boolean, fx: RoundEffects): void {
    for (const o of this.objectives) o.workers = 0;
    if (!active) {
      for (const [id, p] of players) this.cancel(id, p);
      this.escapeHold.clear();
      return;
    }
    // Timers: a downed survivor nobody captured gets up; a captive left too long is out.
    for (const [id, p] of players) {
      if (p.status === "downed" && tick - (this.downedAt.get(id) ?? tick) >= this.timing.downedRecoverTicks) {
        p.status = "active";
        p.health = BALANCE.downed.recoverHealth;
        this.downedAt.delete(id);
        if (!p.decoy) fx.event({ kind: "got_up", who: id }, true);
      } else if (p.status === "captured" && tick - (this.captives.get(id)?.at ?? tick) >= this.timing.cageTimeoutTicks) {
        this.eliminate(id, p, fx);
      }
    }
    // Channels.
    const working: Array<[string, RoundPlayer, Channel]> = [];
    for (const [id, p] of players) {
      const body = this.bodies.get(id);
      const canAct = p.connected && p.alive && body && (p.role === "hunter" || (p.role === "survivor" && p.status === "active"));
      const inp = input(id);
      let ch = this.channels.get(id);
      // During a skill check E needn't be held: the check is resolved by a fresh press (or runs out).
      const inCheck = !!ch?.check;
      if (!canAct || (!inp.holding && !inCheck)) {
        this.cancel(id, p);
        this.needsRelease.delete(id);
        continue;
      }
      if (ch && !this.stillValid(id, p, body, ch, players)) {
        // Interrupted (moved, hurt, out of range, lost sight, target gone): let go of E to start again.
        this.cancel(id, p);
        this.needsRelease.add(id);
        ch = undefined;
      }
      if (!ch && this.needsRelease.has(id)) {
        p.action = "";
        p.actionProgress = 0;
        continue;
      }
      if (!ch) {
        const target = this.findTarget(id, p, body, players);
        if (!target) {
          p.action = "";
          p.actionProgress = 0;
          continue;
        }
        ch = { ...target, ticks: 0, startPos: { x: body.state.x, y: body.state.y, z: body.state.z }, startHealth: p.health, sinceCheck: 0, nextCheck: this.checkInterval(), check: null };
        this.channels.set(id, ch);
      }
      if (ch.kind === "objective") {
        p.action = "objective";
        p.actionProgress = Math.min(1, this.objectives[ch.target as number]!.work / this.timing.objectiveWorkTicks);
        if (ch.check) this.resolveCheck(id, p, ch, inp, fx);
        else working.push([id, p, ch]);
        continue;
      }
      this.advance(id, p, ch, tick, players, fx);
    }
    this.work(working, fx, input);
    // Escape, through either open door.
    for (const [id, p] of players) {
      const body = this.bodies.get(id);
      const gate = body ? this.sites.escapes.findIndex((e) => insideRect(e.zone, body.state.x, body.state.z)) : -1;
      const inZone = gate >= 0;
      if (!this.escapeOpen || p.decoy || p.role !== "survivor" || p.status !== "active" || !p.alive || !p.connected || !inZone) {
        if (this.escapeHold.has(id)) {
          this.escapeHold.delete(id);
          if (p.action === "escape") {
            p.action = "";
            p.actionProgress = 0;
          }
        }
        continue;
      }
      const t = (this.escapeHold.get(id) ?? 0) + 1;
      this.escapeHold.set(id, t);
      p.action = "escape";
      const need = Math.max(1, this.timing.escapeTicks);
      p.actionProgress = Math.min(1, t / need);
      if (t >= need) {
        this.escapeHold.delete(id);
        p.status = "escaped";
        p.alive = false;
        p.action = "";
        p.actionProgress = 0;
        fx.remove(id);
        fx.event({ kind: "escaped", who: id, gate });
      }
    }
  }

  /**
   * Frees the longest-held captive (any prison), e.g. after a head-jump.
   * Returns who and from which prison, or null if nobody is captured.
   */
  releaseLongest(tick: number, players: ReadonlyMap<string, RoundPlayer>, fx: RoundEffects): { id: string; prison: number } | null {
    let best: [string, Captive] | null = null;
    for (const [id, c] of this.captives) {
      const p = players.get(id);
      if (!p || p.status !== "captured") continue;
      if (!best || c.at < best[1].at) best = [id, c];
    }
    if (!best) return null;
    const prison = best[1].prison;
    this.free(best[0], players.get(best[0])!, prison, tick, fx);
    return { id: best[0], prison };
  }

  private checkInterval(): number {
    const S = BALANCE.skillCheck;
    // Intervals scale with the machine's work time (identity with the real timing; shorter in fast test rounds).
    const k = this.timing.objectiveWorkTicks / BALANCE.objectives.workTicks;
    return Math.max(30, Math.round((S.intervalTicks + (this.random() * 2 - 1) * S.jitterTicks) * k));
  }

  /** Repair: each machine gets 1 work per tick with one worker, `pairRate` each with two. Skill checks start here. */
  private work(working: Array<[string, RoundPlayer, Channel]>, fx: RoundEffects, input: (id: string) => RoundInput): void {
    for (const [, , ch] of working) this.objectives[ch.target as number]!.workers++;
    for (const [id, p, ch] of working) {
      const i = ch.target as number;
      const o = this.objectives[i]!;
      if (o.done) continue;
      ch.ticks++;
      o.work += o.workers >= 2 ? BALANCE.objectives.pairRate : 1;
      p.actionProgress = Math.min(1, o.work / this.timing.objectiveWorkTicks);
      if (o.work >= this.timing.objectiveWorkTicks) {
        this.complete(i, fx);
        for (const [, q, c] of working) {
          if (c.target === i) {
            q.action = "";
            q.actionProgress = 0;
          }
        }
        continue;
      }
      ch.sinceCheck++;
      if (this.skillChecksEnabled && ch.sinceCheck >= ch.nextCheck) this.startCheck(id, ch, input(id).seq, fx);
    }
  }

  private complete(i: number, fx: RoundEffects): void {
    const o = this.objectives[i]!;
    o.done = true;
    o.work = this.timing.objectiveWorkTicks;
    for (const [cid, c] of this.channels) {
      if (c.kind === "objective" && c.target === i) {
        this.channels.delete(cid);
        this.needsRelease.add(cid);
      }
    }
    fx.event({ kind: "objective_done", objective: i, count: this.objectivesDone });
    if (!this.escapeOpen && this.objectivesDone >= BALANCE.objectives.required) {
      this.escapeOpen = true;
      fx.event({ kind: "escape_open" });
    }
  }

  private startCheck(id: string, ch: Channel, seq: number, fx: RoundEffects): void {
    const S = BALANCE.skillCheck;
    const done = this.objectivesDone;
    const windowSize = S.windowSize * Math.max(0.4, 1 - S.shrinkPerDone * done);
    const travelFrames = Math.max(24, Math.round(S.travelFrames / (1 + S.speedupPerDone * done)));
    const windowStart = S.windowMin + this.random() * Math.max(0, S.windowMax - S.windowMin - windowSize);
    ch.check = { id: ++this.checkIds, startSeq: seq, leadFrames: S.leadFrames, travelFrames, windowStart, windowSize };
    ch.sinceCheck = 0;
    ch.nextCheck = this.checkInterval();
    fx.skillCheck(id, { objective: ch.target as number, ...ch.check });
  }

  /** Needle position (0..1 along the arc) for input frame `seq`. */
  static needle(c: Pick<ActiveCheck, "startSeq" | "leadFrames" | "travelFrames">, seq: number): number {
    return (seq - c.startSeq - c.leadFrames) / c.travelFrames;
  }

  private resolveCheck(id: string, p: RoundPlayer, ch: Channel, inp: RoundInput, fx: RoundEffects): void {
    const c = ch.check!;
    let ok: boolean | null = null;
    if (inp.pressedSeq !== null) {
      const pos = RoundSystem.needle(c, inp.pressedSeq);
      ok = pos >= c.windowStart && pos <= c.windowStart + c.windowSize;
    } else if (RoundSystem.needle(c, inp.seq) > 1) {
      ok = false; // the needle reached the end of the arc
    }
    if (ok === null) return;
    ch.check = null;
    const i = ch.target as number;
    const o = this.objectives[i]!;
    const S = BALANCE.skillCheck;
    if (ok) {
      o.work = Math.min(this.timing.objectiveWorkTicks, o.work + S.successBonus * this.timing.objectiveWorkTicks);
      fx.private(id, { kind: "skill_ok", objective: i, check: c.id });
      if (o.work >= this.timing.objectiveWorkTicks) {
        this.complete(i, fx);
        p.action = "";
        p.actionProgress = 0;
        return;
      }
    } else {
      o.work = Math.max(0, o.work - S.failPenalty * this.timing.objectiveWorkTicks);
      fx.private(id, { kind: "skill_miss", objective: i, check: c.id });
      fx.event({ kind: "machine_fail", objective: i });
    }
    p.actionProgress = Math.min(1, o.work / this.timing.objectiveWorkTicks);
  }

  private advance(id: string, p: RoundPlayer, ch: Channel, tick: number, players: ReadonlyMap<string, RoundPlayer>, fx: RoundEffects): void {
    ch.ticks++;
    p.action = ch.kind;
    if (ch.kind === "capture") {
      p.actionProgress = Math.min(1, ch.ticks / this.timing.captureTicks);
      if (ch.ticks >= this.timing.captureTicks) {
        const vid = ch.target as string;
        const victim = players.get(vid)!;
        this.cancel(id, p);
        this.capture(vid, victim, tick, fx);
      }
      return;
    }
    // rescue at prison `target`
    const need = Math.max(1, this.timing.rescueTicks);
    p.actionProgress = Math.min(1, ch.ticks / need);
    if (ch.ticks >= need) {
      const prison = ch.target as number;
      this.cancel(id, p);
      // Release the survivor who has been in this prison longest.
      let best: [string, Captive] | null = null;
      for (const [cid, c] of this.captives) if (c.prison === prison && (!best || c.at < best[1].at)) best = [cid, c];
      const r = best ? players.get(best[0]) : undefined;
      if (best && r) this.free(best[0], r, prison, tick, fx);
    }
  }

  private free(rid: string, r: RoundPlayer, prison: number, tick: number, fx: RoundEffects): void {
    this.captives.delete(rid);
    r.status = "active";
    r.health = BALANCE.rescue.health;
    r.protectedUntil = tick + BALANCE.rescue.protectionTicks;
    fx.release(rid, this.sites.prisons[prison]!.release);
    fx.event({ kind: "rescued", who: rid, prison });
  }

  private capture(id: string, p: RoundPlayer, tick: number, fx: RoundEffects): void {
    this.downedAt.delete(id);
    this.cancel(id, p);
    if (p.decoy) {
      fx.decoyFound(id);
      return;
    }
    p.captures++;
    if (p.captures >= BALANCE.capture.maxCaptures) {
      this.eliminate(id, p, fx);
      return;
    }
    // The nearest prison (to where they were downed) with a free slot; ties by index.
    const body = this.bodies.get(id);
    const at = body ? body.state : { x: 0, z: 0 };
    const used = this.sites.prisons.map(() => new Set<number>());
    for (const c of this.captives.values()) used[c.prison]!.add(c.slot);
    let best = -1, bestD = Infinity;
    this.sites.prisons.forEach((pr, i) => {
      if (used[i]!.size >= pr.slots.length) return;
      const cx = (pr.area.minX + pr.area.maxX) / 2, cz = (pr.area.minZ + pr.area.maxZ) / 2;
      const d = Math.hypot(cx - at.x, cz - at.z);
      if (d < bestD - 1e-9) { best = i; bestD = d; }
    });
    if (best < 0) {
      this.eliminate(id, p, fx); // every prison full (cannot happen with 6 players)
      return;
    }
    let slot = 0;
    while (used[best]!.has(slot)) slot++;
    p.status = "captured";
    this.captives.set(id, { prison: best, slot, at: tick });
    fx.capture(id, this.sites.prisons[best]!.slots[slot]!);
    fx.event({ kind: "captured", who: id, prison: best });
  }

  private eliminate(id: string, p: RoundPlayer, fx: RoundEffects): void {
    this.captives.delete(id);
    p.status = "eliminated";
    p.alive = false;
    p.action = "";
    p.actionProgress = 0;
    fx.remove(id);
    fx.event({ kind: "eliminated", who: id });
  }

  private cancel(id: string, p: RoundPlayer): void {
    this.channels.delete(id);
    if (p.action !== "escape") {
      p.action = "";
      p.actionProgress = 0;
    }
  }

  private workersOn(i: number, id: string): number {
    let n = 0;
    for (const [cid, ch] of this.channels) if (cid !== id && ch.kind === "objective" && ch.target === i) n++;
    return n;
  }

  /** What holding E would start right now: the hunter captures, a survivor repairs a machine or opens a prison lock. */
  private findTarget(id: string, p: RoundPlayer, body: Body, players: ReadonlyMap<string, RoundPlayer>): Pick<Channel, "kind" | "target"> | null {
    if (p.role === "hunter") {
      let best: { id: string; d: number } | null = null;
      for (const [vid, v] of players) {
        if (v.status !== "downed" || !v.alive || this.capturedBySomeone(vid, id)) continue;
        const vb = this.bodies.get(vid);
        if (!vb) continue;
        const d = this.captureReach(body, vb);
        if (d !== null && (!best || d < best.d)) best = { id: vid, d };
      }
      return best ? { kind: "capture", target: best.id } : null;
    }
    const sites = this.sites;
    for (let i = 0; i < sites.objectives.length; i++) {
      const o = this.objectives[i]!;
      if (o.done || this.workersOn(i, id) >= BALANCE.objectives.maxWorkers) continue;
      if (this.canReach(body, sites.objectives[i]!.stand, sites.objectives[i]!.point, BALANCE.objectives.range)) return { kind: "objective", target: i };
    }
    const counts = this.prisonCounts();
    for (let i = 0; i < sites.prisons.length; i++) {
      const pr = sites.prisons[i]!;
      if (counts[i]! > 0 && !this.rescuedBySomeoneElse(i, id) && this.canReach(body, pr.lock.stand, pr.lock.point, BALANCE.rescue.range)) {
        return { kind: "rescue", target: i };
      }
    }
    return null;
  }

  private stillValid(id: string, p: RoundPlayer, body: Body, ch: Channel, players: ReadonlyMap<string, RoundPlayer>): boolean {
    const s = body.state;
    if (Math.hypot(s.x - ch.startPos.x, s.z - ch.startPos.z) > BALANCE.interaction.maxDrift || Math.abs(s.y - ch.startPos.y) > 0.5) return false;
    if (p.health < ch.startHealth) return false;
    if (ch.kind === "objective") {
      const i = ch.target as number;
      const site = this.sites.objectives[i]!;
      return !this.objectives[i]!.done && this.canReach(body, site.stand, site.point, BALANCE.objectives.range);
    }
    if (ch.kind === "rescue") {
      const i = ch.target as number;
      const lock = this.sites.prisons[i]!.lock;
      return this.prisonCounts()[i]! > 0 && this.canReach(body, lock.stand, lock.point, BALANCE.rescue.range);
    }
    const v = players.get(ch.target as string);
    const vb = this.bodies.get(ch.target as string);
    void id;
    return !!v && !!vb && v.status === "downed" && v.alive && this.captureReach(body, vb) !== null;
  }

  private rescuedBySomeoneElse(prison: number, id: string): boolean {
    for (const [cid, ch] of this.channels) if (cid !== id && ch.kind === "rescue" && ch.target === prison) return true;
    return false;
  }

  private capturedBySomeone(vid: string, id: string): boolean {
    for (const [cid, ch] of this.channels) if (cid !== id && ch.kind === "capture" && ch.target === vid) return true;
    return false;
  }

  /** Within range of a stand point (horizontally, same floor) and the eye sees the panel. */
  private canReach(body: Body, stand: Vec3, point: Vec3, range: number): boolean {
    const s = body.state;
    const feet = s.y + body.form.centerToBase;
    if (Math.hypot(s.x - stand[0], s.z - stand[2]) > range || Math.abs(feet - stand[1]) > 0.6) return false;
    const eye = { x: s.x, y: s.y + body.form.centerToEye, z: s.z };
    return this.clear(eye, { x: point[0], y: point[1], z: point[2] });
  }

  /** Hunter-to-downed-copy reach (eye to the copy's surface), with line of sight; null if out of reach. */
  private captureReach(hunter: Body, victim: Body): number | null {
    const e = { x: hunter.state.x, y: hunter.state.y + hunter.form.centerToEye, z: hunter.state.z };
    const v = victim.state;
    const r = victim.form.shape.radius;
    const h = victim.form.type ? victim.form.type.collision.height : 1.8;
    const mid = { x: v.x, y: v.y + victim.form.centerToBase + h / 2, z: v.z };
    const d = Math.hypot(mid.x - e.x, mid.y - e.y, mid.z - e.z) - r;
    if (d > BALANCE.capture.range) return null;
    const original = victim.form.prop !== NO_PROP ? this.bodies.props.collider(victim.form.prop) : undefined;
    return this.clear(e, mid, original) ? d : null;
  }

  /** Nothing solid between two points (the last 5 cm, the target's own surface, is ignored). */
  private clear(from: V3, to: V3, ignore?: RAPIER.Collider): boolean {
    const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (dist < 0.06) return true;
    const ray = new RAPIER.Ray(from, { x: (to.x - from.x) / dist, y: (to.y - from.y) / dist, z: (to.z - from.z) / dist });
    return this.bodies.phys.world.castRay(ray, dist - 0.05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore) === null;
  }
}
