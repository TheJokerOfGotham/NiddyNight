import RAPIER from "@dimforge/rapier3d-compat";
import { CRAWL_MOVE, HUMAN_MOVE, HUNTER_CARRY_MOVE, HUNTER_CARRY_MOVE_QUICK, HUNTER_MOVE, HUNTER_MOVE_QUICK, PLAYER_CENTER_HEIGHT, PLAYER_SHAPE, TRACTOR_MOVE, TRUCK_MOVE, type MoveParams } from "../constants/movement.js";
import type { Role } from "../types/player.js";
import { NO_PROP, POSE, PROP_RULES, ROLLING } from "../constants/props.js";
import type { PhysicsWorld } from "../physics/world.js";
import { resetColliderPose } from "../physics/movement.js";
import { leanOf, lyingEyeOffset, poseReach } from "../physics/pose.js";
import { TRACTOR } from "../physics/tractor.js";
import { TRUCK } from "../physics/truck.js";
import { propType } from "./catalog.js";
import type { PropInstance, PropPose, PropType } from "./types.js";
import { quantize, yawToQuat } from "../map/geometry.js";

/**
 * Prop physics shared by the server (authoritative) and the client (prediction
 * and crosshair), so both make the same decisions from the same data.
 */

const IDENTITY = { x: 0, y: 0, z: 0, w: 1 };

/** Everything about a movement form (human or a prop) that physics and the camera need. */
export interface FormSpec {
  /** Identity of the form ("human", "hunter", "prop:<id>"): a change means the body changed. */
  key: string;
  prop: number;
  type: PropType | null;
  params: MoveParams;
  /**
   * Collider: capsule for humans, upright cylinder for round props, and for the rest a box
   * (`hx`, `hz`: half extents on the body's own axes, turned with its heading). `radius` is always
   * the circle enclosing the body (the box's corners too): spacing, cameras and rays use it.
   */
  shape:
    | { kind: "capsule"; radius: number; halfHeight: number }
    | { kind: "cylinder"; radius: number; halfHeight: number }
    | { kind: "box"; radius: number; halfHeight: number; hx: number; hz: number };
  /** Collider centre -> camera. */
  centerToEye: number;
  /** Collider centre -> point where the form touches the ground (character-controller skin included). */
  centerToBase: number;
  /** Third-person camera distance behind the eye point (0 = first person, humans). */
  cameraDistance: number;
}

export const HUMAN_FORM: FormSpec = {
  key: "human",
  prop: NO_PROP,
  type: null,
  params: HUMAN_MOVE,
  shape: { kind: "capsule", radius: PLAYER_SHAPE.radius, halfHeight: PLAYER_SHAPE.halfHeight },
  centerToEye: PLAYER_SHAPE.eyeOffset,
  centerToBase: -PLAYER_CENTER_HEIGHT,
  cameraDistance: 0,
};

/**
 * Form of a player who is a copy of prop `prop`. The collider is the prop's
 * cylinder made a little taller, so the camera's pivot (just above the prop's
 * top) always sits inside the player's own collision volume and never inside
 * a wall or table top. The camera itself orbits behind at `cameraDistance`.
 */
export function formSpec(props: readonly PropInstance[], prop: number): FormSpec {
  if (prop === NO_PROP) return HUMAN_FORM;
  const inst = props[prop];
  if (!inst) throw new Error(`No prop instance ${prop}`);
  const type = propType(inst.type);
  const { radius, height } = type.collision;
  const controlledHeight = height + PROP_RULES.eyeAboveTop + PROP_RULES.headroomAboveEye;
  const halfHeight = controlledHeight / 2;
  const centerToBase = -(halfHeight + PLAYER_SHAPE.skin);
  return {
    key: `prop:${prop}`,
    prop,
    type,
    params: type.movement,
    shape: type.collision.box
      ? { kind: "box", radius, halfHeight, hx: type.collision.box.hx, hz: type.collision.box.hz }
      : { kind: "cylinder", radius, halfHeight },
    centerToEye: centerToBase + height + PROP_RULES.eyeAboveTop,
    centerToBase,
    cameraDistance: PROP_RULES.cameraBase + PROP_RULES.cameraPerRadius * radius + PROP_RULES.cameraPerHeight * height,
  };
}

/** The hunter: a human body with chase tuning. */
export const HUNTER_FORM: FormSpec = { ...HUMAN_FORM, key: "hunter", params: HUNTER_MOVE };
/**
 * Testing branch: the hunter in a room with "Short timers" on (shorter slam cooldown).
 * The same key as HUNTER_FORM: only the movement parameters differ, so switching
 * between them is not a transform.
 */
export const HUNTER_FORM_QUICK: FormSpec = { ...HUNTER_FORM, params: HUNTER_MOVE_QUICK };

/** A vehicle's body: its box, turned with its heading (the same box it is parked as). */
const vehicleShape = (hx: number, halfHeight: number, hz: number): FormSpec["shape"] =>
  ({ kind: "box", radius: quantize(Math.hypot(hx, hz)), halfHeight, hx, hz });

/**
 * A survivor driving the tractor: the parked tractor's box, eye at the driver's seat, chase camera.
 * Still a human for every disguise rule (prop stays NO_PROP; `type` is null).
 */
export const TRACTOR_HALF_HEIGHT = TRACTOR.half.y;
export const TRACTOR_FORM: FormSpec = {
  key: "tractor",
  prop: NO_PROP,
  type: null,
  params: TRACTOR_MOVE,
  shape: vehicleShape(TRACTOR.half.x, TRACTOR_HALF_HEIGHT, TRACTOR.half.z),
  centerToEye: -(TRACTOR_HALF_HEIGHT + PLAYER_SHAPE.skin) + 2.3,
  centerToBase: -(TRACTOR_HALF_HEIGHT + PLAYER_SHAPE.skin),
  cameraDistance: 5.5,
};

/** A survivor driving the broken pickup: like TRACTOR_FORM, one box as long and wide as its body and as high as its cab. */
export const TRUCK_HALF_HEIGHT = TRUCK.height / 2;
export const TRUCK_FORM: FormSpec = {
  key: "truck",
  prop: NO_PROP,
  type: null,
  params: TRUCK_MOVE,
  shape: vehicleShape(TRUCK.boxes[0]!.half.x, TRUCK_HALF_HEIGHT, TRUCK.boxes[0]!.half.z),
  centerToEye: -(TRUCK_HALF_HEIGHT + PLAYER_SHAPE.skin) + 2.2,
  centerToBase: -(TRUCK_HALF_HEIGHT + PLAYER_SHAPE.skin),
  cameraDistance: 6.5,
};

/**
 * The movement parameters a body steps with: its form's, except a downed survivor
 * (always in human form) crawls and a hunter carrying a survivor is slower and can't jump. Server and
 * client prediction both choose through here, afresh for every step: nothing is stored on
 * the body, so neither can stack or outlive its reason.
 */
export function moveParams(form: FormSpec, downed: boolean, carrying = false): MoveParams {
  if (downed && !form.type && !form.params.vehicle) return CRAWL_MOVE;
  if (carrying && form.params === HUNTER_MOVE) return HUNTER_CARRY_MOVE;
  if (carrying && form.params === HUNTER_MOVE_QUICK) return HUNTER_CARRY_MOVE_QUICK;
  return form.params;
}

/** A player's form from their networked role, prop and whether they are driving (`truck`: the pickup, not the tractor; `quick`: testing branch, Short timers). */
export function formFor(props: readonly PropInstance[], prop: number, role: Role, driving = false, quick = false, truck = false): FormSpec {
  if (prop !== NO_PROP) return formSpec(props, prop);
  if (driving) return truck ? TRUCK_FORM : TRACTOR_FORM;
  return role === "hunter" ? (quick ? HUNTER_FORM_QUICK : HUNTER_FORM) : HUMAN_FORM;
}

function shapeOf(spec: FormSpec, shrink = 0): RAPIER.Shape {
  const sh = spec.shape;
  if (sh.kind === "box") return new RAPIER.Cuboid(sh.hx - shrink, sh.halfHeight - shrink, sh.hz - shrink);
  return sh.kind === "capsule"
    ? new RAPIER.Capsule(sh.halfHeight - shrink, sh.radius - shrink)
    : new RAPIER.Cylinder(sh.halfHeight - shrink, sh.radius - shrink);
}

/** Player collider for a form. Sensor: other players' movement ignores it (see createPlayerCollider). */
export function createFormCollider(phys: PhysicsWorld, spec: FormSpec, x: number, y: number, z: number): RAPIER.Collider {
  const sh = spec.shape;
  const desc = sh.kind === "box"
    ? RAPIER.ColliderDesc.cuboid(sh.hx, sh.halfHeight, sh.hz)
    : sh.kind === "capsule"
      ? RAPIER.ColliderDesc.capsule(sh.halfHeight, sh.radius)
      : RAPIER.ColliderDesc.cylinder(sh.halfHeight, sh.radius);
  return phys.world.createCollider(desc.setTranslation(x, y, z).setSensor(true));
}

/** Switches an existing player collider to another form's shape. */
export function setColliderForm(collider: RAPIER.Collider, spec: FormSpec): void {
  collider.setShape(shapeOf(spec));
  resetColliderPose(collider);
  // A box form leaves its heading's rotation on the collider. Even a round shape gives slightly
  // different float results when turned, and the turn differs between server and client histories.
  collider.setRotation(IDENTITY);
}

/** Body pose fields the helpers below read (MoveState has them; a plain position means upright). */
export interface PoseLike { tiltX?: number; tiltZ?: number; pose?: number; heading?: number }

/** 0 upright ... 1 lying: how far a falling / lying / rising body is over (by its tilt). */
function overness(s: PoseLike): number {
  if (!s.pose) return 0;
  if (s.pose === POSE.lying) return 1;
  const t = Math.hypot(s.tiltX ?? 0, s.tiltZ ?? 0);
  return Math.min(1, Math.max(0, (t - 0.25) / (Math.PI / 2 - 0.25)));
}

/**
 * The pose of a body we only know the lean of (other players' copies, decoys): further over than
 * it can rock standing up, it is falling, lying or getting up.
 */
export function poseFromLean(form: FormSpec, tiltX: number, tiltZ: number): number {
  const t = Math.hypot(tiltX, tiltZ);
  if (!form.params.pose || t <= (form.params.tip?.maxTilt ?? 0)) return POSE.upright;
  return t > ROLLING.lieRampFrom ? POSE.lying : POSE.falling;
}

/**
 * Where a body's eye (camera pivot) is in its current pose. Upright: centre +
 * centerToEye, as always. Lying: just under the top of the lying body, above its
 * middle (the anchor). Falling over / getting up: in between, following the
 * body's middle as it tips, so the camera moves smoothly.
 */
export function eyePoint(form: FormSpec, s: V3 & PoseLike): V3 {
  const p = form.params.pose;
  const k = p ? overness(s) : 0;
  if (k === 0) return { x: s.x, y: s.y + form.centerToEye, z: s.z };
  let ox = 0, oz = 0;
  if (s.pose !== POSE.lying) {
    const t = Math.hypot(s.tiltX ?? 0, s.tiltZ ?? 0);
    if (t > 1e-6) {
      const reach = (p!.length / 2) * Math.sin(t) * k;
      ox = (-(s.tiltZ ?? 0) / t) * reach;
      oz = ((s.tiltX ?? 0) / t) * reach;
    }
  }
  return { x: s.x + ox, y: s.y + form.centerToEye + (lyingEyeOffset(p!, s, ROLLING.lyingEyeBelowTop) - form.centerToEye) * k, z: s.z + oz };
}

/**
 * Upright cylinder (radius, height above the base) that bounds a body in its
 * pose, for rays at player copies (hunter swings, crosshair). Lying: the
 * fallen prop's length across, its diameter high.
 */
export function bodyBounds(form: FormSpec, s: PoseLike): { radius: number; height: number } {
  const p = form.params.pose;
  const radius = form.shape.radius;
  const height = form.type ? form.type.collision.height : (form.shape.halfHeight + form.shape.radius) * 2;
  if (!p || overness(s) < 0.5) return { radius, height };
  const { dx, dz } = leanOf(s);
  return { radius: Math.max(p.radius, p.length / 2), height: 2 * poseReach(p, s.heading ?? 0, dx, dz) };
}

/**
 * bodyBounds as met from the point (x, z): a vehicle is as wide as its box is on that side,
 * so it can be struck on its nose and its flank alike.
 */
export function boundsFrom(form: FormSpec, s: V3 & PoseLike, x: number, z: number): { radius: number; height: number } {
  const b = bodyBounds(form, s), sh = form.shape;
  if (!form.params.vehicle || sh.kind !== "box") return b;
  const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
  if (d < 1e-6) return b;
  const sin = Math.sin(s.heading ?? 0), cos = Math.cos(s.heading ?? 0);
  const side = Math.abs(dx * cos - dz * sin) / d, along = Math.abs(dx * sin + dz * cos) / d;
  return { radius: Math.min(side > 1e-6 ? sh.hx / side : Infinity, along > 1e-6 ? sh.hz / along : Infinity), height: 2 * sh.halfHeight };
}

/**
 * Resting colliders of every original prop. Originals never move: a player
 * who transforms becomes a separate copy, so these colliders stay put for the
 * whole match (setRest only aligns them with the networked float32 poses).
 *
 * Rapier's scene queries (rays, shape casts, the character controller) use an
 * acceleration structure that only picks up moved colliders on a world step,
 * so setRest marks the set dirty and refresh() runs one step. Queries in this
 * module refresh first. Nothing moves during a step (there are no rigid
 * bodies), so it never affects movement results.
 */
export class PropColliders {
  private readonly colliders: RAPIER.Collider[] = [];
  private readonly byHandle = new Map<number, number>();
  /** The yaw each box collider currently has (cylinders ignore yaw). */
  private readonly yaws: number[] = [];
  private dirty = false;

  constructor(
    private readonly phys: PhysicsWorld,
    readonly instances: readonly PropInstance[],
  ) {
    for (const inst of instances) {
      const { radius, height, box } = propType(inst.type).collision;
      const desc = box
        ? RAPIER.ColliderDesc.cuboid(box.hx, height / 2, box.hz).setRotation(yawToQuat(inst.yaw))
        : RAPIER.ColliderDesc.cylinder(height / 2, radius);
      const c = phys.world.createCollider(desc.setTranslation(inst.pos[0], inst.pos[1] + height / 2, inst.pos[2]));
      this.yaws[inst.id] = inst.yaw;
      this.colliders[inst.id] = c;
      this.byHandle.set(c.handle, inst.id);
    }
    phys.world.step(); // put the new colliders into the query structures
  }

  /** Makes pending setRest moves visible to scene queries. */
  refresh(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.phys.world.step();
  }

  /** Prop id for a collider, if it is a prop's resting collider. */
  propOf(collider: RAPIER.Collider): number | undefined {
    return this.byHandle.get(collider.handle);
  }

  collider(id: number): RAPIER.Collider | undefined {
    return this.colliders[id];
  }

  /** Puts the prop's collider at a resting pose (base centre). */
  setRest(id: number, pose: PropPose): void {
    const c = this.colliders[id];
    if (!c) return;
    const { height: h, box } = propType(this.instances[id]!.type).collision;
    const t = c.translation();
    const turned = box !== null && this.yaws[id] !== pose.yaw;
    if (t.x === pose.x && t.y === pose.y + h / 2 && t.z === pose.z && !turned) return;
    c.setTranslation({ x: pose.x, y: pose.y + h / 2, z: pose.z });
    if (turned) {
      c.setRotation(yawToQuat(pose.yaw));
      this.yaws[id] = pose.yaw;
    }
    this.dirty = true;
  }
}

type V3 = { x: number; y: number; z: number };

/**
 * Unit view direction for yaw/pitch (yaw 0 looks down -Z, positive pitch looks
 * up). Quantised: Math.sin/cos differ in the last bit between JS engines, and
 * the server must trace exactly the ray the client traced.
 */
export function viewDirection(yaw: number, pitch: number): V3 {
  const cp = Math.cos(pitch);
  return { x: quantize(-Math.sin(yaw) * cp), y: quantize(Math.sin(pitch)), z: quantize(-Math.cos(yaw) * cp) };
}

/**
 * Where a form views the world from. Humans: their eye (first person).
 * Props: a third-person camera orbiting a point `cameraLift` above the eye
 * point at the form's camera distance, pulled in in front of anything solid
 * in between (and under ceilings), so it never looks through a wall. Shared, so the server reproduces the exact
 * camera the client aimed from.
 */
export function viewOrigin(phys: PhysicsWorld, form: FormSpec, center: V3 & PoseLike, yaw: number, pitch: number): { eye: V3; camera: V3; pivot: V3; distance: number } {
  const eye = eyePoint(form, center);
  if (form.cameraDistance <= 0) return { eye, camera: eye, pivot: eye, distance: 0 };
  const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  // Orbit a point a little above the prop, so the crosshair passes over it
  // instead of sitting on top of it (lowered under a ceiling or table top).
  const up = phys.world.castRay(new RAPIER.Ray(eye, { x: 0, y: 1, z: 0 }), PROP_RULES.cameraLift, true, flags);
  const lift = up ? Math.max(0, up.timeOfImpact - PROP_RULES.cameraWallGap) : PROP_RULES.cameraLift;
  const pivot = { x: eye.x, y: eye.y + lift, z: eye.z };
  const d = viewDirection(yaw, pitch);
  const back = { x: -d.x, y: -d.y, z: -d.z };
  const hit = phys.world.castRay(new RAPIER.Ray(pivot, back), form.cameraDistance, true, flags);
  const dist = hit ? Math.max(PROP_RULES.cameraMinDistance, hit.timeOfImpact - PROP_RULES.cameraWallGap) : form.cameraDistance;
  return { eye, pivot, distance: dist, camera: { x: pivot.x + back.x * dist, y: pivot.y + back.y * dist, z: pivot.z + back.z * dist } };
}

/**
 * The first solid thing along a view ray (sensors, i.e. players and their
 * prop copies, are ignored), where it was hit, and which original prop it is,
 * if any (NO_PROP for map geometry).
 */
export function viewRayHit(
  phys: PhysicsWorld, props: PropColliders, origin: V3, yaw: number, pitch: number, maxDistance: number,
): { distance: number; point: V3; prop: number } | null {
  props.refresh();
  const dir = viewDirection(yaw, pitch);
  const hit = phys.world.castRay(new RAPIER.Ray(origin, dir), maxDistance, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
  if (!hit) return null;
  const t = hit.timeOfImpact;
  return { distance: t, point: { x: origin.x + dir.x * t, y: origin.y + dir.y * t, z: origin.z + dir.z * t }, prop: props.propOf(hit.collider) ?? NO_PROP };
}

/**
 * What a form's crosshair is on: the first solid thing along the ray from its
 * view origin (eye, or the third-person camera). `distance` is measured from
 * the player's eye to the hit point, which is what the transformation range
 * applies to, wherever the camera is.
 */
export function crosshairHit(
  phys: PhysicsWorld, props: PropColliders, form: FormSpec, center: V3 & PoseLike, yaw: number, pitch: number,
): { prop: number; distance: number } | null {
  const { eye, camera } = viewOrigin(phys, form, center, yaw, pitch);
  const reach = PROP_RULES.transformRange + Math.hypot(camera.x - eye.x, camera.y - eye.y, camera.z - eye.z) + 50;
  const hit = viewRayHit(phys, props, camera, yaw, pitch, reach);
  if (!hit) return null;
  return { prop: hit.prop, distance: Math.hypot(hit.point.x - eye.x, hit.point.y - eye.y, hit.point.z - eye.z) };
}

/**
 * The prop a click would copy: the first object under the crosshair, if it is
 * a transformable prop within range of the player. Walls and other objects
 * in front block it (line of sight is the ray itself).
 */
export function findTransformTarget(
  phys: PhysicsWorld, props: PropColliders, form: FormSpec, center: V3 & PoseLike, yaw: number, pitch: number,
): { prop: number; distance: number } | null {
  const hit = crosshairHit(phys, props, form, center, yaw, pitch);
  if (!hit || hit.prop === NO_PROP || hit.distance > PROP_RULES.transformRange) return null;
  if (!propType(props.instances[hit.prop]!.type).transformable) return null;
  return hit;
}

/** True if a form's collider placed with its centre at (x, y, z) touches no solid geometry. */
export function formFitsAt(phys: PhysicsWorld, spec: FormSpec, x: number, y: number, z: number, ignore?: RAPIER.Collider): boolean {
  let blocked = false;
  phys.world.intersectionsWithShape(
    { x, y, z }, IDENTITY, shapeOf(spec, 0.005),
    () => { blocked = true; return false; },
    RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, ignore,
  );
  return !blocked;
}

/**
 * Where a form can stand, starting from `base` (feet / prop base centre):
 *  1. exactly there, if the form fits (works mid-air too);
 *  2. otherwise on rings around it (nearest first, directions from the view
 *     direction outward), at a spot that has walkable ground at about the same
 *     level, fits the form without touching any wall, furniture or prop, and is
 *     in line of sight from `base` (never on the far side of a wall).
 * Used when transforming (a prop copy appearing where the player stands) and
 * when returning to normal (the human appearing where the copy was).
 * Returns the collider centre, or null if there is no safe spot.
 */
export function findFreeSpot(phys: PhysicsWorld, form: FormSpec, base: V3, lookYaw: number): V3 | null {
  const f = Math.fround;
  // Lifted by the controller's skin gap (the copy's base may sit a millimetre or two below the floor).
  const lift = PLAYER_SHAPE.skin;
  const y0 = base.y - form.centerToBase + lift;
  if (formFitsAt(phys, form, base.x, y0, base.z)) return { x: f(base.x), y: f(y0), z: f(base.z) };
  const n = PROP_RULES.freeSpotDirections;
  const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  for (const d of PROP_RULES.freeSpotDistances) {
    for (let k = 0; k < n; k++) {
      // 0, +1, -1, +2, -2, ... steps away from the view direction.
      const step = k === 0 ? 0 : Math.ceil(k / 2) * (k % 2 === 1 ? 1 : -1);
      const yaw = lookYaw + (step * Math.PI * 2) / n;
      const cx = base.x - Math.sin(yaw) * d, cz = base.z - Math.cos(yaw) * d;

      const down = phys.world.castRayAndGetNormal(new RAPIER.Ray({ x: cx, y: base.y + 0.6, z: cz }, { x: 0, y: -1, z: 0 }), 1.4, true, flags);
      if (!down || down.normal.y < 0.7) continue;
      const groundY = base.y + 0.6 - down.timeOfImpact;
      const cy = groundY - form.centerToBase + lift;
      if (!formFitsAt(phys, form, cx, cy, cz)) continue;

      const from = { x: base.x, y: base.y + 0.3, z: base.z };
      const to = { x: cx, y: groundY + 0.3, z: cz };
      const len = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
      const dir = { x: (to.x - from.x) / len, y: (to.y - from.y) / len, z: (to.z - from.z) / len };
      if (phys.world.castRay(new RAPIER.Ray(from, dir), len, true, flags)) continue;

      return { x: f(cx), y: f(cy), z: f(cz) };
    }
  }
  return null;
}

/** Another player's body, for spawn checks (player bodies are sensors, invisible to physics queries). */
export interface Occupant { x: number; z: number; baseY: number; radius: number; height: number }

/** Scratch for findCopySpot: candidate directions (8) and their order. Transforms are rare, but no garbage anyway. */
const copyDirX = new Float64Array(8), copyDirZ = new Float64Array(8), copyCost = new Float64Array(8);
const copyOrder = [0, 1, 2, 3, 4, 5, 6, 7];

/**
 * Where a new prop copy appears: BESIDE its original, never on it.
 *
 * Candidates sit on rings around the original whose radius is 2·r (the two
 * cylinders just touch) + `copyGap` + a ring extra, in 8 directions from the
 * original's own orientation: its left/right sides first, then the diagonals,
 * then front/back, preferring within each tier the side facing `viewer` (the
 * transforming player, so the copy appears in view and on their side of any
 * wall). A candidate is valid when:
 *  - it is inside the map bounds (with the copy's radius as margin);
 *  - there is walkable ground (not another prop) under it, centre and rim
 *    (never balanced on a post or wall top), within `copyMaxStep` of the
 *    original's base (a copy of a lamp on a table stays on that table top, a
 *    copy never appears on a ledge or down a step);
 *  - the copy's full controlled collider fits there without touching any wall,
 *    furniture, door, prop (the original included) or decoy;
 *  - it overlaps no other player's body (`occupants`);
 *  - the line from the original to it crosses nothing (never through a wall).
 * Returns the collider centre (float32), or null if every candidate fails.
 * Pure function of the world: server-authoritative, deterministic.
 */
export function findCopySpot(
  phys: PhysicsWorld, form: FormSpec, orig: PropPose, viewer: { x: number; z: number },
  bounds: { minX: number; maxX: number; minZ: number; maxZ: number }, occupants: Iterable<Occupant>,
  original?: RAPIER.Collider, isProp?: (c: RAPIER.Collider) => boolean,
): V3 | null {
  const f = Math.fround;
  const r = form.shape.radius;
  const height = form.type?.collision.height ?? 1;
  const flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  // The original's own frame: local +X (its right side) and +Z (its front) in world space.
  const c = Math.cos(orig.yaw), s = Math.sin(orig.yaw);
  let vx = viewer.x - orig.x, vz = viewer.z - orig.z;
  const vl = Math.hypot(vx, vz);
  if (vl > 1e-6) { vx /= vl; vz /= vl; } else { vx = 0; vz = 0; }
  for (let k = 0; k < 8; k++) {
    // k = 0, 4: sides; 2, 6: front/back; odd: diagonals.
    const a = (k * Math.PI) / 4;
    const lx = Math.cos(a), lz = Math.sin(a);
    const dx = lx * c + lz * s, dz = -lx * s + lz * c;
    copyDirX[k] = dx; copyDirZ[k] = dz;
    const tier = k % 4 === 0 ? 0 : k % 2 === 1 ? 1 : 2;
    copyCost[k] = tier + 0.5 * (1 - (dx * vx + dz * vz)) + k * 1e-6; // tie-break: fixed order
  }
  copyOrder.sort((p, q) => copyCost[p]! - copyCost[q]!);

  const ray = (scratchCopyRay ??= new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }));
  const notProp = isProp ? (col: RAPIER.Collider) => !isProp(col) : undefined;
  const ly = Math.min(0.3, height * 0.5); // line-of-sight height above the base (low props: inside them)
  for (const extra of PROP_RULES.copyRingExtras) {
    const d = 2 * r + PROP_RULES.copyGap + extra;
    for (const k of copyOrder) {
      const cx = orig.x + copyDirX[k]! * d, cz = orig.z + copyDirZ[k]! * d;
      if (cx - r < bounds.minX || cx + r > bounds.maxX || cz - r < bounds.minZ || cz + r > bounds.maxZ) continue;

      ray.origin = { x: cx, y: orig.y + 0.6, z: cz };
      ray.dir = { x: 0, y: -1, z: 0 };
      // Ground is the floor, a step or furniture, never another prop's top.
      const down = phys.world.castRayAndGetNormal(ray, 0.6 + PROP_RULES.copyMaxStep, true, flags, undefined, undefined, undefined, notProp);
      if (!down || down.normal.y < 0.7) continue;
      const groundY = orig.y + 0.6 - down.timeOfImpact;
      if (Math.abs(groundY - orig.y) > PROP_RULES.copyMaxStep) continue;
      // Fully supported, not balanced on a post, wall top or edge: ground under its rim too (gentle slopes allowed).
      if (!rimSupported(phys, ray, cx, groundY, cz, r, flags, notProp)) continue;
      // Resting exactly on the surface, like the original (centerToBase includes the controller's skin gap).
      const cy = groundY - form.centerToBase;
      if (!formFitsAt(phys, form, cx, cy, cz)) continue;

      let crowded = false;
      for (const o of occupants) {
        const gap = r + o.radius + PROP_RULES.copyPlayerClearance;
        if ((o.x - cx) ** 2 + (o.z - cz) ** 2 >= gap * gap) continue;
        if (o.baseY < groundY + height && groundY < o.baseY + o.height) { crowded = true; break; }
      }
      if (crowded) continue;

      // Never through a wall: the original's own collider is not an obstacle here.
      const from = { x: orig.x, y: orig.y + ly, z: orig.z };
      const tx = cx - from.x, ty = groundY + ly - from.y, tz = cz - from.z;
      const len = Math.hypot(tx, ty, tz);
      ray.origin = from;
      ray.dir = { x: tx / len, y: ty / len, z: tz / len };
      if (phys.world.castRay(ray, len, true, flags, undefined, original)) continue;

      return { x: f(cx), y: f(cy), z: f(cz) };
    }
  }
  return null;
}
let scratchCopyRay: RAPIER.Ray | undefined;

/** Ground under 4 points at 70% of the radius, each within a gentle slope's reach of `groundY`. */
function rimSupported(
  phys: PhysicsWorld, ray: RAPIER.Ray, cx: number, groundY: number, cz: number, r: number,
  flags: RAPIER.QueryFilterFlags, notProp?: (c: RAPIER.Collider) => boolean,
): boolean {
  const rr = 0.7 * r, tol = 0.03 + rr * PROP_RULES.copySlope;
  for (let k = 0; k < 4; k++) {
    const px = cx + (k === 0 ? rr : k === 1 ? -rr : 0), pz = cz + (k === 2 ? rr : k === 3 ? -rr : 0);
    ray.origin = { x: px, y: groundY + tol + 0.05, z: pz };
    ray.dir = { x: 0, y: -1, z: 0 };
    const hit = phys.world.castRay(ray, 2 * tol + 0.05, true, flags, undefined, undefined, undefined, notProp);
    if (!hit) return false;
  }
  return true;
}

/**
 * Distance along a ray (unit `dir`) to an upright cylinder standing on
 * (cx, baseY, cz), or null if it misses. Used for player copies, which are
 * sensors and so invisible to physics rays (crosshair "occupied", hunter swings).
 */
export function rayUprightCylinder(
  o: V3, dir: V3, cx: number, baseY: number, cz: number, radius: number, height: number,
): number | null {
  const ox = o.x - cx, oz = o.z - cz;
  const a = dir.x * dir.x + dir.z * dir.z;
  const b = ox * dir.x + oz * dir.z;
  const c = ox * ox + oz * oz - radius * radius;
  let tMin = -Infinity, tMax = Infinity;
  if (a < 1e-9) {
    if (c > 0) return null;
  } else {
    const disc = b * b - a * c;
    if (disc < 0) return null;
    const sq = Math.sqrt(disc);
    tMin = (-b - sq) / a;
    tMax = (-b + sq) / a;
  }
  if (Math.abs(dir.y) < 1e-9) {
    if (o.y < baseY || o.y > baseY + height) return null;
  } else {
    let t0 = (baseY - o.y) / dir.y, t1 = (baseY + height - o.y) / dir.y;
    if (t0 > t1) [t0, t1] = [t1, t0];
    tMin = Math.max(tMin, t0);
    tMax = Math.min(tMax, t1);
  }
  if (tMin > tMax || tMax < 0) return null;
  return Math.max(tMin, 0);
}
