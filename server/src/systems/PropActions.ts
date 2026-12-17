import RAPIER from "@dimforge/rapier3d-compat";
import { BALANCE, POSE, PROP_FLAG, eyePoint, propType, type PropType } from "@niddynight/shared";
import type { PlayerBodies } from "../physics/PlayerBodies.js";
import type { PropRecord } from "./PropSystem.js";

type V3 = { x: number; y: number; z: number };

/** Where birds burst out, and the copy or decoy they came from (null: an original). */
type Burst = V3 & { body: string | null };

/** `body`: the copy or decoy acted on, null for an original (decides who may be told). */
export type PropPressOutcome =
  | { kind: "cupboard"; open: boolean; at: V3; body: string | null }
  | { kind: "birds"; at: V3; body: string | null };

const P = BALANCE.propActions;

/**
 * Press-E and knock-on interactions with props themselves (prop variety):
 *  - cupboard doors open and close (anyone; originals, disguised players'
 *    copies and decoys alike, so trying a door tells nothing about which is which);
 *  - a birdhouse sends its birds flying (press E, strike it, or knock it over):
 *    a brief public distraction.
 * Judged by the server from authoritative positions, like the farm's other
 * interactions. Door state is a flag per original prop and per moving body
 * (the room mirrors it into the synced state); birds are a one-off event.
 */
export class PropActions {
  /** Door flags of the original props (PROP_FLAG bits), by prop id. */
  readonly propFlags: Uint8Array;
  /** Door flags of copies and decoys, by body id (absent = 0). */
  readonly bodyFlags = new Map<string, number>();
  /** Original prop ids whose flags changed since the room last mirrored them. */
  readonly dirtyProps = new Set<number>();
  private readonly ready = new Map<string, number>();
  private readonly lastPose = new Map<string, number>();

  constructor(
    private readonly bodies: PlayerBodies,
    private readonly records: readonly PropRecord[],
  ) {
    this.propFlags = new Uint8Array(records.length);
  }

  /** New round / lobby: every door shut, birds settled. */
  reset(): void {
    this.propFlags.forEach((f, i) => { if (f !== 0) this.dirtyProps.add(i); });
    this.propFlags.fill(0);
    this.bodyFlags.clear();
    this.ready.clear();
  }

  /** A body changed form or left: its copy's doors are gone with it. */
  forget(bodyId: string): void {
    this.bodyFlags.delete(bodyId);
    this.lastPose.delete(bodyId);
    this.formProp.delete(bodyId);
  }

  flagsOf(bodyId: string): number {
    return this.bodyFlags.get(bodyId) ?? 0;
  }

  /** Flags of a body as it is now: a new form (another prop, or human) starts with its doors shut. */
  flagsFor(bodyId: string, prop: number): number {
    if (this.formProp.get(bodyId) !== prop) {
      this.formProp.set(bodyId, prop);
      this.bodyFlags.delete(bodyId);
    }
    return this.bodyFlags.get(bodyId) ?? 0;
  }
  private readonly formProp = new Map<string, number>();

  /**
   * Player `id` pressed E with no door / switch / device in reach: the nearest
   * cupboard or birdhouse within reach (not their own copy), if any.
   */
  press(id: string, tick: number): PropPressOutcome | null {
    const body = this.bodies.get(id);
    if (!body) return null;
    const eye = eyePoint(body.form, body.state);
    const feet = body.state.y + body.form.centerToBase;
    let best: { key: string; type: PropType; at: V3; d: number; prop: number; body: string | null } | null = null;
    const consider = (key: string, type: PropType, x: number, base: number, z: number, prop: number, other: string | null) => {
      const b = type.behaviour;
      if (!b.doors && !b.birds) return;
      const { radius, height } = type.collision;
      const d = Math.hypot(x - body.state.x, z - body.state.z) - radius;
      if (d > P.reach || Math.abs(feet - base) > 0.9 || (best && d >= best.d)) return;
      const at = { x, y: base + Math.min(height * 0.6, 1.5), z };
      // The ray may start inside the presser's own collider and ends at the target: ignore both.
      const target = prop >= 0 ? this.bodies.props.collider(prop) : this.bodies.get(other!)?.collider;
      if (!this.clear(eye, at, body.collider, target)) return;
      best = { key, type, at, d, prop, body: other };
    };
    this.records.forEach((r, i) => consider(`p${i}`, propType(this.bodies.map.props[i]!.type), r.pose.x, r.pose.y, r.pose.z, i, null));
    for (const [bid, b] of this.bodies.entries()) {
      if (bid === id || !b.form.type || b.state.pose !== POSE.upright) continue;
      consider(`b${bid}`, b.form.type, b.state.x, b.state.y + b.form.centerToBase, b.state.z, -1, bid);
    }
    if (!best) return null;
    const t = best as { key: string; type: PropType; at: V3; prop: number; body: string | null };
    if (tick < (this.ready.get(t.key) ?? 0)) return null;
    if (t.type.behaviour.doors) {
      this.ready.set(t.key, tick + P.doorCooldownTicks);
      const flags = (t.prop >= 0 ? this.propFlags[t.prop]! : this.flagsOf(t.body!)) ^ PROP_FLAG.doorsOpen;
      if (t.prop >= 0) {
        this.propFlags[t.prop] = flags;
        this.dirtyProps.add(t.prop);
      } else {
        this.bodyFlags.set(t.body!, flags);
      }
      return { kind: "cupboard", open: (flags & PROP_FLAG.doorsOpen) !== 0, at: t.at, body: t.body };
    }
    this.ready.set(t.key, tick + P.birdsCooldownTicks);
    return { kind: "birds", at: t.at, body: t.body };
  }

  /**
   * A hunter's swing landed: on a birdhouse copy (`victim` body), or at a point
   * on / right by an original birdhouse. Returns where birds burst out, if they do.
   */
  struck(tick: number, point: V3 | null, victim: string | null): Burst | null {
    if (victim) {
      const b = this.bodies.get(victim);
      if (b?.form.type?.behaviour.birds) return this.flush(`b${victim}`, tick, { x: b.state.x, y: b.state.y + b.form.centerToBase + 1.4, z: b.state.z, body: victim });
      return null;
    }
    if (!point) return null;
    for (let i = 0; i < this.records.length; i++) {
      const type = propType(this.bodies.map.props[i]!.type);
      if (!type.behaviour.birds) continue;
      const r = this.records[i]!.pose;
      if (Math.hypot(point.x - r.x, point.z - r.z) <= type.collision.radius + 0.35 && point.y >= r.y - 0.2 && point.y <= r.y + type.collision.height + 0.3) {
        return this.flush(`p${i}`, tick, { x: r.x, y: r.y + 1.4, z: r.z, body: null });
      }
    }
    return null;
  }

  /** Birdhouse copies / decoys that just started falling over (knocked or tipped): birds burst out. */
  update(tick: number): Burst[] {
    const out: Burst[] = [];
    for (const [id, b] of this.bodies.entries()) {
      const pose = b.state.pose;
      const before = this.lastPose.get(id);
      this.lastPose.set(id, pose);
      if (!b.form.type?.behaviour.birds) continue;
      if (before === POSE.upright && pose === POSE.falling) {
        const at = this.flush(`b${id}`, tick, { x: b.state.x, y: b.state.y + b.form.centerToBase + 1.2, z: b.state.z, body: id });
        if (at) out.push(at);
      }
    }
    return out;
  }

  private flush(key: string, tick: number, at: Burst): Burst | null {
    if (tick < (this.ready.get(key) ?? 0)) return null;
    this.ready.set(key, tick + P.birdsCooldownTicks);
    return at;
  }

  private clear(from: V3, to: V3, self: RAPIER.Collider, target?: RAPIER.Collider): boolean {
    const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (dist < 0.06) return true;
    const ray = new RAPIER.Ray(from, { x: (to.x - from.x) / dist, y: (to.y - from.y) / dist, z: (to.z - from.z) / dist });
    const pred = (c: RAPIER.Collider) => c !== self && c !== target;
    return this.bodies.phys.world.castRay(ray, dist - 0.05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, pred) === null;
  }
}
