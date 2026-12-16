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
  bodyBounds,
} from "@niddynight/shared";
import type { Body, PlayerBodies } from "../physics/PlayerBodies.js";

type V3 = { x: number; y: number; z: number };

/** What the room knows about a player that combat needs. */
export interface Combatant {
  role: string;
  alive: boolean;
  health: number;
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

const COS_CONE = Math.cos((BALANCE.melee.coneHalfAngleDeg * Math.PI) / 180);

/**
 * Hunter melee, judged entirely by the server from the hunter's authoritative
 * position and the view direction of the input frame that carried the swing.
 * Nothing the client reports about hits or damage is used.
 *
 * A swing (once validated: hunter, active match, alive, cooldown over) checks
 * every active, unprotected survivor who is a prop copy: some point of the copy must be within
 * melee range of the hunter's eye, inside the swing cone, and visible from the
 * eye (no wall, furniture or ordinary prop in between). The nearest such
 * survivor is hit: damage, knockback away from the hunter, and a tip impulse.
 *
 * The impact point is reported the same way whether the swing struck a wall,
 * an ordinary prop or a disguised player, so the effect itself reveals nothing.
 */
export class CombatSystem {
  private readonly lastSwing = new Map<string, number>();

  constructor(private readonly bodies: PlayerBodies) {}

  swing(hunterId: string, input: MoveInput, tick: number, players: ReadonlyMap<string, Combatant>, matchActive: boolean): SwingResult {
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

    let best: { id: string; body: Body; dist: number; point: V3 } | null = null;
    for (const [id, p] of players) {
      if (id === hunterId || p.role !== "survivor" || !p.alive || p.status !== "active" || tick < p.protectedUntil) continue;
      const b = this.bodies.get(id);
      if (!b) continue;
      if (b.form.prop === NO_PROP && !BALANCE.melee.canHitHumanSurvivors) continue;
      const hit = this.reach(eye, dir, b);
      if (hit && (!best || hit.dist < best.dist)) best = { id, body: b, ...hit };
    }

    if (!best) return { ok: true, impact: this.worldImpact(eye, dir), victim: null, damage: 0, downed: false };

    const victim = players.get(best.id)!;
    const damage = Math.min(victim.health, victim.driving ? BALANCE.tractor.knockOffDamage : BALANCE.melee.damage);
    victim.health -= damage;
    const downed = victim.health <= 0;
    // A downing blow doesn't push: the downed prop stays where it fell. A driver is pushed once off the tractor (by the room).
    if (!downed && !victim.driving) applyKnockback(body, best.body, BALANCE.melee.knockbackHorizontal, BALANCE.melee.knockbackVertical, BALANCE.melee.knockbackTilt);
    return { ok: true, impact: best.point, victim: best.id, damage, downed };
  }

  /** Forgets cooldowns (new match). */
  reset(): void {
    this.lastSwing.clear();
  }

  /** Nearest point of a survivor's body the swing can reach, if any. */
  private reach(eye: V3, dir: V3, target: Body): { dist: number; point: V3 } | null {
    const s = target.state;
    const base = s.y + target.form.centerToBase;
    // Pose-aware: a copy lying on its side is longer across and lower.
    const { radius, height } = bodyBounds(target.form, s);
    const original = target.form.prop >= 0 ? this.bodies.props.collider(target.form.prop) : undefined;
    // 1) Straight along the view: the crosshair is on the copy.
    const along = rayUprightCylinder(eye, dir, s.x, base, s.z, radius, height);
    const candidates: V3[] = [];
    if (along !== null) candidates.push({ x: eye.x + dir.x * along, y: eye.y + dir.y * along, z: eye.z + dir.z * along });
    // 2) Points on the copy's near side at several heights (a swing has some width).
    for (const f of [0.15, 0.5, 0.85]) {
      const py = base + height * f;
      const hx = eye.x - s.x, hz = eye.z - s.z;
      const hl = Math.hypot(hx, hz) || 1;
      candidates.push({ x: s.x + (hx / hl) * radius, y: py, z: s.z + (hz / hl) * radius });
    }
    let best: { dist: number; point: V3 } | null = null;
    for (const p of candidates) {
      const dx = p.x - eye.x, dy = p.y - eye.y, dz = p.z - eye.z;
      const dist = Math.hypot(dx, dy, dz);
      if (dist > BALANCE.melee.range) continue;
      if (dist > 0.05 && (dx * dir.x + dy * dir.y + dz * dir.z) / dist < COS_CONE) continue;
      if (!this.clear(eye, p, dist, original)) continue;
      if (!best || dist < best.dist) best = { dist, point: p };
    }
    return best;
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
    const hit = this.bodies.phys.world.castRay(new RAPIER.Ray(eye, dir), BALANCE.melee.range, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    if (!hit) return null;
    const t = hit.timeOfImpact;
    return { x: eye.x + dir.x * t, y: eye.y + dir.y * t, z: eye.z + dir.z * t };
  }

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
