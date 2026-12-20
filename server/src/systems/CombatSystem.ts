import RAPIER from "@dimforge/rapier3d-compat";
import {
  BALANCE,
  NO_PROP,
  POSE,
  applyTipImpulse,
  knockOver,
  rayUprightCylinder,
  viewDirection,
  type MoveInput,
  eyePoint,
  boundsFrom,
  copyMoveState,
  createMoveState,
  type MoveState,
} from "@niddynight/shared";
import { takeDamage } from "./HealthSystem.js";
import type { Body, PlayerBodies } from "../physics/PlayerBodies.js";

type V3 = { x: number; y: number; z: number };

/** What the room knows about a player that combat needs. */
export interface Combatant {
  role: string;
  alive: boolean;
  health: number;
  /** Extra health from milk (takeDamage). */
  milkHealth?: number;
  milkSaved?: number;
  seenLoss?: number;
  /** Only "active" survivors can be hit (not downed, captured, escaped...). */
  status: string;
  /** Rescued survivors can't be hurt until this tick. */
  protectedUntil: number;
  /** Driving the tractor: a hit knocks them off for BALANCE.tractor.knockOffDamage (the room ends the ride). */
  driving?: boolean;
}

export type SwingResult =
  | { ok: false; reason: "not_hunter" | "not_active" | "dead" | "cooldown" | "busy" }
  | {
      ok: true;
      /** Where the swing landed (wall, ordinary prop or disguised player alike), or null for a whiff. */
      impact: V3 | null;
      /** The survivor that was hit, if any. */
      victim: string | null;
      damage: number;
      /** The hit took the survivor to zero health (the room downs them). */
      downed: boolean;
    };

const M = BALANCE.melee;
const COS_CONE = Math.cos((M.coneHalfAngleDeg * Math.PI) / 180);
const COS_ASSIST = Math.cos((M.assistConeHalfAngleDeg * Math.PI) / 180);
/** Consecutive history samples further apart than this were a teleport (respawn, release): no sweep across them. */
const TELEPORT_GAP = 2;

/** One remembered server tick of a body: where it was, in which form. */
interface Sample { tick: number; prop: number; s: MoveState }
/** A point of a target the swing can reach: how far, how far off the aim (cosine), and where it lands. */
interface Reach { dist: number; cos: number; point: V3 }

/**
 * Hunter melee, judged entirely by the server from the hunter's authoritative
 * position and the view direction of the input frame that carried the swing.
 * Nothing the client reports about hits or damage is used.
 *
 * A swing (once validated: hunter, active match, alive, cooldown over) checks
 * every active, unprotected survivor: some point of their body (slightly padded,
 * `reachPadding` / `verticalTolerance`) must be within melee range of the
 * hunter's eye, inside the swing cone (wider up close: `assistConeHalfAngleDeg`
 * within `assistRange`), and visible from the eye (no wall, furniture, door or
 * ordinary prop in between, tested to the real body surface).
 *
 * Swept: the body is tested where it is now and where it was over the last
 * `sweepTicks` server ticks (and halfway between them), so a fast mover can't
 * slip between ticks, and the ~100 ms by which the hunter sees others late is
 * covered. On top of that the window is moved back by the hunter's ping (measured
 * by the server, at most `maxPingTicks`), so it is as long for everyone and covers
 * what this hunter had on screen. A hit from an earlier position also needs the survivor to be
 * visible now, so ducking behind cover still saves them. The survivor closest
 * to the aim is hit (one victim per swing): damage, knockback away from the
 * hunter, and a tip impulse.
 *
 * The impact point is reported the same way whether the swing struck a wall,
 * an ordinary prop or a disguised player, so the effect itself reveals nothing.
 */
export class CombatSystem {
  private readonly lastSwing = new Map<string, number>();
  /** Per body: the last `sweepTicks + maxPingTicks` server ticks, oldest first (entries are reused). */
  private readonly history = new Map<string, Sample[]>();
  private readonly mid = createMoveState();

  constructor(private readonly bodies: PlayerBodies) {}

  /** End of a server tick: remember where these bodies are, for the swept hit test. */
  record(tick: number, ids: Iterable<string>): void {
    const keep = M.sweepTicks + M.maxPingTicks;
    if (keep <= 0) return;
    for (const id of ids) {
      const b = this.bodies.get(id);
      if (!b) continue;
      let ring = this.history.get(id);
      if (!ring) this.history.set(id, (ring = []));
      const e = ring.length >= keep ? ring.shift()! : { tick: 0, prop: 0, s: createMoveState() };
      copyMoveState(b.state, e.s);
      e.tick = tick;
      e.prop = b.form.prop;
      ring.push(e);
    }
  }

  /** A body left (or was removed): drop its history. */
  forget(id: string): void {
    this.history.delete(id);
    this.lastSwing.delete(id);
  }

  /** `pingTicks`: the hunter's round trip as the server measured it. */
  swing(hunterId: string, input: MoveInput, tick: number, players: ReadonlyMap<string, Combatant>, matchActive: boolean, pingTicks = 0): SwingResult {
    const hunter = players.get(hunterId);
    const body = this.bodies.get(hunterId);
    if (!hunter || !body || hunter.role !== "hunter") return { ok: false, reason: "not_hunter" };
    if (!matchActive) return { ok: false, reason: "not_active" };
    if (!hunter.alive) return { ok: false, reason: "dead" };
    if (body.state.skillTicks > 0) return { ok: false, reason: "busy" };
    const last = this.lastSwing.get(hunterId);
    if (last !== undefined && tick - last < BALANCE.melee.cooldownTicks) return { ok: false, reason: "cooldown" };
    this.lastSwing.set(hunterId, tick);

    const eye = eyePoint(body.form, body.state);
    const dir = viewDirection(input.yaw, input.pitch);
    const back = Math.max(0, Math.min(M.maxPingTicks, Math.round(pingTicks)));

    let best: { id: string; body: Body; score: number; point: V3 } | null = null;
    for (const [id, p] of players) {
      if (id === hunterId || p.role !== "survivor" || !p.alive || p.status !== "active" || tick < p.protectedUntil) continue;
      const b = this.bodies.get(id);
      if (!b) continue;
      if (b.form.prop === NO_PROP && !M.canHitHumanSurvivors) continue;
      const hit = this.sweep(eye, dir, b, this.history.get(id), tick, back);
      if (!hit) continue;
      // Closest to where the hunter aimed first (0 on the crosshair, 1 at the cone's edge), then nearest.
      const score = Math.acos(Math.min(1, hit.cos)) / ((M.coneHalfAngleDeg * Math.PI) / 180) + 0.3 * (hit.dist / M.range);
      if (!best || score < best.score) best = { id, body: b, score, point: hit.point };
    }

    if (!best) return { ok: true, impact: this.worldImpact(eye, dir), victim: null, damage: 0, downed: false };

    const victim = players.get(best.id)!;
    const damage = takeDamage(victim, victim.driving ? BALANCE.tractor.knockOffDamage : M.damage);
    const downed = victim.health <= 0;
    // A downing blow doesn't push: the downed prop stays where it fell. A driver is pushed once off the tractor (by the room).
    if (!downed && !victim.driving) applyKnockback(body, best.body, M.knockbackHorizontal, M.knockbackVertical, M.knockbackTilt);
    return { ok: true, impact: best.point, victim: best.id, damage, downed };
  }

  /** Forgets cooldowns and position history (new match). */
  reset(): void {
    this.lastSwing.clear();
    this.history.clear();
  }

  /**
   * The best point of a survivor the swing reaches over the sweep window (each remembered
   * tick, and halfway between consecutive ones), if any. The window ends `back` ticks ago.
   */
  private sweep(eye: V3, dir: V3, target: Body, ring: Sample[] | undefined, tick: number, back: number): Reach | null {
    // Where they are now counts if the window includes it, or if it is all there is to go by.
    const followed = !!ring && this.reaches(ring, target, tick, back);
    const best = back === 0 || !followed ? this.reach(eye, dir, target, target.state) : null;
    if (best && best.cos >= COS_CONE) return best;
    if (!ring || M.sweepTicks <= 0) return best;
    let past: Reach | null = null;
    let newer: MoveState = target.state;
    for (let i = ring.length - 1; i >= 0; i--) {
      const e = ring[i]!;
      // Only this form, only the window, never across a teleport.
      if (e.prop !== target.form.prop || tick - e.tick > back + M.sweepTicks) break;
      if (Math.hypot(e.s.x - newer.x, e.s.y - newer.y, e.s.z - newer.z) > TELEPORT_GAP) break;
      // More recent than anything the hunter had on screen.
      if (tick - e.tick < back) { newer = e.s; continue; }
      // Halfway between the two ticks (a fast mover), then the remembered tick itself.
      copyMoveState(e.s, this.mid);
      this.mid.x = (e.s.x + newer.x) / 2; this.mid.y = (e.s.y + newer.y) / 2; this.mid.z = (e.s.z + newer.z) / 2;
      for (const st of [this.mid, e.s]) {
        const h = this.reach(eye, dir, target, st);
        if (h && (!past || h.cos > past.cos)) past = h;
      }
      newer = e.s;
    }
    if (!past || (best && best.cos >= past.cos)) return best;
    // Hit where they were a moment ago: they must still be in sight now (not behind cover since).
    return this.visibleNow(eye, target) ? past : best;
  }

  /** Whether a body can be followed back to the window at all: same form, no teleport since. */
  private reaches(ring: Sample[], target: Body, tick: number, back: number): boolean {
    let newer: MoveState = target.state;
    for (let i = ring.length - 1; i >= 0; i--) {
      const e = ring[i]!;
      if (e.prop !== target.form.prop || Math.hypot(e.s.x - newer.x, e.s.y - newer.y, e.s.z - newer.z) > TELEPORT_GAP) return false;
      if (tick - e.tick >= back) return true;
      newer = e.s;
    }
    return false;
  }

  /**
   * The point of a body (in pose `s`) the swing reaches best, if any: within range and
   * inside the cone (wider up close) of the padded body, with a clear line to the real one.
   */
  private reach(eye: V3, dir: V3, target: Body, s: MoveState): Reach | null {
    const base = s.y + target.form.centerToBase;
    // Pose-aware: a copy lying on its side is longer across and lower.
    const { radius, height } = boundsFrom(target.form, s, eye.x, eye.z);
    const pr = radius + M.reachPadding, pb = base - M.verticalTolerance, ph = height + 2 * M.verticalTolerance;
    const original = target.form.prop >= 0 ? this.bodies.props.collider(target.form.prop) : undefined;
    const candidates: V3[] = [];
    // 1) Straight along the view: the crosshair is on the (padded) body.
    const along = rayUprightCylinder(eye, dir, s.x, pb, s.z, pr, ph);
    if (along !== null) candidates.push({ x: eye.x + dir.x * along, y: eye.y + dir.y * along, z: eye.z + dir.z * along });
    // 2) Points on the near side at several heights (a swing has some width).
    const hx = eye.x - s.x, hz = eye.z - s.z;
    const hl = Math.hypot(hx, hz) || 1;
    for (const f of [0, 0.15, 0.5, 0.85, 1]) candidates.push({ x: s.x + (hx / hl) * pr, y: pb + ph * f, z: s.z + (hz / hl) * pr });
    let best: Reach | null = null;
    for (const p of candidates) {
      const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > M.range) continue;
      const cos = dist > 0.05 ? (dx * dir.x + dy * dir.y + dz * dir.z) / dist : 1;
      if (cos < (dist <= M.assistRange ? COS_ASSIST : COS_CONE)) continue;
      // Line of sight to the real body surface nearest this point, not to the padding.
      const q = surfacePoint(p, s.x, base, s.z, radius, height);
      const qd = Math.hypot(q.x - eye.x, q.y - eye.y, q.z - eye.z);
      if (!this.clear(eye, q, qd, original)) continue;
      if (!best || cos > best.cos || (cos === best.cos && dist < best.dist)) best = { dist, cos, point: q };
    }
    return best;
  }

  /** Some part of the body (where it is now) can be seen from the eye. */
  private visibleNow(eye: V3, target: Body): boolean {
    const s = target.state;
    const base = s.y + target.form.centerToBase;
    const { radius, height } = boundsFrom(target.form, s, eye.x, eye.z);
    const original = target.form.prop >= 0 ? this.bodies.props.collider(target.form.prop) : undefined;
    const hx = eye.x - s.x, hz = eye.z - s.z;
    const hl = Math.hypot(hx, hz) || 1;
    for (const f of [0.15, 0.5, 0.85]) {
      const q = { x: s.x + (hx / hl) * radius, y: base + height * f, z: s.z + (hz / hl) * radius };
      if (this.clear(eye, q, Math.hypot(q.x - eye.x, q.y - eye.y, q.z - eye.z), original)) return true;
    }
    return false;
  }

  /** Line of sight: nothing solid (walls, furniture, ordinary props) between the eye and a point. */
  private clear(from: V3, to: V3, dist: number, ignore?: RAPIER.Collider): boolean {
    if (dist < 1e-4) return true;
    const ray = new RAPIER.Ray(from, { x: (to.x - from.x) / dist, y: (to.y - from.y) / dist, z: (to.z - from.z) / dist });
    const hit = this.bodies.phys.world.castRay(ray, dist - 0.02, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore);
    return hit === null;
  }

  /** Where a swing that hit no player lands (a wall or an ordinary prop within reach), if anywhere. */
  private worldImpact(eye: V3, dir: V3): V3 | null {
    const hit = this.bodies.phys.world.castRay(new RAPIER.Ray(eye, dir), M.range, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    if (!hit) return null;
    const t = hit.timeOfImpact;
    return { x: eye.x + dir.x * t, y: eye.y + dir.y * t, z: eye.z + dir.z * t };
  }

}

/** The point of an upright cylinder's surface (or inside it) nearest `p`: where a padded hit really lands. */
function surfacePoint(p: V3, cx: number, base: number, cz: number, radius: number, height: number): V3 {
  const dx = p.x - cx, dz = p.z - cz;
  const d = Math.hypot(dx, dz);
  const k = d > radius ? radius / d : 1;
  return { x: cx + dx * k, y: Math.min(base + height, Math.max(base, p.y)), z: cz + dz * k };
}

/** Share of a hit's horizontal knockback kept by a prop that is bowled over or already lying. */
const TOPPLE_PUSH = 0.4;

/** Pushes a body away from the hunter (with a hop) and tips it. Shared by swings and the slam. */
export function applyKnockback(hunter: Body, victim: Body, horizontal: number, vertical: number, tilt: number): void {
  const s = victim.state;
  let dx = s.x - hunter.state.x, dz = s.z - hunter.state.z;
  const l = Math.hypot(dx, dz) || 1;
  dx /= l;
  dz /= l;
  const tip = victim.form.params.tip;
  // Top-heavy or round props (ladder, drums, barrels, bales) are bowled over, and a prop
  // already on its side is batted along: most of the blow goes into the fall or the roll,
  // so it ends up a few metres away instead of rolling off across the farm.
  const bowled = !!tip && !!victim.form.params.pose && (tip.hitTopple || s.pose !== POSE.upright);
  const push = bowled ? horizontal * TOPPLE_PUSH : horizontal;
  s.vx = Math.fround(s.vx + dx * push);
  s.vz = Math.fround(s.vz + dz * push);
  s.vy = Math.fround(Math.max(s.vy, vertical));
  s.grounded = false;
  if (!tip) return;
  if (tip.hitTopple && victim.form.params.pose) knockOver(s, dx, dz);
  else applyTipImpulse(s, tip, dx, dz, tilt);
}
