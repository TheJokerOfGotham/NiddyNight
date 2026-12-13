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

/** Anti-camping consequences the room applies each tick (see CampingSystem). */
export interface RoundModifiers {
  /** Rescue channel length factor (the hunter guarding the cage loosens the lock). */
  rescueScale: number;
  /** Escape hold factor (the hunter guarding the gate). */
  escapeScale: number;
  /** The cage timeout doesn't run while the hunter guards the cage. */
  cagePaused: boolean;
}

export interface ObjectiveRecord {
  /** Work done, in ticks (kept when interrupted). */
  work: number;
  done: boolean;
  /** Session id of whoever is working on it this tick, or null. */
  busyBy: string | null;
}

interface Channel {
  kind: Exclude<ActionKind, "" | "escape">;
  /** Station index, or the downed survivor's id for a capture, or "cage". */
  target: number | string;
  ticks: number;
  startPos: V3;
  startHealth: number;
}

/** What the room must do in the world when round state changes. */
export interface RoundEffects {
  /** Move a captured survivor into the cage (feet position) and end their disguise. */
  capture(id: string, slot: Vec3): void;
  /** Put a rescued survivor back near the cage. */
  release(id: string, near: Vec3): void;
  /** Take a player out of the world (escaped / permanently captured). */
  remove(id: string): void;
  /** Round event for clients' feeds. `survivorsOnly` events are not sent to the hunter. */
  event(e: RoundEventMessage, survivorsOnly?: boolean): void;
  /** The hunter "captured" a decoy: it crumbles (the room removes it and tells the hunter and the owner). */
  decoyFound(id: string): void;
}

/**
 * Objectives, capture, rescue and escape. All decided here, on the server, from
 * the authoritative positions and the Interact button of each player's latest
 * simulated input; clients only hold the key.
 *
 * Channels (hold E): a survivor works on an objective station or the cage lock,
 * the hunter captures a downed survivor. Each tick a channel continues only if
 * the player is still holding E, still in range, still sees the target, has not
 * drifted from where they started, and has not been hurt; otherwise it is
 * interrupted. One player per station / per lock / per downed survivor at a time.
 * Objective work is kept when interrupted; capture and rescue restart.
 *
 * Escape is passive: with the gate open, a survivor standing in the zone for a
 * moment escapes.
 */
export class RoundSystem {
  readonly objectives: ObjectiveRecord[];
  escapeOpen = false;
  private readonly channels = new Map<string, Channel>();
  private readonly escapeHold = new Map<string, number>();
  private readonly downedAt = new Map<string, number>();
  private readonly capturedAt = new Map<string, number>();
  /** Players whose channel was interrupted: they must let go of E before starting another. */
  private readonly needsRelease = new Set<string>();
  /** Set by the room every tick from the anti-camping state. */
  modifiers: RoundModifiers = { rescueScale: 1, escapeScale: 1, cagePaused: false };

  constructor(
    private readonly bodies: PlayerBodies,
    private readonly sites: RoundSites,
    readonly timing: RoundTiming = DEFAULT_TIMING,
  ) {
    this.objectives = sites.objectives.map(() => ({ work: 0, done: false, busyBy: null }));
  }

  get objectivesDone(): number {
    return this.objectives.filter((o) => o.done).length;
  }

  /** New round: every station back to zero, gate closed, no channels. */
  reset(): void {
    for (const o of this.objectives) {
      o.work = 0;
      o.done = false;
      o.busyBy = null;
    }
    this.escapeOpen = false;
    this.channels.clear();
    this.escapeHold.clear();
    this.downedAt.clear();
    this.capturedAt.clear();
    this.slotIndex.clear();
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

  /** The player left (or the round ended): drop their channels and any claims on stations. */
  forget(id: string): void {
    this.channels.delete(id);
    this.escapeHold.delete(id);
    this.downedAt.delete(id);
    this.capturedAt.delete(id);
    this.needsRelease.delete(id);
    for (const o of this.objectives) if (o.busyBy === id) o.busyBy = null;
  }

  /**
   * One server tick of the round. `holding(id)` says whether that player's
   * latest simulated input holds Interact.
   */
  update(tick: number, players: ReadonlyMap<string, RoundPlayer>, holding: (id: string) => boolean, active: boolean, fx: RoundEffects): void {
    for (const o of this.objectives) o.busyBy = null;
    if (!active) {
      for (const [id, p] of players) this.cancel(id, p);
      this.escapeHold.clear();
      return;
    }
    // Timers: a downed survivor nobody captured gets up; a cage left alone too long becomes permanent.
    for (const [id, p] of players) {
      if (p.status === "downed" && tick - (this.downedAt.get(id) ?? tick) >= this.timing.downedRecoverTicks) {
        p.status = "active";
        p.health = BALANCE.downed.recoverHealth;
        this.downedAt.delete(id);
        if (!p.decoy) fx.event({ kind: "got_up", who: id }, true);
      } else if (p.status === "captured" && this.modifiers.cagePaused) {
        // The hunter guarding the cage pauses the timeout: shift the capture time forward.
        this.capturedAt.set(id, (this.capturedAt.get(id) ?? tick) + 1);
      } else if (p.status === "captured" && tick - (this.capturedAt.get(id) ?? tick) >= this.timing.cageTimeoutTicks) {
        this.eliminate(id, p, fx);
      }
    }
    // Channels.
    for (const [id, p] of players) {
      const body = this.bodies.get(id);
      const canAct = p.connected && p.alive && body && (p.role === "hunter" || (p.role === "survivor" && p.status === "active"));
      if (!canAct || !holding(id)) {
        this.cancel(id, p);
        this.needsRelease.delete(id);
        continue;
      }
      let ch = this.channels.get(id);
      if (ch && !this.stillValid(id, p, body, ch, players)) {
        // Interrupted (moved, hurt, out of range, lost sight, target gone): let go of E to start again.
        this.cancel(id, p);
        this.needsRelease.add(id);
        ch = undefined;
      }
      if (!ch && this.needsRelease.has(id)) continue;
      if (!ch) {
        const target = this.findTarget(id, p, body, players);
        if (!target) {
          p.action = "";
          p.actionProgress = 0;
          continue;
        }
        ch = { ...target, ticks: 0, startPos: { x: body.state.x, y: body.state.y, z: body.state.z }, startHealth: p.health };
        this.channels.set(id, ch);
      }
      this.advance(id, p, ch, tick, players, fx);
    }
    // Escape.
    for (const [id, p] of players) {
      const body = this.bodies.get(id);
      if (!this.escapeOpen || p.decoy || p.role !== "survivor" || p.status !== "active" || !p.alive || !p.connected || !body || !insideRect(this.sites.escape.zone, body.state.x, body.state.z)) {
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
      const need = Math.max(1, Math.round(this.timing.escapeTicks * this.modifiers.escapeScale));
      p.actionProgress = Math.min(1, t / need);
      if (t >= need) {
        this.escapeHold.delete(id);
        p.status = "escaped";
        p.alive = false;
        p.action = "";
        p.actionProgress = 0;
        fx.remove(id);
        fx.event({ kind: "escaped", who: id });
      }
    }
  }

  private advance(id: string, p: RoundPlayer, ch: Channel, tick: number, players: ReadonlyMap<string, RoundPlayer>, fx: RoundEffects): void {
    ch.ticks++;
    p.action = ch.kind;
    if (ch.kind === "objective") {
      const o = this.objectives[ch.target as number]!;
      o.busyBy = id;
      o.work++;
      p.actionProgress = Math.min(1, o.work / this.timing.objectiveWorkTicks);
      if (o.work >= this.timing.objectiveWorkTicks) {
        o.done = true;
        o.busyBy = null;
        this.cancel(id, p);
        fx.event({ kind: "objective_done", objective: ch.target as number, count: this.objectivesDone });
        if (!this.escapeOpen && this.objectivesDone >= BALANCE.objectives.required) {
          this.escapeOpen = true;
          fx.event({ kind: "escape_open" });
        }
      }
      return;
    }
    if (ch.kind === "capture") {
      p.actionProgress = Math.min(1, ch.ticks / this.timing.captureTicks);
      if (ch.ticks >= this.timing.captureTicks) {
        const vid = ch.target as string;
        const victim = players.get(vid)!;
        this.cancel(id, p);
        this.capture(vid, victim, tick, players, fx);
      }
      return;
    }
    // rescue
    const need = Math.max(1, Math.round(this.timing.rescueTicks * this.modifiers.rescueScale));
    p.actionProgress = Math.min(1, ch.ticks / need);
    if (ch.ticks >= need) {
      this.cancel(id, p);
      // Release the survivor who has been caged longest.
      const caged = [...players].filter(([, q]) => q.status === "captured").sort((a, b) => (this.capturedAt.get(a[0]) ?? 0) - (this.capturedAt.get(b[0]) ?? 0));
      const first = caged[0];
      if (!first) return;
      const [rid, r] = first;
      this.capturedAt.delete(rid);
      r.status = "active";
      r.health = BALANCE.rescue.health;
      r.protectedUntil = tick + BALANCE.rescue.protectionTicks;
      fx.release(rid, this.sites.holding.release);
      fx.event({ kind: "rescued", who: rid });
    }
  }

  private capture(id: string, p: RoundPlayer, tick: number, players: ReadonlyMap<string, RoundPlayer>, fx: RoundEffects): void {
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
    p.status = "captured";
    this.capturedAt.set(id, tick);
    // First free slot in the cage.
    const used = new Set<number>();
    for (const [qid, q] of players) if (qid !== id && q.status === "captured") used.add(this.slotOf(qid));
    const slots = this.sites.holding.slots;
    let slot = 0;
    while (used.has(slot) && slot < slots.length - 1) slot++;
    this.slotIndex.set(id, slot);
    fx.capture(id, slots[slot]!);
    fx.event({ kind: "captured", who: id });
  }

  private readonly slotIndex = new Map<string, number>();
  private slotOf(id: string): number {
    return this.slotIndex.get(id) ?? -1;
  }

  private eliminate(id: string, p: RoundPlayer, fx: RoundEffects): void {
    this.capturedAt.delete(id);
    p.status = "eliminated";
    p.alive = false;
    p.action = "";
    p.actionProgress = 0;
    fx.remove(id);
    fx.event({ kind: "eliminated", who: id });
  }

  private cancel(id: string, p: RoundPlayer): void {
    const ch = this.channels.get(id);
    if (ch?.kind === "objective") {
      const o = this.objectives[ch.target as number];
      if (o && o.busyBy === id) o.busyBy = null;
    }
    this.channels.delete(id);
    if (p.action !== "escape") {
      p.action = "";
      p.actionProgress = 0;
    }
  }

  /** What holding E would start right now: the hunter captures, a survivor works a station or the lock. */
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
      if (o.done || this.workedBySomeoneElse(i, id)) continue;
      if (this.canReach(body, sites.objectives[i]!.stand, sites.objectives[i]!.point, BALANCE.objectives.range)) return { kind: "objective", target: i };
    }
    const anyCaged = [...players.values()].some((q) => q.status === "captured");
    if (anyCaged && !this.rescuedBySomeoneElse(id) && this.canReach(body, sites.holding.lock.stand, sites.holding.lock.point, BALANCE.rescue.range)) {
      return { kind: "rescue", target: "cage" };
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
      return !this.objectives[i]!.done && !this.workedBySomeoneElse(i, id) && this.canReach(body, site.stand, site.point, BALANCE.objectives.range);
    }
    if (ch.kind === "rescue") {
      const lock = this.sites.holding.lock;
      return [...players.values()].some((q) => q.status === "captured") && this.canReach(body, lock.stand, lock.point, BALANCE.rescue.range);
    }
    const v = players.get(ch.target as string);
    const vb = this.bodies.get(ch.target as string);
    return !!v && !!vb && v.status === "downed" && v.alive && this.captureReach(body, vb) !== null;
  }

  private workedBySomeoneElse(i: number, id: string): boolean {
    for (const [cid, ch] of this.channels) if (cid !== id && ch.kind === "objective" && ch.target === i) return true;
    return false;
  }

  private rescuedBySomeoneElse(id: string): boolean {
    for (const [cid, ch] of this.channels) if (cid !== id && ch.kind === "rescue") return true;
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
