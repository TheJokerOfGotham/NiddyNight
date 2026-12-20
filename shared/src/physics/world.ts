import RAPIER from "@dimforge/rapier3d-compat";
import { PLAYER_SHAPE } from "../constants/movement.js";
import { cylinderPoints, eulerToQuat, hipPoints, prismPoints, rampPoints } from "../map/geometry.js";
import type { MapDefinition, MapShape } from "../map/types.js";
import { shapeVertices } from "../props/bounds.js";

export type Rapier = typeof RAPIER;

let initPromise: Promise<void> | null = null;

/** Loads the Rapier WASM module once. Safe to call repeatedly. */
export function initPhysics(): Promise<void> {
  initPromise ??= RAPIER.init();
  return initPromise;
}

/** Middle, and for a long one half its ridge (`ax`, `az`); its extent from there, its bottom and top. */
export interface SlipperyShape { x: number; z: number; ax: number; az: number; radius: number; bottom: number; top: number }

function slipperyShape(shape: MapShape): SlipperyShape {
  const [x, , z] = shape.pos, out = { x, z, ax: 0, az: 0, radius: 0, bottom: Infinity, top: -Infinity };
  for (const [vx, vy, vz] of shapeVertices(shape)) {
    out.radius = Math.max(out.radius, Math.hypot(vx - x, vz - z));
    out.bottom = Math.min(out.bottom, vy);
    out.top = Math.max(out.top, vy);
  }
  if (shape.kind === "hip") {
    const l = shape.length / 2, w = shape.width / 2, m = Math.min(l, w);
    out.ax = l - m;
    out.az = w - m;
    out.radius = m * Math.SQRT2;
  }
  return out;
}

/**
 * A static map world plus a character controller.
 *
 * There are no dynamic rigid bodies: players are moved with Rapier's
 * KinematicCharacterController, which shape-casts against the static colliders.
 * We step the world once after building so the broad-phase acceleration
 * structure used by scene queries contains the map.
 */
export interface PhysicsWorld {
  rapier: Rapier;
  world: RAPIER.World;
  controller: RAPIER.KinematicCharacterController;
  /** Colliders of the map's `slippery` shapes, by handle: the middle (or ridge) bodies slide away from, and their extent. */
  slippery: ReadonlyMap<number, SlipperyShape>;
  dispose(): void;
}

/**
 * Collider for one map shape, built from exactly the same local geometry the
 * client renders (boxes are exact; cylinders/cones/prisms are convex hulls of
 * the rendered polygon), so collision cannot drift from visuals.
 */
export function colliderDescForShape(shape: MapShape): RAPIER.ColliderDesc | null {
  let desc: RAPIER.ColliderDesc | null;
  switch (shape.kind) {
    case "box":
      desc = RAPIER.ColliderDesc.cuboid(shape.size[0] / 2, shape.size[1] / 2, shape.size[2] / 2);
      break;
    case "cylinder":
      desc = RAPIER.ColliderDesc.convexHull(new Float32Array(cylinderPoints(shape)));
      break;
    case "prism":
      desc = RAPIER.ColliderDesc.convexHull(new Float32Array(prismPoints(shape)));
      break;
    case "ramp":
      desc = RAPIER.ColliderDesc.convexHull(new Float32Array(rampPoints(shape)));
      break;
    case "hip":
      desc = RAPIER.ColliderDesc.convexHull(new Float32Array(hipPoints(shape)));
      break;
  }
  if (!desc) return null;
  return desc.setTranslation(shape.pos[0], shape.pos[1], shape.pos[2]).setRotation(eulerToQuat(shape.rot));
}

export function createPhysicsWorld(map: MapDefinition): PhysicsWorld {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });

  const slippery = new Map<number, SlipperyShape>();
  for (const shape of map.shapes) {
    if (shape.collide === false) continue;
    const desc = colliderDescForShape(shape);
    if (!desc) throw new Error(`Degenerate collider for ${shape.kind} at ${shape.pos.join(",")}`);
    const collider = world.createCollider(desc);
    if (shape.slippery) slippery.set(collider.handle, slipperyShape(shape));
  }

  // Populate the query structures with the static geometry.
  world.step();

  const controller = world.createCharacterController(PLAYER_SHAPE.skin);
  controller.setUp({ x: 0, y: 1, z: 0 });
  controller.setSlideEnabled(true);
  controller.enableAutostep(PLAYER_SHAPE.maxStepHeight, PLAYER_SHAPE.minStepWidth, false);
  controller.setMaxSlopeClimbAngle((PLAYER_SHAPE.maxSlopeClimbDeg * Math.PI) / 180);
  controller.setMinSlopeSlideAngle((PLAYER_SHAPE.minSlopeSlideDeg * Math.PI) / 180);
  controller.setApplyImpulsesToDynamicBodies(false);

  return {
    rapier: RAPIER,
    world,
    controller,
    slippery,
    dispose() {
      world.removeCharacterController(controller);
      world.free();
    },
  };
}

/**
 * Creates a player capsule collider. Player colliders are sensors so character
 * controllers (which exclude sensors) never collide with other players.
 * Player-vs-player blocking is deliberately out of scope: it would make
 * client prediction depend on remote players' (interpolated, i.e. past) positions.
 */
export function createPlayerCollider(phys: PhysicsWorld, x: number, y: number, z: number): RAPIER.Collider {
  const desc = RAPIER.ColliderDesc.capsule(PLAYER_SHAPE.halfHeight, PLAYER_SHAPE.radius)
    .setTranslation(x, y, z)
    .setSensor(true);
  return phys.world.createCollider(desc);
}

export function removePlayerCollider(phys: PhysicsWorld, collider: RAPIER.Collider): void {
  phys.world.removeCollider(collider, false);
}

/**
 * Hash of every number that goes into building a map's colliders (static
 * shapes as Rapier receives them, prop collision cylinders and placements).
 * Client and server must produce the same value; tests compare the browser's
 * fingerprint with Node's to catch engine-specific float differences.
 */
export function collisionFingerprint(map: MapDefinition, propCollision: (type: string) => { radius: number; height: number; box?: { hx: number; hz: number } | null }): string {
  const values: number[] = [];
  for (const s of map.shapes) {
    if (s.collide === false) continue;
    const q = eulerToQuat(s.rot);
    values.push(s.pos[0], s.pos[1], s.pos[2], q.x, q.y, q.z, q.w, s.slippery ? 1 : 0);
    if (s.kind === "box") values.push(...s.size);
    else values.push(...(s.kind === "cylinder" ? cylinderPoints(s) : s.kind === "ramp" ? rampPoints(s) : s.kind === "hip" ? hipPoints(s) : prismPoints(s)));
  }
  for (const p of map.props) {
    const c = propCollision(p.type);
    values.push(p.id, p.pos[0], p.pos[1], p.pos[2], p.yaw, c.radius, c.height, c.box?.hx ?? 0, c.box?.hz ?? 0);
  }
  const bytes = new Uint8Array(new Float64Array(values).buffer);
  let h = 0x811c9dc5;
  for (const b of bytes) h = Math.imul(h ^ b, 16777619);
  return `${(h >>> 0).toString(16).padStart(8, "0")}/${values.length}`;
}
