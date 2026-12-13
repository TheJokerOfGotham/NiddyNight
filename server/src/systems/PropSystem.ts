import {
  HUMAN_FORM,
  NO_PROP,
  PROP_RULES,
  createMoveState,
  crosshairHit,
  findFreeSpot,
  formFitsAt,
  formSpec,
  propType,
  type MoveInput,
  type MoveState,
  type NoticeCode,
  type PropPose,
} from "@niddynight/shared";
import type { PlayerBodies } from "../physics/PlayerBodies.js";

export type ActionResult = { ok: true; changed: boolean } | { ok: false; code: NoticeCode };

/** Authoritative record of one original prop. */
export interface PropRecord {
  /** Resting pose. Originals never move during a match (Milestone 8: each match lays them out anew). */
  pose: PropPose;
  /** Session id of the player who is currently a copy of this prop, or null. */
  owner: string | null;
}

const ok = (changed: boolean): ActionResult => ({ ok: true, changed });
const fail = (code: NoticeCode): ActionResult => ({ ok: false, code });
const f = Math.fround;

/**
 * Transformation into prop COPIES. The original prop never moves and stays a
 * solid, visible decoy. A player who transforms becomes a copy of it (same
 * type, so the same geometry, collision and movement) that begins exactly at
 * the original's position and orientation; the copy exists only as that
 * player's form, so it disappears by construction when the player switches
 * props or returns to normal form.
 *
 * The ONLY place that changes who is a copy of what, so the invariants live
 * here: one copier per original, at most one copy per player, and a player's
 * form always matches the record.
 *
 *   HUMAN --click prop P (validated)--> COPY OF P --R / click another / leave--> HUMAN or COPY OF Q
 *
 * The room processes players one at a time within a tick, so of two
 * simultaneous requests for the same prop the first one wins and the second
 * sees an owner.
 */
export class PropSystem {
  readonly records: PropRecord[];
  /** Prop ids whose record changed since the room last mirrored them into the schema. */
  readonly dirty = new Set<number>();
  private readonly owned = new Map<string, number>();

  constructor(private readonly bodies: PlayerBodies) {
    this.records = bodies.map.props.map((p) => ({
      pose: { x: f(p.pos[0]), y: f(p.pos[1]), z: f(p.pos[2]), yaw: f(p.yaw) },
      owner: null,
    }));
    // Align the colliders with the float32 poses every client receives.
    this.records.forEach((r, id) => bodies.props.setRest(id, r.pose));
    bodies.props.refresh();
  }

  /**
   * Milestone 8: a new layout for a new match. Only while nobody is a copy
   * (the room releases every copy first: players respawn as humans).
   */
  applyLayout(poses: readonly PropPose[]): void {
    poses.forEach((p, id) => {
      const rec = this.records[id];
      if (!rec || rec.owner !== null) return;
      if (rec.pose.x === p.x && rec.pose.y === p.y && rec.pose.z === p.z && rec.pose.yaw === p.yaw) return;
      rec.pose = { x: p.x, y: p.y, z: p.z, yaw: p.yaw };
      this.bodies.props.setRest(id, rec.pose);
      this.dirty.add(id);
    });
    this.bodies.props.refresh();
  }

  propOf(playerId: string): number {
    return this.owned.get(playerId) ?? NO_PROP;
  }

  /**
   * Transform request carried by an input frame. Validated against the state
   * the client saw when it clicked: the server applies it before simulating
   * that frame, so the position is the client's position after the previous
   * frame, and yaw/pitch are the frame's own view direction. The crosshair
   * ray starts where the client's camera was (eye, or third-person camera).
   */
  transform(playerId: string, target: number, input: MoveInput, tick: number): ActionResult {
    const body = this.bodies.get(playerId);
    if (!body) return fail("invalid");
    const inst = this.bodies.map.props[target];
    if (!Number.isInteger(target) || !inst || !propType(inst.type).transformable) return fail("invalid");
    const rec = this.records[target]!;
    if (rec.owner === playerId) return ok(false); // repeated click on the prop we already copy
    if (rec.owner !== null) return fail("taken");
    if (tick - body.lastFormChange < PROP_RULES.cooldownTicks) return fail("cooldown");

    // Line of sight + range, exactly as the client's crosshair judged it.
    const hit = crosshairHit(this.bodies.phys, this.bodies.props, body.form, body.state, input.yaw, input.pitch);
    if (!hit || hit.prop !== target) return fail("not_visible");
    if (hit.distance > PROP_RULES.transformRange) return fail("out_of_range");

    // The copy begins exactly where the original stands, with the same orientation:
    // the player's body moves there (the camera glides after it). The copy may
    // overlap its original; it ignores that one collider, and the two render
    // identically until the copy moves away. Its collider (taller than the prop,
    // for the camera pivot) must otherwise fit.
    const form = formSpec(this.bodies.map.props, target);
    const cy = f(rec.pose.y - form.centerToBase);
    if (!formFitsAt(this.bodies.phys, form, rec.pose.x, cy, rec.pose.z, this.bodies.props.collider(target))) return fail("no_room");

    // Switching from another copy: that copy simply ends.
    this.releaseOwnership(playerId);
    rec.owner = playerId;
    this.owned.set(playerId, target);
    this.dirty.add(target);
    const state: MoveState = { ...createMoveState(rec.pose.x, cy, rec.pose.z), grounded: true, heading: rec.pose.yaw };
    this.bodies.setForm(playerId, form, state, tick);
    return ok(true);
  }

  /** Return to normal form: the copy disappears and the player stands where it was (or nearby). */
  revert(playerId: string, input: MoveInput, tick: number): ActionResult {
    const body = this.bodies.get(playerId);
    if (!body || this.propOf(playerId) === NO_PROP) return ok(false);
    if (tick - body.lastFormChange < PROP_RULES.cooldownTicks) return fail("cooldown");
    const s = body.state;
    const spot = findFreeSpot(this.bodies.phys, HUMAN_FORM, { x: s.x, y: s.y + body.form.centerToBase, z: s.z }, input.yaw);
    if (!spot) return fail("no_exit");
    this.releaseOwnership(playerId);
    // Keep falling if this happens mid-air (never launch the player upward).
    const state: MoveState = { ...createMoveState(spot.x, spot.y, spot.z), vy: Math.fround(Math.min(0, s.vy)), heading: input.yaw };
    this.bodies.setForm(playerId, HUMAN_FORM, state, tick);
    return ok(true);
  }

  /**
   * The player is leaving for good (or fell out of the world): their copy ends
   * with them. The original was never touched, so there is nothing to restore.
   */
  forceRelease(playerId: string, tick: number): void {
    const body = this.bodies.get(playerId);
    if (this.propOf(playerId) === NO_PROP || !body) return;
    this.releaseOwnership(playerId);
    const s = body.state;
    this.bodies.setForm(playerId, HUMAN_FORM, { ...s, y: Math.fround(s.y + body.form.centerToBase - HUMAN_FORM.centerToBase), tiltX: 0, tiltZ: 0, tiltVX: 0, tiltVZ: 0 }, tick);
  }

  /** Debug/test check of the invariants. Returns a description of the first violation. */
  checkInvariants(): string | null {
    const seen = new Set<string>();
    for (const [id, rec] of this.records.entries()) {
      const c = this.bodies.props.collider(id)?.translation();
      if (!c || Math.abs(c.x - rec.pose.x) > 1e-6 || Math.abs(c.z - rec.pose.z) > 1e-6) return `original prop ${id} has no collider at its pose`;
      if (rec.owner === null) continue;
      if (seen.has(rec.owner)) return `player ${rec.owner} copies more than one prop`;
      seen.add(rec.owner);
      if (this.owned.get(rec.owner) !== id) return `prop ${id} owner map mismatch`;
      if (this.bodies.get(rec.owner)?.form.prop !== id) return `copier of prop ${id} is not in its form`;
    }
    for (const [pid, prop] of this.owned) if (this.records[prop]?.owner !== pid) return `player ${pid} -> prop ${prop} not mirrored`;
    for (const [pid, body] of this.bodies.entries()) {
      if (body.form.prop !== NO_PROP && this.owned.get(pid) !== body.form.prop) return `player ${pid} is a copy without a record`;
    }
    return null;
  }

  private releaseOwnership(playerId: string): void {
    const id = this.owned.get(playerId);
    if (id === undefined) return;
    this.records[id]!.owner = null;
    this.owned.delete(playerId);
    this.dirty.add(id);
  }
}
