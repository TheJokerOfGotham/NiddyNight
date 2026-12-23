import RAPIER from "@dimforge/rapier3d-compat";
import {
  BALANCE,
  NO_PROP,
  PLAYER_SHAPE,
  doorLeafBox,
  formFitsAt,
  formSpec,
  insideRect,
  type FormSpec,
  type MapDefinition,
  type NoticeCode,
  type Rect,
} from "@niddynight/shared";
import type { Body, PlayerBodies } from "../physics/PlayerBodies.js";
import { applyKnockback, type Combatant } from "./CombatSystem.js";
import { isSpent, propHealthMax, takeDamage } from "./HealthSystem.js";
import type { RoundPlayer } from "./RoundSystem.js";

type V3 = { x: number; y: number; z: number };

/** A decoy: a prop copy nobody controls. It takes hits and slams exactly like a disguised survivor. */
export interface DecoyRecord extends RoundPlayer {
  id: string;
  /** Session id of the survivor who placed it (server only; never synced). */
  owner: string;
  /** Prop type id (what it looks like). */
  type: string;
  expiresTick: number;
  decoy: true;
  role: "survivor";
  /** What hits take, exactly like a disguised survivor's (its `health` is never touched before it is down). */
  propHealth: number;
  propMax: number;
}

/** What the abilities need to know about a player (PlayerState has it all). */
export interface AbilityPlayer {
  role: string;
  status: string;
  alive: boolean;
  connected: boolean;
  health: number;
  propHealth?: number;
  protectedUntil: number;
  abilityReadyTick: number;
  scanTick: number;
}

export type ScanOutcome =
  | { ok: false; reason: "not_hunter" | "not_active" | "busy" | "cooldown" }
  | { ok: true; count: number; quadrants: number; detected: string[] };

export type DecoyOutcome = { ok: false; code: NoticeCode } | { ok: true; decoy: DecoyRecord };

export interface SlamHit {
  id: string;
  damage: number;
  /** It emptied a decoy (the room downs it). Never a survivor. */
  downed: boolean;
}

const S = BALANCE.abilities;

/**
 * Hunter and survivor abilities that the server resolves itself:
 *  - Prop Scan (hunter, Q): counts disguised survivors within range and which
 *    quarter around the hunter they are in. Nothing else leaves the server.
 *  - Ground Slam shockwave (hunter, F): starting it and the recovery are movement
 *    (shared step); on the tick it starts the room calls slam() to hit what is in range.
 *  - Decoys (survivor, Q): placed beside the survivor, simulated as prop bodies
 *    with no input, expire after a while.
 * Burst (survivor, F) is pure movement and needs nothing here.
 */
export class AbilitySystem {
  readonly decoys = new Map<string, DecoyRecord>();
  private readonly used = new Map<string, number>();
  private nextId = 1;
  /** Prop Scan cooldown. Testing branch: the room's Short timers switch sets it. */
  scanCooldownTicks: number = S.scan.cooldownTicks;

  constructor(
    private readonly bodies: PlayerBodies,
    private readonly map: MapDefinition,
  ) {}

  /** New round / back to the lobby: no decoys, fresh allowances. */
  reset(): void {
    for (const id of [...this.decoys.keys()]) this.remove(id);
    this.used.clear();
  }

  decoysLeft(owner: string): number {
    return Math.max(0, S.decoy.maxPerSurvivorPerRound - (this.used.get(owner) ?? 0));
  }

  /** Prop Scan from the hunter's current position, facing `yaw`. */
  scan(hunterId: string, p: AbilityPlayer, yaw: number, tick: number, players: ReadonlyMap<string, AbilityPlayer>, active: boolean): ScanOutcome {
    const body = this.bodies.get(hunterId);
    if (p.role !== "hunter" || !p.alive || !body) return { ok: false, reason: "not_hunter" };
    if (!active) return { ok: false, reason: "not_active" };
    if (body.state.skillTicks > 0) return { ok: false, reason: "busy" };
    if (tick < p.abilityReadyTick) return { ok: false, reason: "cooldown" };
    p.abilityReadyTick = tick + this.scanCooldownTicks;
    p.scanTick = tick;
    const h = body.state;
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const rx = Math.cos(yaw), rz = -Math.sin(yaw);
    let count = 0, quadrants = 0;
    const detected: string[] = [];
    for (const [id, q] of players) {
      if (q.role !== "survivor" || q.status !== "active" || !q.alive) continue;
      const b = this.bodies.get(id);
      if (!b || b.form.prop === NO_PROP) continue; // only player-controlled props
      const dx = b.state.x - h.x, dy = b.state.y - h.y, dz = b.state.z - h.z;
      if (Math.hypot(dx, dy, dz) > S.scan.radius) continue;
      count++;
      detected.push(id);
      const f = dx * fx + dz * fz, r = dx * rx + dz * rz;
      quadrants |= Math.abs(f) >= Math.abs(r) ? (f >= 0 ? 1 : 4) : r >= 0 ? 2 : 8;
    }
    return { ok: true, count, quadrants, detected };
  }

  /**
   * The slam's shockwave, on the tick the hunter starts it. Hits every
   * active, unprotected survivor (disguised or in human form, like a swing) and
   * decoy inside a sphere around the hunter's body (so jumping or climbing on
   * something is no escape) that the slam can "see" (walls, floors and closed
   * doors shield). Knockback and tip like a swing, but harder; a little damage that can break a disguise but never downs a survivor.
   */
  slam(hunterId: string, tick: number, actors: ReadonlyMap<string, Combatant>): SlamHit[] {
    const hb = this.bodies.get(hunterId);
    if (!hb) return [];
    const origin = { x: hb.state.x, y: hb.state.y, z: hb.state.z };
    const hits: SlamHit[] = [];
    for (const [id, a] of actors) {
      if (id === hunterId || a.role !== "survivor" || !a.alive || a.status !== "active" || tick < a.protectedUntil) continue;
      const b = this.bodies.get(id);
      if (!b) continue;
      if (Math.hypot(b.state.x - origin.x, b.state.y - origin.y, b.state.z - origin.z) > S.slam.radius) continue;
      const base = b.state.y + b.form.centerToBase;
      const mid = { x: b.state.x, y: base + Math.min(0.5, (b.form.type?.collision.height ?? 1) / 2), z: b.state.z };
      if (!this.clear(origin, mid, this.bodies.props.collider(b.form.prop))) continue;
      const damage = takeDamage(a, S.slam.damage, S.slam.minHealthLeft);
      const downed = isSpent(a);
      if (!downed) applyKnockback(hb, b, S.slam.knockbackHorizontal, S.slam.knockbackVertical, S.slam.knockbackTilt);
      hits.push({ id, damage, downed });
    }
    return hits;
  }

  /** A survivor drops a decoy of their current disguise beside them. */
  placeDecoy(ownerId: string, p: AbilityPlayer, tick: number, inRound: boolean): DecoyOutcome {
    const body = this.bodies.get(ownerId);
    if (!inRound || p.role !== "survivor" || p.status !== "active" || !p.alive || !body) return { ok: false, code: "invalid" };
    if (body.form.prop === NO_PROP) return { ok: false, code: "not_disguised" };
    if (tick < p.abilityReadyTick) return { ok: false, code: "cooldown" };
    const mine = [...this.decoys.values()].filter((d) => d.owner === ownerId).length;
    if (this.decoysLeft(ownerId) <= 0 || mine >= S.decoy.maxActivePerSurvivor || this.decoys.size >= S.decoy.maxActiveTotal) return { ok: false, code: "decoy_limit" };
    const form = formSpec(this.map.props, body.form.prop);
    const spot = this.findSpot(body, form);
    if (!spot) return { ok: false, code: "decoy_spot" };
    const id = `decoy:${this.nextId++}`;
    this.bodies.spawnForm(id, form, spot, body.state.heading);
    const propMax = propHealthMax(form.type!.size);
    const decoy: DecoyRecord = {
      id, owner: ownerId, type: form.type!.id, expiresTick: tick + S.decoy.lifetimeTicks, decoy: true,
      role: "survivor", status: "active", alive: true, connected: true, health: BALANCE.survivor.maxHealth, captures: 0,
      action: "", actionProgress: 0, protectedUntil: 0,
      // As worn as the disguise it copies: were decoys always full, a worn one would have to be a survivor.
      propHealth: p.propHealth || propMax, propMax,
    };
    this.decoys.set(id, decoy);
    this.used.set(ownerId, (this.used.get(ownerId) ?? 0) + 1);
    p.abilityReadyTick = tick + S.decoy.cooldownTicks;
    return { ok: true, decoy };
  }

  /** Expired decoys disappear; returns them (the room tells their owners). */
  update(tick: number): DecoyRecord[] {
    const gone: DecoyRecord[] = [];
    for (const d of this.decoys.values()) if (tick >= d.expiresTick) gone.push(d);
    for (const d of gone) this.remove(d.id);
    return gone;
  }

  /** The owner left: their decoys go with them. */
  removeOwner(owner: string): void {
    for (const d of [...this.decoys.values()]) if (d.owner === owner) this.remove(d.id);
    this.used.delete(owner);
  }

  remove(id: string): void {
    if (!this.decoys.delete(id)) return;
    this.bodies.despawn(id);
  }

  /**
   * A spot beside the survivor where the decoy fits: solid ground at about the
   * same level, nothing solid in the way, not overlapping anyone, in line of
   * sight, and outside the keep-out areas (objectives, the cage lock and cage,
   * the escape zone, door swings). Behind the survivor first.
   */
  private findSpot(owner: Body, form: FormSpec): V3 | null {
    const s = owner.state;
    const baseY = s.y + owner.form.centerToBase;
    const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
    const n = S.decoy.placeDirections;
    for (const d of S.decoy.placeDistances) {
      for (let k = 0; k < n; k++) {
        const step = k === 0 ? 0 : Math.ceil(k / 2) * (k % 2 === 1 ? 1 : -1);
        const yaw = s.heading + Math.PI + (step * Math.PI * 2) / n;
        const cx = s.x - Math.sin(yaw) * d, cz = s.z - Math.cos(yaw) * d;
        if (!this.allowedArea(cx, cz, baseY, form.shape.radius)) continue;
        const down = this.bodies.phys.world.castRayAndGetNormal(new RAPIER.Ray({ x: cx, y: baseY + 0.6, z: cz }, { x: 0, y: -1, z: 0 }), 1.4, true, flags);
        if (!down || down.normal.y < 0.7) continue;
        const groundY = baseY + 0.6 - down.timeOfImpact;
        const cy = groundY - form.centerToBase + PLAYER_SHAPE.skin;
        if (!formFitsAt(this.bodies.phys, form, cx, cy, cz)) continue;
        if (this.overlapsBody(cx, groundY, cz, form.shape.radius)) continue;
        const from = { x: s.x, y: baseY + 0.3, z: s.z }, to = { x: cx, y: groundY + 0.3, z: cz };
        if (!this.clear(from, to)) continue;
        return { x: Math.fround(cx), y: Math.fround(cy), z: Math.fround(cz) };
      }
    }
    return null;
  }

  private allowedArea(x: number, z: number, y: number, r: number): boolean {
    const D = S.decoy;
    const round = this.map.round;
    for (const o of round.objectives) if (Math.hypot(x - o.stand[0], z - o.stand[2]) < D.keepOutObjective + r && Math.abs(y - o.stand[1]) < 1.5) return false;
    for (const pr of round.prisons) {
      const lock = pr.lock.stand;
      if (Math.hypot(x - lock[0], z - lock[2]) < D.keepOutObjective + r) return false;
      if (insideRect(grow(pr.area, r + 0.3), x, z)) return false;
    }
    for (const e of round.escapes) if (insideRect(grow(e.zone, D.keepOutEscape + r), x, z)) return false;
    for (const door of this.map.interactives.doors) {
      // The whole quarter circle a door leaf sweeps, plus a margin.
      if (Math.hypot(x - door.hinge[0], z - door.hinge[2]) < door.width + D.keepOutDoor * 0.5 + r && Math.abs(y - door.hinge[1]) < 1.5) return false;
      const c = doorLeafBox(door, false).center;
      if (Math.hypot(x - c[0], z - c[2]) < D.keepOutDoor + r && Math.abs(y - door.hinge[1]) < 1.5) return false;
    }
    for (const sw of this.map.interactives.switches) if (Math.hypot(x - sw.stand[0], z - sw.stand[2]) < 1.0 + r) return false;
    for (const dv of this.map.interactives.devices) if (Math.hypot(x - dv.stand[0], z - dv.stand[2]) < 1.0 + r) return false;
    return true;
  }

  /** Overlaps any player or decoy body (the owner included). */
  private overlapsBody(x: number, groundY: number, z: number, r: number): boolean {
    for (const [, b] of this.bodies.entries()) {
      const base = b.state.y + b.form.centerToBase;
      if (Math.abs(base - groundY) > 1.6) continue;
      if (Math.hypot(b.state.x - x, b.state.z - z) < b.form.shape.radius + r + 0.05) return true;
    }
    return false;
  }

  private clear(from: V3, to: V3, ignore?: RAPIER.Collider): boolean {
    const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (dist < 0.06) return true;
    const ray = new RAPIER.Ray(from, { x: (to.x - from.x) / dist, y: (to.y - from.y) / dist, z: (to.z - from.z) / dist });
    return this.bodies.phys.world.castRay(ray, dist - 0.05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore) === null;
  }
}

function grow(r: Rect, m: number): Rect {
  return { minX: r.minX - m, maxX: r.maxX + m, minZ: r.minZ - m, maxZ: r.maxZ + m };
}
