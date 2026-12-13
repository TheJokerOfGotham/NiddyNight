import RAPIER from "@dimforge/rapier3d-compat";
import { HUMAN_MOVE, HUNTER_MOVE, PLAYER_CENTER_HEIGHT, PLAYER_SHAPE, type MoveParams } from "../constants/movement.js";
import type { Role } from "../types/player.js";
import { NO_PROP, PROP_RULES } from "../constants/props.js";
import type { PhysicsWorld } from "../physics/world.js";
import { propType } from "./catalog.js";
import type { PropInstance, PropPose, PropType } from "./types.js";
import { quantize } from "../map/geometry.js";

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
  /** Collider: capsule for humans, upright cylinder for props. */
  shape: { kind: "capsule"; radius: number; halfHeight: number } | { kind: "cylinder"; radius: number; halfHeight: number };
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
    shape: { kind: "cylinder", radius, halfHeight },
    centerToEye: centerToBase + height + PROP_RULES.eyeAboveTop,
    centerToBase,
    cameraDistance: PROP_RULES.cameraBase + PROP_RULES.cameraPerRadius * radius + PROP_RULES.cameraPerHeight * height,
  };
}

/** The hunter: a human body with chase tuning. */
export const HUNTER_FORM: FormSpec = { ...HUMAN_FORM, key: "hunter", params: HUNTER_MOVE };

/** A player's form from their networked role and prop. */
export function formFor(props: readonly PropInstance[], prop: number, role: Role): FormSpec {
  if (prop !== NO_PROP) return formSpec(props, prop);
  return role === "hunter" ? HUNTER_FORM : HUMAN_FORM;
}

function shapeOf(spec: FormSpec, shrink = 0): RAPIER.Shape {
  const { radius, halfHeight } = spec.shape;
  return spec.shape.kind === "capsule"
    ? new RAPIER.Capsule(halfHeight - shrink, radius - shrink)
    : new RAPIER.Cylinder(halfHeight - shrink, radius - shrink);
}

/** Player collider for a form. Sensor: other players' movement ignores it (see createPlayerCollider). */
export function createFormCollider(phys: PhysicsWorld, spec: FormSpec, x: number, y: number, z: number): RAPIER.Collider {
  const desc = spec.shape.kind === "capsule"
    ? RAPIER.ColliderDesc.capsule(spec.shape.halfHeight, spec.shape.radius)
    : RAPIER.ColliderDesc.cylinder(spec.shape.halfHeight, spec.shape.radius);
  return phys.world.createCollider(desc.setTranslation(x, y, z).setSensor(true));
}

/** Switches an existing player collider to another form's shape. */
export function setColliderForm(collider: RAPIER.Collider, spec: FormSpec): void {
  collider.setShape(shapeOf(spec));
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
  private dirty = false;

  constructor(
    private readonly phys: PhysicsWorld,
    readonly instances: readonly PropInstance[],
  ) {
    for (const inst of instances) {
      const { radius, height } = propType(inst.type).collision;
      const c = phys.world.createCollider(
        RAPIER.ColliderDesc.cylinder(height / 2, radius).setTranslation(inst.pos[0], inst.pos[1] + height / 2, inst.pos[2]),
      );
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
    const h = propType(this.instances[id]!.type).collision.height;
    const t = c.translation();
    if (t.x === pose.x && t.y === pose.y + h / 2 && t.z === pose.z) return;
    c.setTranslation({ x: pose.x, y: pose.y + h / 2, z: pose.z });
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
export function viewOrigin(phys: PhysicsWorld, form: FormSpec, center: V3, yaw: number, pitch: number): { eye: V3; camera: V3; pivot: V3; distance: number } {
  const eye = { x: center.x, y: center.y + form.centerToEye, z: center.z };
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
  phys: PhysicsWorld, props: PropColliders, form: FormSpec, center: V3, yaw: number, pitch: number,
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
  phys: PhysicsWorld, props: PropColliders, form: FormSpec, center: V3, yaw: number, pitch: number,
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
