/**
 * What is drawn against what is solid, in numbers (no server or browser needed):
 *   npx tsx --conditions=source tests/visual-fit.ts [--all]
 *
 * The models replace how things look, never their collision, so the two can drift apart. This samples
 * every visible surface of the map, the props, the vehicles and the doors, and every collider, and measures
 *   ghost: a visible surface standing out of all collision (you walk through something that looks solid);
 *   air:   a collider with nothing visible at its surface (you bump into nothing);
 * within a player's reach. The same is measured on the shapes in code (the game before it had models),
 * and only what the models and trim added is listed. Fixtures, trim and vehicles are a survey (INFO, --all for
 * the list): trees, shelves and tables have open parts on purpose. A prop must never look bigger than it is.
 */
import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import { FARM_MAP, PLAYER_CENTER_HEIGHT, PLAYER_SHAPE, PROP_TYPES, TRACTOR, TRUCK, brokenTruck, createPhysicsWorld, drivableTractor, initPhysics, type MapShape, type VehicleBox } from "@niddynight/shared";
import { buildMapView, buildShapesGeometry, buildStaticGeometry } from "../client/src/world/staticGeometry.js";
import { modelGeometry } from "./support/models.js";

/** No floor to stand on is higher than the attic and the lofts. */
const ROOFS = 4.2;
const LIMIT = 0.06, STEP = 0.05, REACH = 2;
const ALL = process.argv.includes("--all");
await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

function* trianglesOf(g: THREE.BufferGeometry): Generator<THREE.Triangle> {
  const p = g.attributes.position!, n = g.index ? g.index.count : p.count, at = (i: number) => new THREE.Vector3().fromBufferAttribute(p, g.index ? g.index.getX(i) : i);
  for (let i = 0; i < n; i += 3) {
    const t = new THREE.Triangle(at(i), at(i + 1), at(i + 2));
    if (t.getArea() > 1e-8) yield t;
  }
}

/** Triangles in a grid, for the distance from a point to the nearest one. */
class Surface {
  private readonly cells = new Map<number, number[]>();
  readonly triangles: THREE.Triangle[] = [];
  constructor(geometries: readonly THREE.BufferGeometry[], private readonly cell = 0.5) {
    const box = new THREE.Box3(), mid = new THREE.Vector3(), half = new THREE.Vector3(cell / 2, cell / 2, cell / 2);
    for (const g of geometries) for (const t of trianglesOf(g)) {
      const id = this.triangles.push(t) - 1;
      box.setFromPoints([t.a, t.b, t.c]);
      const [lo, hi] = [box.min, box.max].map((v) => v.toArray().map((x) => Math.floor(x / cell))) as [number[], number[]];
      if ((hi[0]! - lo[0]!) * (hi[2]! - lo[2]!) > 10_000) continue; // the far ground
      for (let x = lo[0]!; x <= hi[0]!; x++) for (let y = lo[1]!; y <= hi[1]!; y++) for (let z = lo[2]!; z <= hi[2]!; z++) {
        mid.set((x + 0.5) * cell, (y + 0.5) * cell, (z + 0.5) * cell);
        box.min.copy(mid).sub(half); box.max.copy(mid).add(half);
        if (!t.intersectsBox(box)) continue;
        const k = key(x, y, z), list = this.cells.get(k);
        if (list) list.push(id); else this.cells.set(k, [id]);
      }
    }
  }
  /** Distance to the nearest triangle, as far as `far` (at most one cell) away. */
  distance(p: THREE.Vector3, far = 0.25): number {
    const c = new THREE.Vector3(), lo = (v: number) => Math.floor((v - far) / this.cell), hi = (v: number) => Math.floor((v + far) / this.cell);
    let best = far;
    for (let x = lo(p.x); x <= hi(p.x); x++) for (let y = lo(p.y); y <= hi(p.y); y++) for (let z = lo(p.z); z <= hi(p.z); z++) {
      for (const id of this.cells.get(key(x, y, z)) ?? []) best = Math.min(best, this.triangles[id]!.closestPointToPoint(p, c).distanceTo(p));
    }
    return best;
  }
}
const key = (x: number, y: number, z: number) => ((x + 2048) * 4096 + (z + 2048)) * 1024 + (y + 512);

/** Points all over a triangle, about STEP apart, with its normal. */
function* samples(t: THREE.Triangle, step = STEP): Generator<[THREE.Vector3, THREE.Vector3]> {
  const n = t.getNormal(new THREE.Vector3()), k = Math.max(1, Math.ceil(Math.max(t.a.distanceTo(t.b), t.b.distanceTo(t.c), t.c.distanceTo(t.a)) / step));
  if (k > 400) return; // the far ground
  for (let i = 0; i <= k; i++) for (let j = 0; j <= k - i; j++) {
    yield [new THREE.Vector3().addScaledVector(t.a, 1 - (i + j) / k).addScaledVector(t.b, i / k).addScaledVector(t.c, j / k), n];
  }
}

interface Spot { what: string; at: THREE.Vector3; d: number; n: number }
/** The worst spot of every thing, for what the models brought and for what was always there. */
class Spots {
  readonly now = new Map<string, Spot>();
  readonly always = new Map<string, Spot>();
  add(what: string, p: THREE.Vector3, d: number, before: boolean): void {
    const map = before ? this.always : this.now, o = map.get(what);
    if (!o) map.set(what, { what, at: p.clone(), d, n: 1 });
    else { o.n++; if (d > o.d) { o.d = d; o.at.copy(p); } }
  }
}
const report = (name: string, spots: Spots, info = false) => {
  const sorted = (m: Map<string, Spot>) => [...m.values()].sort((x, y) => y.d - x.d);
  const line = (s: Spot) => `      ${(s.d * 100).toFixed(0).padStart(3)} cm  ${s.what}  at ${s.at.toArray().map((v) => v.toFixed(2)).join(", ")}  (${s.n} points)`;
  const detail = `${spots.now.size} new, ${spots.always.size} as before the models`;
  if (info) console.log(`INFO  ${name}  (${detail})`);
  else check(name, spots.now.size === 0, detail);
  if (!info || ALL) for (const s of sorted(spots.now)) console.log(line(s));
  if (ALL && spots.always.size) { console.log("      as before:"); for (const s of sorted(spots.always)) console.log(line(s)); }
};

// ---------------------------------------------------------------- the map
if (!process.argv.includes("--no-map")) {
  const phys = createPhysicsWorld(FARM_MAP);
  const nearest = (p: THREE.Vector3) => {
    const hit = phys.world.projectPoint(p, true);
    return hit ? (hit.isInside ? 0 : p.distanceTo(new THREE.Vector3(hit.point.x, hit.point.y, hit.point.z))) : Infinity;
  };
  const inside = (p: THREE.Vector3) => phys.world.projectPoint(p, true)?.isInside ?? false;
  const body = new RAPIER.Capsule(PLAYER_SHAPE.halfHeight, PLAYER_SHAPE.radius), upright = { x: 0, y: 0, z: 0, w: 1 };
  const down = new RAPIER.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  /** Somebody can stand right in front of it, on a floor less than 2 m under it (not on a roof). */
  const reachable = (p: THREE.Vector3, n: THREE.Vector3) => {
    const b = FARM_MAP.bounds, side = Math.hypot(n.x, n.z);
    const o = p.clone().addScaledVector(n, 0.12);
    if (o.x < b.minX || o.x > b.maxX || o.z < b.minZ || o.z > b.maxZ || inside(o)) return false;
    // An arm's length away on the side it faces (straight below what faces up or down).
    if (side > 0.3) o.add(new THREE.Vector3(n.x / side, 0, n.z / side).multiplyScalar(0.3));
    down.origin = o;
    const hit = phys.world.castRay(down, REACH, true), floor = hit ? o.y - hit.timeOfImpact : Infinity;
    if (floor > ROOFS) return false;
    return phys.world.intersectionWithShape({ x: o.x, y: floor + PLAYER_CENTER_HEIGHT + 0.03, z: o.z }, upright, body) === null;
  };
  const view = buildMapView(FARM_MAP, modelGeometry, "coarse");
  const now = new Surface([...view.chunks, view.emissive, ...view.groups.values()]);
  const plain = buildStaticGeometry(FARM_MAP);
  const before = new Surface([plain.opaque, plain.emissive, ...plain.groups.values()]);

  const placed: Array<{ name: string; box: THREE.Box3 }> = [];
  for (const s of FARM_MAP.shapes) if (s.skin && modelGeometry(s.skin.model)) {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...s.skin.pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), s.skin.yaw), new THREE.Vector3().setScalar(s.skin.scale));
    const g = modelGeometry(s.skin.model)!;
    g.computeBoundingBox();
    const name = `${s.skin.model} @ ${s.skin.pos.map((v) => v.toFixed(1)).join(",")}`;
    if (!placed.some((o) => o.name === name)) placed.push({ name, box: g.boundingBox!.clone().applyMatrix4(m).expandByScalar(0.01) });
  }
  const owner = (p: THREE.Vector3) => placed.find((o) => o.box.containsPoint(p))?.name ?? `map near ${Math.round(p.x / 3) * 3},${Math.round(p.y)},${Math.round(p.z / 3) * 3}`;

  const ghost = new Spots();
  let n = 0;
  for (const t of now.triangles) for (const [p, nrm] of samples(t, t.getArea() > 0.5 ? 0.15 : STEP)) {
    n++;
    const d = nearest(p);
    if (d > LIMIT && reachable(p, nrm)) ghost.add(owner(p), p, d, before.distance(p) <= LIMIT);
  }
  report("map: nothing visible stands more than 6 cm out of its collision", ghost, true);

  const air = new Spots();
  for (const s of FARM_MAP.shapes) {
    if (s.collide === false || s.visible === false) continue;
    for (const t of trianglesOf(buildShapesGeometry([{ ...s, surface: undefined } as MapShape]))) for (const [p, raw] of samples(t, 0.1)) {
      n++;
      const nrm = raw.clone(), centre = new THREE.Vector3(...s.pos);
      if (nrm.dot(p.clone().sub(centre)) < 0) nrm.negate();
      const d = now.distance(p);
      if (d > LIMIT && !inside(p.clone().addScaledVector(nrm, 0.01)) && reachable(p, nrm)) air.add(owner(p), p, d, before.distance(p) > LIMIT);
    }
  }
  report("map: every solid surface has something to see within 6 cm", air, true);
  console.log(`      ${n} points sampled, ${now.triangles.length} triangles drawn`);
  phys.dispose();
}

// ---------------------------------------------------------------- props, vehicles: a model against its shapes and its body
/** An upright cylinder, or boxes (centre height and z, half extents: VehicleBox). */
type Body = { radius: number; height: number } | readonly VehicleBox[];
const outOf = (b: Body, p: THREE.Vector3): number => {
  if ("radius" in b) return Math.hypot(Math.max(0, Math.hypot(p.x, p.z) - b.radius), Math.max(0, p.y - b.height, -p.y));
  return Math.min(...b.map((o) => Math.hypot(Math.max(0, Math.abs(p.x) - o.half.x), Math.max(0, Math.abs(p.y - o.y) - o.half.y), Math.max(0, Math.abs(p.z - o.z) - o.half.z))));
};
/** The body's own surface, as triangles. */
const skinOf = (b: Body): THREE.BufferGeometry[] =>
  "radius" in b ? [new THREE.CylinderGeometry(b.radius, b.radius, b.height, 24).translate(0, b.height / 2, 0)]
    : b.map((o) => new THREE.BoxGeometry(o.half.x * 2, o.half.y * 2, o.half.z * 2).translate(0, o.y, o.z));
const HEAD = 2;
const fit = (what: string, model: THREE.BufferGeometry[], shapes: THREE.BufferGeometry[], body: Body, ghost: Spots, air: Spots) => {
  const now = new Surface(model, 0.25), before = new Surface(shapes, 0.25);
  for (const t of now.triangles) for (const [p] of samples(t, 0.02)) {
    const d = outOf(body, p);
    if (d > LIMIT && p.y < HEAD) ghost.add(what, p, d, before.distance(p) <= LIMIT);
  }
  for (const g of skinOf(body)) for (const t of trianglesOf(g)) for (const [p, n] of samples(t)) {
    if (n.y < -0.9 || outOf(body, p.clone().addScaledVector(n, 0.01)) === 0) continue; // underneath, or where two boxes meet
    const d = now.distance(p), was = before.distance(p);
    if (d > was + LIMIT) air.add(what, p, d - was, false);
  }
};
{
  const ghost = new Spots(), air = new Spots();
  for (const t of PROP_TYPES) {
    const c = t.collision, h = c.height / 2, body: Body = c.box ? [{ y: h, z: 0, half: { x: c.box.hx, y: h, z: c.box.hz } }] : c;
    fit(t.id, [t.id, ...t.parts.map((p) => `${t.id}.${p.id}`)].flatMap((name) => modelGeometry(name) ?? []), [t.shapes, ...t.parts.map((p) => p.shapes)].map(buildShapesGeometry), body, ghost, air);
  }
  report("props: nothing visible outside the body that collides", ghost);
  report("props: where the model lies further inside the body than the shapes did (6 cm or more)", air, true);
}
{
  const ghost = new Spots(), air = new Spots();
  fit("tractor", [modelGeometry("tractor")!], [buildShapesGeometry(drivableTractor())], [{ y: TRACTOR.half.y, z: 0, half: TRACTOR.half }], ghost, air);
  const t = brokenTruck(), at = (g: THREE.BufferGeometry, pos: readonly number[], roll = 0, k = 1) =>
    g.clone().applyMatrix4(new THREE.Matrix4().compose(new THREE.Vector3(pos[0], pos[1], pos[2]), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, roll)), new THREE.Vector3(k, k, k)));
  fit("pickup", [modelGeometry("truck_body")!, at(modelGeometry("truck_hood")!, t.hoodHinge), ...t.wheels.map((w, i) => at(modelGeometry(`truck_wheel_${i}`)!, w.at, w.lean, w.r / 0.42)),
    // The loose parts where TruckView hangs them (`LOOSE`).
    at(modelGeometry("truck_bumper")!, [-0.62, 0.52, -2.4], -0.1), at(modelGeometry("truck_lamp")!, [0.74, 0.86, -2.27], 0.12), at(modelGeometry("truck_door")!, [-0.87, 0.55, -0.79]), at(modelGeometry("truck_exhaust")!, [0.5, 0.42, 0.9])],
    [buildShapesGeometry(t.body), at(buildShapesGeometry(t.hood), t.hoodHinge), ...t.wheels.map((w) => at(buildShapesGeometry(w.shapes), w.at, w.lean))], TRUCK.boxes, ghost, air);
  report("vehicles: nothing visible stands out of the body that collides, below 2 m", ghost, true);
  report("vehicles: where the model lies further inside the body than the shapes did (6 cm or more)", air, true);
}

// ---------------------------------------------------------------- doors and gate leaves (unit leaf scaled to its box)
{
  for (const [name, size] of [["door_house", [1.15, 2.27, 0.06]], ["door_barn", [1.6, 2.5, 0.06]]] as const) {
    const b = new THREE.Box3().setFromBufferAttribute(modelGeometry(name)!.attributes.position as THREE.BufferAttribute);
    const off = Math.max(-b.min.x, b.max.x - size[0], -b.min.y, b.max.y - size[1], (b.max.z - b.min.z - size[2]) / 2, b.min.x, size[0] - b.max.x, b.min.y, size[1] - b.max.y);
    check(`${name}: the leaf is its collider, but for the handles (7 cm)`, off <= 0.07, `${(off * 100).toFixed(1)} cm`);
  }
}
process.exit(failures ? 1 : 0);
