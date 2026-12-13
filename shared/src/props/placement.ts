import RAPIER from "@dimforge/rapier3d-compat";
import type { MapDefinition, Rect } from "../map/types.js";
import type { PhysicsWorld } from "../physics/world.js";
import { propType } from "./catalog.js";
import type { PropPose } from "./types.js";

/**
 * Milestone 8: seeded, constrained prop placement.
 *
 * At the start of every match the server picks a seed and computes where each
 * prop stands from it (a pure function of map + seed + the static world), then
 * sends the resulting poses to every client in the room state. The same seed
 * always gives the same layout (tests check that across separately built
 * worlds), and every client draws and collides with exactly the poses the
 * server uses, so all clients agree.
 *
 * Each prop has a slot (map.propSlots): anchors (the first is the authored
 * pose), a jitter radius and a spin range, or a zone. A candidate is accepted
 * only if:
 *   - it is inside the map and not in a guarded place: machine stands and
 *     panels, prison bars/locks/release points, escape zones, door swings,
 *     switches and devices, spawn points, stairs/doorways (keep-out rects),
 *     the main walking lanes and the dirt paths;
 *   - its collision cylinder overlaps no wall or furniture and rests on a
 *     surface at its anchor's height (props never stack on props);
 *   - it keeps clear of every prop placed before it AND of the authored pose
 *     of every prop still to come (so falling back is always safe).
 * Up to `ATTEMPTS` candidates are tried; then the prop stays at its authored
 * pose (which the map validation proves is valid).
 *
 * Poses are quantised (1 cm, 0.01 rad) and float32, exactly as serialised.
 */
const ATTEMPTS = 10;
const PROP_GAP = 0.08;

/** Deterministic PRNG (mulberry32). */
export function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const q = (v: number, step: number) => Math.fround(Math.round(v / step) * step);
export function quantisePose(x: number, y: number, z: number, yaw: number): PropPose {
  let a = yaw % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a < -Math.PI) a += Math.PI * 2;
  return { x: q(x, 0.01), y: Math.fround(y), z: q(z, 0.01), yaw: q(a, 0.01) };
}

/** A guarded place at a floor level (applies to props within ±1.2 m of that height). */
type Guard = { y: number } & ({ kind: "disc"; x: number; z: number; r: number } | { kind: "rect"; rect: Rect } | { kind: "lane"; points: Array<[number, number]>; halfWidth: number });

/** Every place a moved prop must keep clear of, derived from the map. */
export function placementGuards(map: MapDefinition): Guard[] {
  const g: Guard[] = [];
  const disc = (p: readonly number[], r: number) => g.push({ kind: "disc", x: p[0]!, z: p[2]!, r, y: p[1]! });
  const grow = (r: Rect, m: number): Rect => ({ minX: r.minX - m, maxX: r.maxX + m, minZ: r.minZ - m, maxZ: r.maxZ + m });
  for (const o of map.round.objectives) { disc(o.stand, 1.2); disc([o.point[0], o.stand[1], o.point[2]], 1.0); }
  for (const p of map.round.prisons) {
    g.push({ kind: "rect", rect: grow(p.area, 0.7), y: 0 });
    disc(p.lock.stand, 1.3);
    disc(p.release, 1.1);
  }
  for (const e of map.round.escapes) g.push({ kind: "rect", rect: grow(e.zone, 1.2), y: 0 });
  for (const d of map.interactives.doors) disc(d.hinge, d.width + 0.4);
  for (const s of map.interactives.switches) disc(s.stand, 1.0);
  for (const d of map.interactives.devices) disc(d.stand, 1.1);
  for (const s of [...map.spawnPoints, ...map.roleSpawns.hunter, ...map.roleSpawns.survivor]) disc(s, 1.1);
  for (const k of map.placementKeepOut) g.push({ kind: "rect", rect: k.rect, y: k.y });
  for (const l of map.navLanes) g.push({ kind: "lane", points: l.points, halfWidth: l.halfWidth, y: l.y });
  for (const p of map.decor.dirtPaths) g.push({ kind: "lane", points: p.points, halfWidth: Math.max(0.3, p.halfWidth - 0.4), y: 0 });
  return g;
}

function segDist(px: number, pz: number, a: [number, number], b: [number, number]): number {
  const dx = b[0] - a[0], dz = b[1] - a[1];
  const len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - a[0]) * dx + (pz - a[1]) * dz) / len2)) : 0;
  return Math.hypot(px - (a[0] + t * dx), pz - (a[1] + t * dz));
}

/** True if a prop of radius r at (x, y, z) touches a guarded place. */
export function guarded(guards: readonly Guard[], x: number, y: number, z: number, r: number): boolean {
  for (const g of guards) {
    if (Math.abs(g.y - y) > 1.2) continue;
    if (g.kind === "disc") {
      if (Math.hypot(x - g.x, z - g.z) < g.r + r) return true;
    } else if (g.kind === "rect") {
      if (x > g.rect.minX - r && x < g.rect.maxX + r && z > g.rect.minZ - r && z < g.rect.maxZ + r) return true;
    } else {
      for (let i = 0; i + 1 < g.points.length; i++) if (segDist(x, z, g.points[i]!, g.points[i + 1]!) < g.halfWidth + r) return true;
    }
  }
  return false;
}

/**
 * Static-world checks for a prop's cylinder at a pose: no overlap with walls or
 * furniture (props, doors and sensors excluded) and a surface right under it.
 */
export function fitsStatic(phys: PhysicsWorld, isStatic: (c: RAPIER.Collider) => boolean, type: string, pose: PropPose): boolean {
  const { radius, height } = propType(type).collision;
  let hit = false;
  phys.world.intersectionsWithShape(
    { x: pose.x, y: pose.y + height / 2 + 0.01, z: pose.z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Cylinder(height / 2 - 0.005, radius - 0.005),
    () => { hit = true; return false; },
    RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, isStatic,
  );
  if (hit) return false;
  // Supported: the centre and four rim points all have a surface within 4 cm below the base.
  const r = radius * 0.7;
  for (const [dx, dz] of [[0, 0], [r, 0], [-r, 0], [0, r], [0, -r]] as const) {
    const ray = new RAPIER.Ray({ x: pose.x + dx, y: pose.y + 0.02, z: pose.z + dz }, { x: 0, y: -1, z: 0 });
    const down = phys.world.castRay(ray, 0.06, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, isStatic);
    if (!down) return false;
  }
  return true;
}

export interface LayoutResult {
  poses: PropPose[];
  /** How many props stand somewhere other than their authored pose. */
  moved: number;
  /** Props that fell back to the authored pose after every candidate failed. */
  fallbacks: number;
}

/**
 * The layout for a seed. `isStatic` tells map geometry from prop/door
 * colliders (callers pass a predicate built from their PropColliders and
 * DoorColliders), so the result doesn't depend on where props currently are.
 */
export function generatePropLayout(map: MapDefinition, seed: number, phys: PhysicsWorld, isStatic: (c: RAPIER.Collider) => boolean): LayoutResult {
  const steps = propLayoutSteps(map, seed, phys, isStatic);
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/**
 * The same layout, one prop per step (Milestone 8): the server runs it in
 * time-boxed slices over the countdown ticks instead of stalling one tick.
 * Identical result to generatePropLayout for the same seed and world.
 */
export function* propLayoutSteps(map: MapDefinition, seed: number, phys: PhysicsWorld, isStatic: (c: RAPIER.Collider) => boolean): Generator<void, LayoutResult, void> {
  const rnd = seededRandom(seed);
  const guards = placementGuards(map);
  const authored = map.props.map((p) => quantisePose(p.pos[0], p.pos[1], p.pos[2], p.yaw));
  const poses: PropPose[] = [];
  let moved = 0, fallbacks = 0;
  const b = map.bounds;
  const clearOfProps = (i: number, pose: PropPose): boolean => {
    const t = propType(map.props[i]!.type).collision;
    for (let j = 0; j < map.props.length; j++) {
      if (j === i) continue;
      const o = j < i ? poses[j]! : authored[j]!;
      const u = propType(map.props[j]!.type).collision;
      if (pose.y + t.height < o.y - 0.01 || o.y + u.height < pose.y - 0.01) continue;
      if (Math.hypot(pose.x - o.x, pose.z - o.z) < t.radius + u.radius + PROP_GAP) return false;
    }
    return true;
  };
  for (let i = 0; i < map.props.length; i++) {
    const inst = map.props[i]!;
    const slot = map.propSlots[i];
    const r = propType(inst.type).collision.radius;
    let chosen: PropPose | null = null;
    if (slot && (slot.anchors.length > 1 || slot.jitter > 0 || slot.spin > 0 || slot.zone)) {
      for (let k = 0; k < ATTEMPTS && !chosen; k++) {
        let x: number, y: number, z: number, yaw: number;
        if (slot.zone && (slot.anchors.length === 0 || rnd() < 0.5)) {
          x = slot.zone.rect.minX + rnd() * (slot.zone.rect.maxX - slot.zone.rect.minX);
          z = slot.zone.rect.minZ + rnd() * (slot.zone.rect.maxZ - slot.zone.rect.minZ);
          y = slot.zone.y;
          yaw = rnd() * Math.PI * 2;
        } else {
          const a = slot.anchors[Math.floor(rnd() * slot.anchors.length)]!;
          const ang = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * slot.jitter;
          x = a.pos[0] + Math.cos(ang) * d;
          z = a.pos[2] + Math.sin(ang) * d;
          y = a.pos[1];
          yaw = a.yaw + (rnd() * 2 - 1) * slot.spin;
        }
        const pose = quantisePose(x, y, z, yaw);
        // The authored pose itself is always fine (no guard check: it is validated by the map tests).
        const isAuthored = pose.x === authored[i]!.x && pose.y === authored[i]!.y && pose.z === authored[i]!.z;
        if (!isAuthored) {
          if (pose.x < b.minX + r + 0.3 || pose.x > b.maxX - r - 0.3 || pose.z < b.minZ + r + 0.3 || pose.z > b.maxZ - r - 0.3) continue;
          if (guarded(guards, pose.x, pose.y, pose.z, r)) continue;
          if (!fitsStatic(phys, isStatic, inst.type, pose)) continue;
        }
        if (!clearOfProps(i, pose)) continue;
        chosen = pose;
      }
      if (!chosen) fallbacks++;
    }
    const final = chosen ?? authored[i]!;
    if (final.x !== authored[i]!.x || final.z !== authored[i]!.z || final.y !== authored[i]!.y) moved++;
    poses.push(final);
    yield;
  }
  return { poses, moved, fallbacks };
}
