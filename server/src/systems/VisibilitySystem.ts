import RAPIER from "@dimforge/rapier3d-compat";
import type { StateView } from "@colyseus/schema";
import { BALANCE, COWS, DOG, HORSES, NO_PROP, type MatchPhase, eyePoint } from "@niddynight/shared";
import type { Body, PlayerBodies } from "../physics/PlayerBodies.js";
import type { PlayerRecord } from "../rooms/PlayerRecord.js";

/** Within this distance everything is "potentially visible" (sound range; no pop-in up close). */
export const ALWAYS_VISIBLE_RADIUS = 10;
/** Line-of-sight checks also start this far around the eye, so things arrive just before they can be seen. */
const ANTICIPATION = 1.2;
/** Once visible, kept for this long after line of sight is lost (no flicker at edges). */
const KEEP_TICKS = 60;
/** How often line of sight is re-evaluated (ticks). Membership changes are applied every tick. */
const PVS_EVERY = 10;

/** A driven tractor is loud: its driver's body is sent this far regardless of walls (as far as a swing is heard). The pickup: BALANCE.truck.earshot. */
export const ENGINE_EARSHOT = 40;

/** Keys of the `horses` map. */
export const HORSE_KEYS = HORSES.home.map((_, i) => `horse${i}`);
/** Keys of the `cows` map. */
export const COW_KEYS = COWS.map((_, i) => `cow${i}`);

/** What a client is allowed to receive (keys of the gated maps). */
export interface VisibleSet {
  bodies: Set<string>;
  teams: Set<string>;
  entities: Set<string>;
  dogs: Set<string>;
  horses: Set<string>;
  cows: Set<string>;
}

/** An entity (copy or decoy) and the body it is drawn from. */
export interface EntitySource {
  key: string;
  /** Player id (copy) or decoy id: the body in PlayerBodies. */
  bodyId: string;
  decoy: boolean;
}

export interface GatedRefs {
  bodies: { get(id: string): object | undefined };
  teams: { get(id: string): object | undefined };
  entities: { get(key: string): object | undefined };
  dogs: AnimalRefs;
  horses: AnimalRefs;
  cows: { get(key: string): object | undefined };
}
interface AnimalRefs { get(key: string): { x: number; y: number; z: number } | undefined }

/**
 * Per-client state filtering (anti-cheat). Decides, for every client, which
 * entries of the gated `bodies`, `teams` and `entities` maps it may receive,
 * and applies the difference to its Colyseus StateView. Rules (see
 * docs/milestone-7-network-security.md):
 *  - outside a round (lobby, countdown, results) everyone sees everything;
 *  - the hunter: their own body and team; survivors' bodies only while in
 *    human form and potentially visible; copies and decoys (identical
 *    anonymous entities) only while potentially visible; a vehicle driver's body
 *    also while within earshot of the engine; no team details;
 *  - survivors: themselves and every teammate in full; decoys; the hunter's
 *    body only while potentially visible (from themselves, or, once out of
 *    play, from any living teammate); never the copy entities (they draw
 *    teammates from their bodies);
 *  - spectators (joined mid-round): what the hunter sees, plus the hunter.
 * "Potentially visible": within 10 m, or a line of sight from the eye (or a
 * point 1.2 m around it) to the target, kept for 1 s after it is lost.
 */
export class VisibilitySystem {
  private readonly current = new Map<string, VisibleSet>();
  private readonly lastSeen = new Map<string, number>();
  /** Line-of-sight results per observer|target pair, each re-evaluated every PVS_EVERY ticks (staggered). */
  private readonly pvsCache = new Map<string, { tick: number; value: boolean }>();

  constructor(private readonly bodies: PlayerBodies) {}

  /** A client (re)connected with a fresh, empty view: everything must be re-added. */
  reset(id: string): void {
    this.current.delete(id);
  }

  forget(id: string): void {
    this.current.delete(id);
    for (const k of [...this.pvsCache.keys()]) if (k.startsWith(`${id}|`) || k.endsWith(`|${id}`)) this.pvsCache.delete(k);
    for (const k of [...this.lastSeen.keys()]) if (k.startsWith(`${id}|`) || k.endsWith(`|${id}`)) this.lastSeen.delete(k);
  }

  /** What `observer` currently receives (tests, message targeting). */
  visible(observer: string): VisibleSet | undefined {
    return this.current.get(observer);
  }

  /** Whether `observer` currently receives `target`'s body. */
  seesBody(observer: string, target: string): boolean {
    return this.current.get(observer)?.bodies.has(target) ?? false;
  }

  update(
    tick: number,
    phase: MatchPhase,
    players: ReadonlyMap<string, PlayerRecord>,
    entities: readonly EntitySource[],
    views: ReadonlyMap<string, StateView>,
    refs: GatedRefs,
  ): void {
    const inRound = phase === "preparation" || phase === "active";
    let hunterId: string | null = null;
    for (const [id, p] of players) if (p.role === "hunter") hunterId = id;
    const living = [...players].filter(([, p]) => p.role === "survivor" && p.alive && p.status !== "escaped" && p.status !== "eliminated").map(([id]) => id);

    for (const [obs, view] of views) {
      const me = players.get(obs);
      if (!me) continue;
      const want: VisibleSet = { bodies: new Set([obs]), teams: new Set([obs]), entities: new Set(), dogs: new Set([DOG.key]), horses: new Set(HORSE_KEYS), cows: new Set(inRound ? [] : COW_KEYS) };
      if (!inRound) {
        for (const id of players.keys()) { want.bodies.add(id); want.teams.add(id); }
        for (const e of entities) want.entities.add(e.key);
      } else if (me.role === "survivor") {
        for (const [id, p] of players) {
          if (p.role !== "survivor") continue;
          want.bodies.add(id);
          want.teams.add(id);
        }
        for (const e of entities) if (e.decoy) want.entities.add(e.key);
        if (hunterId) {
          const inPlay = me.alive && me.status !== "escaped" && me.status !== "eliminated";
          const from = inPlay ? [obs] : living;
          if (from.some((o) => this.pvs(tick, o, hunterId!))) want.bodies.add(hunterId);
        }
      } else {
        // The hunter, or a spectator watching the hunter.
        const eyes = me.role === "hunter" ? obs : hunterId;
        if (hunterId) want.bodies.add(hunterId);
        for (const [set, from, earshot] of [[want.dogs, refs.dogs, BALANCE.dog.earshot], [want.horses, refs.horses, BALANCE.horse.earshot]] as const) {
          for (const key of set) {
            const animal = from.get(key);
            if (!eyes || !animal || !this.perceives(tick, eyes, key, animal, earshot)) set.delete(key);
          }
        }
        if (eyes) {
          for (const [id, p] of players) {
            if (p.role !== "survivor" || !p.alive || p.prop !== NO_PROP) continue;
            if (this.pvs(tick, eyes, id) || (p.driving && this.within(eyes, id, p.truck ? BALANCE.truck.earshot : ENGINE_EARSHOT)) || (p.milking && this.within(eyes, id, BALANCE.milk.earshot))) want.bodies.add(id);
          }
          for (const e of entities) if (this.pvs(tick, eyes, e.bodyId)) want.entities.add(e.key);
        }
      }
      if (inRound) {
        // The cows, for whoever can hear one: survivors too, since a restless cow gives the hunter's place away.
        const ears = me.role === "survivor" && me.alive ? [obs] : me.role === "survivor" ? living : me.role === "hunter" ? [obs] : hunterId ? [hunterId] : [];
        COWS.forEach((c, i) => {
          if (ears.some((id) => this.hears(id, c, BALANCE.cow.earshot))) want.cows.add(COW_KEYS[i]!);
        });
      }
      this.apply(obs, view, want, refs);
    }
  }

  private within(a: string, b: string, metres: number): boolean {
    const p = this.bodies.get(a)?.state, q = this.bodies.get(b)?.state;
    return !!p && !!q && Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z) <= metres;
  }

  private hears(id: string, at: { x: number; z: number }, metres: number): boolean {
    const p = this.bodies.get(id)?.state;
    return !!p && Math.hypot(p.x - at.x, p.z - at.z) <= metres;
  }

  /** An animal is heard (within its `earshot`) or in plain sight now or within the last second. */
  private perceives(tick: number, observer: string, animal: string, at: { x: number; y: number; z: number }, earshot: number): boolean {
    const o = this.bodies.get(observer);
    if (!o) return false;
    if (Math.hypot(at.x - o.state.x, at.y - o.state.y, at.z - o.state.z) <= earshot) return true;
    const key = `${observer}|${animal}`;
    if (tick % PVS_EVERY === 0) {
      const eye = eyePoint(o.form, o.state);
      const dx = at.x - eye.x, dy = at.y + 0.6 - eye.y, dz = at.z - eye.z, d = Math.hypot(dx, dy, dz);
      if (!this.bodies.phys.world.castRay(new RAPIER.Ray(eye, { x: dx / d, y: dy / d, z: dz / d }), d - 0.05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS)) this.lastSeen.set(key, tick);
    }
    return tick - (this.lastSeen.get(key) ?? -Infinity) <= KEEP_TICKS;
  }

  private apply(obs: string, view: StateView, want: VisibleSet, refs: GatedRefs): void {
    let cur = this.current.get(obs);
    if (!cur) {
      cur = { bodies: new Set(), teams: new Set(), entities: new Set(), dogs: new Set(), horses: new Set(), cows: new Set() };
      this.current.set(obs, cur);
    }
    const sync = (have: Set<string>, need: Set<string>, get: (k: string) => object | undefined) => {
      for (const k of have) {
        if (need.has(k) && get(k)) continue;
        const ref = get(k);
        if (ref) view.remove(ref as never);
        have.delete(k);
      }
      for (const k of need) {
        if (have.has(k)) continue;
        const ref = get(k);
        if (!ref) continue;
        view.add(ref as never);
        have.add(k);
      }
    };
    sync(cur.bodies, want.bodies, (k) => refs.bodies.get(k));
    sync(cur.teams, want.teams, (k) => refs.teams.get(k));
    sync(cur.entities, want.entities, (k) => refs.entities.get(k));
    sync(cur.dogs, want.dogs, (k) => refs.dogs.get(k));
    sync(cur.cows, want.cows, (k) => refs.cows.get(k));
    sync(cur.horses, want.horses, (k) => refs.horses.get(k));
  }

  /** Potentially visible: near, or seen (now or within the last second) from around the observer's eye. */
  private pvs(tick: number, observer: string, target: string): boolean {
    if (observer === target) return true;
    const key = `${observer}|${target}`;
    const cached = this.pvsCache.get(key);
    let now: boolean;
    if (cached && tick - cached.tick < PVS_EVERY) {
      now = cached.value;
    } else {
      const a = this.bodies.get(observer), b = this.bodies.get(target);
      now = !!a && !!b && this.sees(observer, a, b, tick);
      // Stagger pairs across ticks (first evaluation backdated by a per-pair offset) so the ray work is spread out.
      const stagger = cached ? 0 : hashString(key) % PVS_EVERY;
      this.pvsCache.set(key, { tick: tick - stagger, value: now });
      if (now) this.lastSeen.set(key, tick);
    }
    return now || tick - (this.lastSeen.get(key) ?? -Infinity) <= KEEP_TICKS;
  }

  /** Per observer and tick: eye plus the anticipation points the eye can actually reach (never through a wall). */
  private readonly eyeCache = new Map<string, { tick: number; eyes: Array<{ x: number; y: number; z: number }> }>();

  private eyesOf(id: string, obs: Body, tick: number): Array<{ x: number; y: number; z: number }> {
    const c = this.eyeCache.get(id);
    if (c && c.tick === tick) return c.eyes;
    const o = obs.state;
    const eye = eyePoint(obs.form, o);
    const eyes = [eye];
    const world = this.bodies.phys.world;
    for (const [ax, az] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const blocked = world.castRay(new RAPIER.Ray(eye, { x: ax, y: 0, z: az }), ANTICIPATION + 0.3, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
      if (!blocked) eyes.push({ x: eye.x + ax * ANTICIPATION, y: eye.y, z: eye.z + az * ANTICIPATION });
    }
    this.eyeCache.set(id, { tick, eyes });
    return eyes;
  }

  /**
   * Line of sight from the observer's eye to any of five points on the target
   * (middle, top, bottom, left and right edges); failing that, from the
   * anticipation points to its middle, top and bottom. Up to 17 rays, usually 1.
   */
  private sees(obsId: string, obs: Body, tgt: Body, tick: number): boolean {
    const o = obs.state, t = tgt.state;
    const dx = t.x - o.x, dz = t.z - o.z;
    if (Math.hypot(dx, t.y - o.y, dz) <= ALWAYS_VISIBLE_RADIUS) return true;
    const base = t.y + tgt.form.centerToBase;
    const h = tgt.form.type ? tgt.form.type.collision.height : 1.8;
    const sh = tgt.form.shape;
    const r = tgt.form.params.vehicle && sh.kind === "box" ? sh.hx : sh.radius; // a vehicle: never wider than it is from any side
    const len = Math.hypot(dx, dz) || 1;
    const px = -dz / len, pz = dx / len;
    const core = [
      { x: t.x, y: base + h * 0.5, z: t.z },
      { x: t.x, y: base + h * 0.95, z: t.z },
      { x: t.x, y: base + 0.15, z: t.z },
    ];
    const edges = [
      { x: t.x + px * r, y: base + h * 0.5, z: t.z + pz * r },
      { x: t.x - px * r, y: base + h * 0.5, z: t.z - pz * r },
    ];
    const ignore = tgt.form.prop !== NO_PROP ? this.bodies.props.collider(tgt.form.prop) : undefined;
    const world = this.bodies.phys.world;
    const clear = (e: { x: number; y: number; z: number }, p: { x: number; y: number; z: number }) => {
      const ddx = p.x - e.x, ddy = p.y - e.y, ddz = p.z - e.z;
      const d = Math.hypot(ddx, ddy, ddz);
      if (d < 0.05) return true;
      return !world.castRay(new RAPIER.Ray(e, { x: ddx / d, y: ddy / d, z: ddz / d }), d - 0.05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore);
    };
    const eyes = this.eyesOf(obsId, obs, tick);
    for (const p of [...core, ...edges]) if (clear(eyes[0]!, p)) return true;
    for (let i = 1; i < eyes.length; i++) for (const p of core) if (clear(eyes[i]!, p)) return true;
    return false;
  }
}

function hashString(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}
