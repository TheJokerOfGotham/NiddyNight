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
  eyePoint,
  bodyBounds,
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
  /** Extra health from milk: gone when they go down. */
  milkHealth?: number;
  milkSaved?: number;
  captures: number;
  action: ActionKind;
  actionProgress: number;
  protectedUntil: number;
  /** A decoy (Milestone 6): can be hit, downed and "captured" (which reveals it), never escapes or rescues. */
  decoy?: boolean;
  /** A decoy's pool (see AbilitySystem): full again if it gets back up. */
  propHealth?: number;
  propMax?: number;
  /** Players: tick of the last damage; getting up or being rescued restarts the health-regeneration wait. */
  lastHurtTick?: number;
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
  /** Machine index, the downed survivor's id for a capture (pick-up), the prison index for a rescue or imprison, the gate index for a gate. */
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
  /** Put a rescued survivor (or one freed from the hunter's grasp) back in the world near this point, in normal form. */
  release(id: string, near: Vec3): void;
  /** A downed survivor was picked up: their body now rides on the hunter (the room holds it there each tick). */
  pickUp(id: string, hunter: string): void;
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

interface Carry {
  victim: string;
  /** Tick the survivor was picked up. */
  since: number;
}

/**
 * Machines, capture, prisons, rescue and escape. All decided here, on the
 * server, from the authoritative positions and each player's simulated input
 * (Interact held / freshly pressed, with the frame's sequence number); clients
 * only hold and press the key.
 *
 * Channels (hold E): survivors repair machines (up to two per machine), open a
 * prison lock, or (once enough machines are repaired) open an escape gate at
 * its switch; the hunter picks a downed survivor up, carries them on their
 * shoulder and locks them in a prison of their choice (hold E at its lock).
 * Each tick a channel continues only if the player still holds E, is still in
 * range, still sees the target, has not drifted from where they started, and
 * has not been hurt; otherwise it is interrupted. Machine and gate work is kept
 * when interrupted; pick-up, imprison and rescue restart.
 *
 * Carrying: the carried survivor's body rides on the hunter (the room holds it
 * there). A head-jump on the hunter, or being carried for too long, frees
 * them on the spot; the second capture of the same survivor (when locked up)
 * eliminates them.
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
 * Escape is passive: a survivor standing in an open gate's escape zone for a
 * moment escapes.
 */
export class RoundSystem {
  readonly objectives: ObjectiveRecord[];
  /** Escape gates (map order): opening work, kept when interrupted; `done` = open. */
  readonly gates: ObjectiveRecord[];
  /** Enough machines repaired: the gate switches are live. */
  gatesPowered = false;
  private readonly channels = new Map<string, Channel>();
  /** Hunter id -> the survivor they are carrying. */
  private readonly carrying = new Map<string, Carry>();
  private readonly escapeHold = new Map<string, number>();
  private readonly downedAt = new Map<string, number>();
  private readonly captives = new Map<string, Captive>();
  /** Players whose channel was interrupted: they must let go of E before starting another. */
  private readonly needsRelease = new Set<string>();
  /** Hunter id -> the tick their E press picked someone up or put them down (that press does nothing else). */
  private readonly grabbedAt = new Map<string, number>();
  private checkIds = 0;
  /** Randomness for skill-check timing and windows (replaceable in tests). */
  random: () => number = Math.random;
  /** Skill checks on (always in real rounds; unit tests of plain timing switch them off). */
  skillChecksEnabled = true;

  constructor(
    private readonly bodies: PlayerBodies,
    private readonly sites: RoundSites,
    /** Testing branch: not readonly; the room's switches replace it between rounds. */
    public timing: RoundTiming = DEFAULT_TIMING,
  ) {
    this.objectives = sites.objectives.map(() => ({ work: 0, done: false, workers: 0 }));
    this.gates = sites.escapes.map(() => ({ work: 0, done: false, workers: 0 }));
  }

  /** At least one escape gate is open. */
  get escapeOpen(): boolean {
    return this.gates.some((g) => g.done);
  }

  /** Who this hunter is carrying, or null. */
  carriedBy(hunter: string): string | null {
    return this.carrying.get(hunter)?.victim ?? null;
  }

  /** [hunter, carried survivor] pairs (the room holds each carried body on its hunter). */
  carries(): Array<[string, string]> {
    return [...this.carrying].map(([h, c]) => [h, c.victim]);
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

  /** New round: every machine and gate back to zero, gates closed and unpowered, no channels, nobody carried, empty prisons. */
  reset(): void {
    for (const o of [...this.objectives, ...this.gates]) {
      o.work = 0;
      o.done = false;
      o.workers = 0;
    }
    this.gatesPowered = false;
    this.carrying.clear();
    this.channels.clear();
    this.escapeHold.clear();
    this.downedAt.clear();
    this.captives.clear();
    this.needsRelease.clear();
    this.grabbedAt.clear();
  }

  /** The hunter picked someone up or put them down on this tick (their E press is used up: no door or switch too). */
  grabbedOn(hunter: string, tick: number): boolean {
    return this.grabbedAt.get(hunter) === tick;
  }

  /** The tick a survivor went down (0 if not down). Sent to them and their team only. */
  downedTickOf(id: string): number {
    return this.downedAt.get(id) ?? 0;
  }

  /** The tick a downed survivor gets up by themselves (0 if not down). Sent to them and their team only. */
  recoverTickOf(id: string): number {
    const at = this.downedAt.get(id);
    return at === undefined ? 0 : at + this.timing.downedRecoverTicks;
  }

  /** A survivor's health reached zero: downed (frozen in place; the room drops a disguise to human form). */
  down(id: string, p: RoundPlayer, tick: number, fx: RoundEffects): void {
    p.status = "downed";
    p.health = 0;
    if (p.milkHealth) p.milkHealth = 0;
    if (p.milkSaved) p.milkSaved = 0;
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
    this.carrying.delete(id);
    for (const [h, c] of this.carrying) if (c.victim === id) this.carrying.delete(h);
    this.channels.delete(id);
    this.escapeHold.delete(id);
    this.downedAt.delete(id);
    this.needsRelease.delete(id);
    this.grabbedAt.delete(id);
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
    for (const g of this.gates) g.workers = 0;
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
        if (p.decoy) p.propHealth = p.propMax;
        if (p.lastHurtTick !== undefined) p.lastHurtTick = tick;
        this.downedAt.delete(id);
        if (!p.decoy) fx.event({ kind: "got_up", who: id }, true);
      } else if (p.status === "captured" && tick - (this.captives.get(id)?.at ?? tick) >= this.timing.cageTimeoutTicks) {
        this.eliminate(id, p, fx);
      }
    }
    // Carrying: a hunter who is gone drops their survivor; carried too long, the survivor struggles free.
    for (const [hid, c] of [...this.carrying]) {
      const h = players.get(hid), v = players.get(c.victim);
      if (!v || v.status !== "carried") { this.carrying.delete(hid); continue; }
      if (!h || !h.connected || !h.alive || h.role !== "hunter") this.dropCarried(hid, tick, players, fx, null);
      else if (tick - c.since >= this.timing.carryMaxTicks) this.dropCarried(hid, tick, players, fx, "wriggled_free");
    }
    // Channels.
    const working: Array<[string, RoundPlayer, Channel]> = [];
    const opening: Array<[string, RoundPlayer, Channel]> = [];
    for (const [id, p] of players) {
      const body = this.bodies.get(id);
      const canAct = p.connected && p.alive && body && (p.role === "hunter" || (p.role === "survivor" && p.status === "active"));
      const inp = input(id);
      let ch = this.channels.get(id);
      // During a skill check E needn't be held: the check is resolved by a fresh press (or runs out).
      const inCheck = !!ch?.check;
      // Carrying, a fresh E press away from any prison lock puts the survivor down (still downed).
      if (canAct && p.role === "hunter" && !ch && inp.pressedSeq !== null && this.carrying.has(id) && !this.findTarget(id, p, body, players)) {
        this.putDown(id, tick, players, fx);
        this.needsRelease.add(id);
        p.action = "";
        p.actionProgress = 0;
        continue;
      }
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
      if (ch.kind === "gate") {
        p.action = "gate";
        p.actionProgress = Math.min(1, this.gates[ch.target as number]!.work / this.timing.gateWorkTicks);
        opening.push([id, p, ch]);
        continue;
      }
      this.advance(id, p, ch, tick, players, fx);
    }
    this.work(working, fx, input);
    this.openGates(opening, fx);
    // Escape, through either open door.
    for (const [id, p] of players) {
      const body = this.bodies.get(id);
      // Only an open gate's zone counts.
      const gate = body ? this.sites.escapes.findIndex((e, i) => this.gates[i]!.done && insideRect(e.zone, body.state.x, body.state.z)) : -1;
      const inZone = gate >= 0;
      if (p.decoy || p.role !== "survivor" || p.status !== "active" || !p.alive || !p.connected || !inZone) {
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
   * The hunter lets go of the survivor they carry (a head-jump stun, the
   * survivor struggling free, or the hunter gone): the survivor is back on
   * their feet beside the hunter, in normal form, with some health and a
   * moment of protection. `event` is announced to everyone (null: silently).
   * Returns who was dropped, or null if the hunter carried nobody.
   */
  dropCarried(hunter: string, tick: number, players: ReadonlyMap<string, RoundPlayer>, fx: RoundEffects, event: "jump_rescue" | "wriggled_free" | null): string | null {
    const c = this.carrying.get(hunter);
    if (!c) return null;
    this.carrying.delete(hunter);
    const v = players.get(c.victim);
    const hb = this.bodies.get(hunter) ?? this.bodies.get(c.victim);
    if (!v || v.status !== "carried") return null;
    const h = players.get(hunter);
    if (h) this.cancel(hunter, h);
    v.status = "active";
    v.health = BALANCE.carry.freedHealth;
    if (v.lastHurtTick !== undefined) v.lastHurtTick = tick;
    v.protectedUntil = tick + BALANCE.carry.freedProtectionTicks;
    fx.release(c.victim, this.groundBehind(hb));
    if (event) fx.event({ kind: event, who: c.victim });
    return c.victim;
  }

  /**
   * The hunter puts the survivor they carry down on purpose (E away from a
   * prison): still downed, on the ground behind the hunter, and their time to
   * get up starts again from zero.
   */
  private putDown(hunter: string, tick: number, players: ReadonlyMap<string, RoundPlayer>, fx: RoundEffects): void {
    const c = this.carrying.get(hunter);
    if (!c) return;
    this.carrying.delete(hunter);
    const v = players.get(c.victim);
    if (!v || v.status !== "carried") return;
    this.grabbedAt.set(hunter, tick);
    v.status = "downed";
    v.health = 0;
    this.downedAt.set(c.victim, tick);
    fx.release(c.victim, this.groundBehind(this.bodies.get(hunter) ?? this.bodies.get(c.victim)));
    fx.event({ kind: "put_down", who: c.victim });
  }

  /** On the ground just behind the hunter (where a carried survivor rides), not inside them. */
  private groundBehind(hb: Body | undefined): Vec3 {
    const h0 = hb?.state;
    return h0 && hb ? [h0.x + Math.sin(h0.heading) * 1.0, h0.y + hb.form.centerToBase, h0.z + Math.cos(h0.heading) * 1.0] : [0, 0, 0];
  }

  private checkInterval(): number {
    const S = BALANCE.skillCheck;
    // Real rounds: as tuned; fast test rounds check more often (their machines take seconds).
    const k = this.timing.skillCheckScale;
    return Math.max(30, Math.round((S.intervalTicks + (this.random() * 2 - 1) * S.jitterTicks) * k));
  }

  /** Repair: each machine gets 1 work per tick with one worker, `pairRate` each with two or more. Skill checks start here. */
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
    if (!this.gatesPowered && this.objectivesDone >= BALANCE.objectives.required) {
      this.gatesPowered = true;
      fx.event({ kind: "gates_powered" });
    }
  }

  /** Gate switches: 1 work per tick alone, `pairRate` each with two; an open gate stays open. */
  private openGates(opening: Array<[string, RoundPlayer, Channel]>, fx: RoundEffects): void {
    for (const [, , ch] of opening) this.gates[ch.target as number]!.workers++;
    for (const [, p, ch] of opening) {
      const i = ch.target as number;
      const g = this.gates[i]!;
      if (g.done) continue;
      ch.ticks++;
      g.work += g.workers >= 2 ? BALANCE.gate.pairRate : 1;
      p.actionProgress = Math.min(1, g.work / this.timing.gateWorkTicks);
      if (g.work < this.timing.gateWorkTicks) continue;
      g.done = true;
      g.work = this.timing.gateWorkTicks;
      for (const [cid, c] of this.channels) {
        if (c.kind === "gate" && c.target === i) {
          this.channels.delete(cid);
          this.needsRelease.add(cid);
        }
      }
      for (const [, q, c] of opening) {
        if (c.target === i) {
          q.action = "";
          q.actionProgress = 0;
        }
      }
      fx.event({ kind: "escape_open", gate: i });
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
        this.needsRelease.add(id); // let go of E before locking them up
        this.pickUp(id, vid, victim, tick, fx);
      }
      return;
    }
    if (ch.kind === "imprison") {
      const need = Math.max(1, this.timing.imprisonTicks);
      p.actionProgress = Math.min(1, ch.ticks / need);
      if (ch.ticks >= need) {
        this.cancel(id, p);
        this.needsRelease.add(id);
        this.imprison(id, ch.target as number, tick, players, fx);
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
    if (r.lastHurtTick !== undefined) r.lastHurtTick = tick;
    r.protectedUntil = tick + BALANCE.rescue.protectionTicks;
    fx.release(rid, this.sites.prisons[prison]!.release);
    fx.event({ kind: "rescued", who: rid, prison });
  }

  /** The hunter picks a downed survivor up (a decoy crumbles instead). */
  private pickUp(hunter: string, id: string, p: RoundPlayer, tick: number, fx: RoundEffects): void {
    this.downedAt.delete(id);
    this.cancel(id, p);
    if (p.decoy) {
      fx.decoyFound(id);
      return;
    }
    p.status = "carried";
    this.carrying.set(hunter, { victim: id, since: tick });
    this.grabbedAt.set(hunter, tick);
    fx.pickUp(id, hunter);
    fx.event({ kind: "picked_up", who: id });
  }

  /** The hunter locks the survivor they carry in this prison; the second capture of a survivor eliminates them instead. */
  private imprison(hunter: string, prison: number, tick: number, players: ReadonlyMap<string, RoundPlayer>, fx: RoundEffects): void {
    const c = this.carrying.get(hunter);
    if (!c) return;
    const p = players.get(c.victim);
    this.carrying.delete(hunter);
    if (!p || p.status !== "carried") return;
    p.captures++;
    if (p.captures >= BALANCE.capture.maxCaptures) {
      this.eliminate(c.victim, p, fx);
      return;
    }
    const slot = this.freeSlot(prison);
    if (slot < 0) {
      this.eliminate(c.victim, p, fx); // cannot happen: imprison is only offered at a prison with room
      return;
    }
    p.status = "captured";
    this.captives.set(c.victim, { prison, slot, at: tick });
    fx.capture(c.victim, this.sites.prisons[prison]!.slots[slot]!);
    fx.event({ kind: "captured", who: c.victim, prison });
  }

  /** First free slot of a prison, or -1 if it is full. */
  private freeSlot(prison: number): number {
    const used = new Set<number>();
    for (const c of this.captives.values()) if (c.prison === prison) used.add(c.slot);
    const n = this.sites.prisons[prison]!.slots.length;
    for (let slot = 0; slot < n; slot++) if (!used.has(slot)) return slot;
    return -1;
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

  private workersOn(i: number, id: string, kind: "objective" | "gate" = "objective"): number {
    let n = 0;
    for (const [cid, ch] of this.channels) if (cid !== id && ch.kind === kind && ch.target === i) n++;
    return n;
  }

  /**
   * What holding E would start right now: the hunter picks up a downed
   * survivor, or locks up the one they carry at a prison with room; a survivor
   * repairs a machine, opens a prison lock or opens a powered gate.
   */
  private findTarget(id: string, p: RoundPlayer, body: Body, players: ReadonlyMap<string, RoundPlayer>): Pick<Channel, "kind" | "target"> | null {
    if (p.role === "hunter" && this.carrying.has(id)) {
      for (let i = 0; i < this.sites.prisons.length; i++) {
        const lock = this.sites.prisons[i]!.lock;
        if (this.freeSlot(i) >= 0 && this.canReach(body, lock.stand, lock.point, BALANCE.carry.range)) return { kind: "imprison", target: i };
      }
      return null;
    }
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
    // Machines are repaired by hand: only in human form (a disguised survivor can still rescue and open gates).
    for (let i = 0; i < sites.objectives.length && body.form.prop === NO_PROP; i++) {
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
    if (this.gatesPowered) {
      for (let i = 0; i < sites.escapes.length; i++) {
        const lever = sites.escapes[i]!.lever;
        if (this.gates[i]!.done || this.workersOn(i, id, "gate") >= BALANCE.gate.maxWorkers) continue;
        if (this.canReach(body, lever.stand, lever.point, BALANCE.gate.range)) return { kind: "gate", target: i };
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
      return !this.objectives[i]!.done && body.form.prop === NO_PROP && this.canReach(body, site.stand, site.point, BALANCE.objectives.range);
    }
    if (ch.kind === "rescue") {
      const i = ch.target as number;
      const lock = this.sites.prisons[i]!.lock;
      return this.prisonCounts()[i]! > 0 && this.canReach(body, lock.stand, lock.point, BALANCE.rescue.range);
    }
    if (ch.kind === "imprison") {
      const i = ch.target as number;
      const lock = this.sites.prisons[i]!.lock;
      return this.carrying.has(id) && this.freeSlot(i) >= 0 && this.canReach(body, lock.stand, lock.point, BALANCE.carry.range);
    }
    if (ch.kind === "gate") {
      const i = ch.target as number;
      const lever = this.sites.escapes[i]!.lever;
      return this.gatesPowered && !this.gates[i]!.done && this.canReach(body, lever.stand, lever.point, BALANCE.gate.range);
    }
    const v = players.get(ch.target as string);
    const vb = this.bodies.get(ch.target as string);
    void id;
    return !this.carrying.has(id) && !!v && !!vb && v.status === "downed" && v.alive && this.captureReach(body, vb) !== null;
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
    const eye = eyePoint(body.form, s);
    return this.clear(eye, { x: point[0], y: point[1], z: point[2] });
  }

  /** Hunter-to-downed-copy reach (eye to the copy's surface), with line of sight; null if out of reach. */
  private captureReach(hunter: Body, victim: Body): number | null {
    const e = eyePoint(hunter.form, hunter.state);
    const v = victim.state;
    // Pose-aware (like the swing): a copy lying on its side is longer across and lower.
    const { radius: r, height: h } = victim.form.type ? bodyBounds(victim.form, v) : { radius: victim.form.shape.radius, height: 1.8 };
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
