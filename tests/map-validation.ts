/**
 * Farm map validation (no server or browser needed):  npm run test:map
 *
 *  1. Collision/visual parity: random rays against the Rapier colliders and
 *     against the client's rendered geometry must hit at the same distance.
 *  2. Spawn points are clear and players settle on the ground.
 *  3. Traversal: a bot using the real shared movement code walks the routes in
 *     tests/routes.ts through every area (both staircases, all three cellar exits).
 *  4. Blocking: walls, windows, corn, silo, cellar walls and the boundary stop players.
 *  5. Server-side physics cost with six players.
 *  6. Props: catalogue, placement (resting on a surface, not overlapping
 *     anything), visuals inside their collision cylinders, spread over all areas.
 *
 * Bots walk in the full server world: map + every prop's resting collider.
 */
import RAPIER from "@dimforge/rapier3d-compat";
import * as THREE from "three";
import {
  generatePropLayout,
  BARN, CELLAR, FARM_MAP, FIXED_DT, HOUSE, PLAYER_CENTER_HEIGHT, PLAYER_SHAPE, PROP_TYPES, Button, PropColliders, DoorColliders, doorCenter, doorLeafBox,
  axialBounds, colliderDescForShape, createMoveState, createPhysicsWorld, createPlayerCollider,
  BALANCE, COWS, DOG, HORSES, MAX_PLAYERS, TRACTOR, TRUCK, initPhysics, insideRect, propType, stepMovement, type MapShape, type MoveState, type Vec3,
} from "@niddynight/shared";
import { buildStaticGeometry } from "../client/src/world/staticGeometry.js";
import { ROUTES, routesFor, type Waypoint } from "./routes.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const map = FARM_MAP;

// ---------------------------------------------------------------- 1. parity
{
  const both = (s: MapShape) => s.collide !== false && s.visible !== false;
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  for (const s of map.shapes) if (both(s)) world.createCollider(colliderDescForShape(s)!);
  world.step();
  const geo = buildStaticGeometry(map, both);
  const merged = new THREE.Mesh(geo.opaque, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const glow = new THREE.Mesh(geo.emissive, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const groupMeshes = [...geo.groups.values()].map((g) => new THREE.Mesh(g, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })));
  const raycaster = new THREE.Raycaster();
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const N = 20000, MAX = 40;
  let hits = 0, mismatches = 0, grazes = 0, worst = 0;
  const castBoth = (o: THREE.Vector3, d: THREE.Vector3) => {
    raycaster.set(o, d);
    raycaster.far = MAX;
    const vis = raycaster.intersectObjects([merged, glow, ...groupMeshes], false)[0]?.distance ?? Infinity;
    // solid=false: rays starting inside a shape report its boundary, like a mesh raycast does.
    const hit = world.castRay(new RAPIER.Ray(o, d), MAX, false);
    return { vis, phys: hit ? hit.timeOfImpact : Infinity };
  };
  const tri = new THREE.Triangle(), tmp = new THREE.Vector3();
  const distanceToMesh = (p: THREE.Vector3) => {
    let best = Infinity;
    for (const g of [geo.opaque, geo.emissive, ...geo.groups.values()]) {
      const a = g.attributes.position!.array as Float32Array;
      for (let i = 0; i < a.length; i += 9) {
        tri.a.set(a[i]!, a[i + 1]!, a[i + 2]!);
        tri.b.set(a[i + 3]!, a[i + 4]!, a[i + 5]!);
        tri.c.set(a[i + 6]!, a[i + 7]!, a[i + 8]!);
        best = Math.min(best, tri.closestPointToPoint(p, tmp).distanceTo(p));
      }
    }
    return best;
  };
  for (let i = 0; i < N; i++) {
    const b = map.bounds;
    const o = new THREE.Vector3(b.minX + rnd() * (b.maxX - b.minX), -3 + rnd() * 12, b.minZ + rnd() * (b.maxZ - b.minZ));
    const d = new THREE.Vector3(rnd() - 0.5, rnd() - 0.5, rnd() - 0.5).normalize();
    const { vis, phys } = castBoth(o, d);
    if (vis === Infinity && phys === Infinity) continue;
    hits++;
    const err = Math.abs(vis - phys);
    if (err < 2e-3) worst = Math.max(worst, err);
    if (!(err < 2e-3)) {
      // A ray grazing an edge/vertex can be a hit for one engine and a miss for
      // the other (float precision). Decide by geometry instead: the point where
      // the hitting engine reports contact must lie on the OTHER engine's surface.
      // If it does (within 1 mm), both describe the same surface there.
      const hitDist = Math.min(vis, phys);
      const p = o.clone().addScaledVector(d, hitDist);
      const onVisual = distanceToMesh(p) < 1e-3;
      const proj = world.projectPoint(p, false);
      const onPhysics = proj !== null && new THREE.Vector3(proj.point.x, proj.point.y, proj.point.z).distanceTo(p) < 1e-3;
      if (onVisual && onPhysics) { grazes++; continue; }
      mismatches++;
      if (mismatches <= 3) console.log(`      mismatch: origin ${o.toArray().map((v) => v.toFixed(3))} dir ${d.toArray().map((v) => v.toFixed(3))} visual ${vis.toFixed(3)} physics ${phys.toFixed(3)}`);
    }
  }
  check("visual geometry == collision geometry (raycast parity)", mismatches === 0, `${hits} ray hits, ${mismatches} mismatches, ${grazes} edge grazes (contact point verified on both surfaces), worst agreeing error ${worst.toExponential(1)} m`);
  const invisible = map.shapes.filter((s) => s.visible === false && s.collide !== false).length;
  const noCollide = map.shapes.filter((s) => s.collide === false).length;
  console.log(`      (${invisible} invisible colliders: corn blocks + boundary; ${noCollide} visual-only details: rugs, lamps, fences, far ground)`);
  world.free();
}

// ------------------------------------------------------- bot helpers
const phys = createPhysicsWorld(map);
const propColliders = new PropColliders(phys, map.props);
// Doors start every round open: routes are walked with the open leaves in place.
const doorColliders = new DoorColliders(phys, map.interactives.doors);
interface Bot { s: MoveState; c: RAPIER.Collider; ticks: number }
const newBot = (x: number, z: number, y = PLAYER_CENTER_HEIGHT): Bot => ({
  s: createMoveState(x, y, z),
  c: createPlayerCollider(phys, x, y, z),
  ticks: 0,
});
const fmt = (s: MoveState) => `(${s.x.toFixed(2)}, ${s.y.toFixed(2)}, ${s.z.toFixed(2)})`;
function step(bot: Bot, buttons: number, yaw: number) {
  stepMovement(phys, bot.c, bot.s, { buttons, yaw, pitch: 0 }, FIXED_DT);
  bot.ticks++;
}
function settle(bot: Bot, ticks = 30) {
  for (let i = 0; i < ticks; i++) step(bot, 0, 0);
}
/** Walk straight toward (x, z). Fails if it takes too long or stops making progress. */
function walkTo(bot: Bot, x: number, z: number, tol = 0.3): { ok: boolean; why?: string } {
  let best = Infinity, sinceBest = 0;
  for (let t = 0; t < 60 * 30; t++) {
    const dx = x - bot.s.x, dz = z - bot.s.z;
    const d = Math.hypot(dx, dz);
    if (d < tol) return { ok: true };
    if (d < best - 0.01) { best = d; sinceBest = 0; } else if (++sinceBest > 90) return { ok: false, why: `stuck at ${fmt(bot.s)} heading to (${x}, ${z})` };
    step(bot, Button.Forward, Math.atan2(-dx, -dz));
  }
  return { ok: false, why: `timeout at ${fmt(bot.s)}` };
}
function route(name: string, bot: Bot, points: Waypoint[]) {
  for (const p of points) {
    const r = walkTo(bot, p[0], p[1]);
    if (!r.ok) { check(name, false, r.why); return false; }
    if (p.length === 3) {
      settle(bot, 20);
      const want = p[2] + PLAYER_CENTER_HEIGHT;
      if (Math.abs(bot.s.y - want) > 0.1) {
        check(name, false, `at (${p[0]}, ${p[1]}) expected y≈${want.toFixed(2)}, got ${bot.s.y.toFixed(2)}`);
        return false;
      }
    }
  }
  check(name, true, `${(bot.ticks / 60).toFixed(1)} s walking, ends ${fmt(bot.s)}`);
  return true;
}
/** Walks into something; passes if the bot is stopped before `limit` along the axis. */
function blocked(name: string, from: [number, number], yaw: number, axis: "x" | "z", limit: number, y = PLAYER_CENTER_HEIGHT) {
  const bot = newBot(from[0], from[1], y);
  settle(bot);
  for (let i = 0; i < 240; i++) step(bot, Button.Forward | Button.Sprint, yaw);
  const v = axis === "x" ? bot.s.x : bot.s.z;
  const start = axis === "x" ? from[0] : from[1];
  const ok = start < limit ? v < limit : v > limit;
  check(name, ok, `stopped at ${axis}=${v.toFixed(2)} (limit ${limit})`);
}
{
  // Corners the wrong way round: drawn as usual, but the collider lets everyone through.
  const inside = map.shapes.filter((s) => s.kind === "box" && s.size.some((v) => v <= 0));
  check("no box of the map is inside out", inside.length === 0, inside.map((s) => s.pos.map((v) => v.toFixed(1)).join(",")).join("; "));
}
const YAW = { north: 0, south: Math.PI, east: -Math.PI / 2, west: Math.PI / 2 };

// ---------------------------------------------------------------- 2. spawns
{
  const capsule = new RAPIER.Capsule(PLAYER_SHAPE.halfHeight, PLAYER_SHAPE.radius);
  let clear = 0, grounded = 0;
  for (const p of map.spawnPoints) {
    let overlaps = 0;
    phys.world.intersectionsWithShape({ x: p[0], y: p[1] + PLAYER_CENTER_HEIGHT + 0.05, z: p[2] }, { x: 0, y: 0, z: 0, w: 1 }, capsule, (c) => {
      if (!c.isSensor()) overlaps++;
      return true;
    });
    if (overlaps === 0) clear++;
    const bot = newBot(p[0], p[2], p[1] + PLAYER_CENTER_HEIGHT + 0.5);
    settle(bot, 60);
    if (bot.s.grounded && Math.abs(bot.s.y - PLAYER_CENTER_HEIGHT) < 0.05) grounded++;
  }
  check("spawn points clear of geometry", clear === map.spawnPoints.length, `${clear}/${map.spawnPoints.length}`);
  check("players land on the ground at spawn", grounded === map.spawnPoints.length, `${grounded}/${map.spawnPoints.length}`);
}
{
  // Match spawns: hunter + survivors, clear of walls, props and each other, on the ground.
  const capsule = new RAPIER.Capsule(PLAYER_SHAPE.halfHeight, PLAYER_SHAPE.radius);
  const all = [...map.roleSpawns.hunter, ...map.roleSpawns.survivor];
  let ok = 0;
  for (const p of all) {
    let overlaps = 0;
    phys.world.intersectionsWithShape({ x: p[0], y: p[1] + PLAYER_CENTER_HEIGHT + 0.05, z: p[2] }, { x: 0, y: 0, z: 0, w: 1 }, capsule, (c) => {
      if (!c.isSensor()) overlaps++;
      return true;
    });
    const bot = newBot(p[0], p[2], p[1] + PLAYER_CENTER_HEIGHT + 0.3);
    settle(bot, 60);
    if (overlaps === 0 && bot.s.grounded && Math.abs(bot.s.y - (p[1] + PLAYER_CENTER_HEIGHT)) < 0.06) ok++;
  }
  const minApart = Math.min(...all.flatMap((a, i) => all.slice(i + 1).map((b) => Math.hypot(a[0] - b[0], a[2] - b[2]))));
  const { hunter, survivor } = map.roleSpawns, far = (a: Vec3, b: readonly { 0: number; 2: number }[]) => Math.min(...b.map((p) => Math.hypot(a[0] - p[0], a[2] - p[2])));
  check(`match spawns (${hunter.length} hunter, ${survivor.length} survivor) are clear and on the ground`, ok === all.length, `${ok}/${all.length}`);
  check("several hunter points, and more survivor points than a full room needs", hunter.length >= 4 && survivor.length > MAX_PLAYERS - 1);
  const survivorsApart = Math.min(...survivor.map((a, i) => far(a, survivor.filter((_, j) => j !== i))));
  check("match spawns are apart", minApart > 2 && survivorsApart > 10, `closest pair ${minApart.toFixed(1)} m, closest survivor points ${survivorsApart.toFixed(1)} m`);
  const left = hunter.map((h) => survivor.filter((s2) => far(h, [s2]) >= BALANCE.spawn.hunterDistance).length);
  check(`every hunter point leaves a full room enough survivor points ${BALANCE.spawn.hunterDistance} m away, with some to spare`, left.every((n) => n > MAX_PLAYERS - 1), left.join(", "));

  // Nothing that is there at the start of a round is close: animals (at home), vehicles, prisons, escape zones.
  const animals = [DOG.bed, DOG.kennel, ...HORSES.home, ...COWS].map((a) => ({ 0: a.x, 2: a.z }));
  const vehicles = [TRACTOR.home, TRUCK.home].map((a) => ({ 0: a.x, 2: a.z }));
  const toAnimal = Math.min(...all.map((p) => far(p, animals))), toVehicle = Math.min(...all.map((p) => far(p, vehicles)));
  check("match spawns are away from the dog's bed, the horses, the cows and the vehicles", toAnimal > 4 && toVehicle > 3.5, `nearest animal ${toAnimal.toFixed(1)} m, vehicle ${toVehicle.toFixed(1)} m`);
  const zones = [...map.round.prisons.map((p) => p.area), ...map.round.escapes.map((e) => e.zone)];
  const toZone = Math.min(...all.flatMap((p) => zones.map((r) => Math.hypot(Math.max(r.minX - p[0], 0, p[0] - r.maxX), Math.max(r.minZ - p[2], 0, p[2] - r.maxZ)))));
  check("match spawns are inside the map, outside every prison and escape zone", all.every((p) => insideRect(map.bounds, p[0], p[2])) && toZone > 2, `nearest ${toZone.toFixed(1)} m`);

  // For several prop layouts: a person fits at every point, and can walk from the yard to all of them (doors open).
  const isStatic = (c: RAPIER.Collider) => propColliders.propOf(c) === undefined && !doorColliders.isDoor(c);
  const notDoor = (c: RAPIER.Collider) => !doorColliders.isDoor(c);
  const body = new RAPIER.Capsule(PLAYER_SHAPE.halfHeight - 0.01, PLAYER_SHAPE.radius - 0.01);
  const CELL = 0.5, flags = RAPIER.QueryFilterFlags.EXCLUDE_SENSORS;
  const fits = (x: number, y: number, z: number) => !phys.world.intersectionWithShape({ x, y: y + PLAYER_CENTER_HEIGHT + 0.03, z }, { x: 0, y: 0, z: 0, w: 1 }, body, flags, undefined, undefined, undefined, notDoor);
  const bad: string[] = [];
  const seeds = [null, 11, 2024, 777777, 31337];
  for (const layout of seeds) {
    if (layout !== null) {
      generatePropLayout(map, layout, phys, isStatic).poses.forEach((p, i) => propColliders.setRest(i, p));
      propColliders.refresh();
    }
    for (const p of [...all, ...map.spawnPoints]) if (!fits(p[0], p[1], p[2])) bad.push(`layout ${layout}: ${p} blocked`);
    // Flood fill over a grid: a step to the next cell is allowed onto ground no more than a stair step up, or a small drop.
    const start = map.spawnPoints[0]!;
    const seen = new Map<string, Vec3>(), queue: Vec3[] = [[Math.round(start[0] / CELL), start[1], Math.round(start[2] / CELL)]];
    for (let at = queue.pop(); at; at = queue.pop()) {
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const i = at[0] + dx, k = at[2] + dz, x = i * CELL, z = k * CELL;
        const down = phys.world.castRay(new RAPIER.Ray({ x, y: at[1] + 0.8, z }, { x: 0, y: -1, z: 0 }), 1.6, true, flags, undefined, undefined, undefined, notDoor);
        if (!down) continue;
        const y = at[1] + 0.8 - down.timeOfImpact, key = `${i},${k},${Math.round(y)}`;
        // On a slope or a stair the capsule's edge touches the next step: allow for it with a little lift.
        if (y > at[1] + 0.5 || seen.has(key) || !(fits(x, y, z) || fits(x, y + 0.3, z))) continue;
        seen.set(key, [x, y, z]);
        queue.push([i, y, k]);
      }
    }
    const reached = [...seen.values()];
    for (const p of all) if (!reached.some((r) => Math.hypot(r[0] - p[0], r[2] - p[2]) < CELL && Math.abs(r[1] - p[1]) < 0.3)) bad.push(`layout ${layout}: ${p} out of reach`);
  }
  map.props.forEach((p, i) => propColliders.setRest(i, { x: p.pos[0], y: p.pos[1], z: p.pos[2], yaw: p.yaw }));
  propColliders.refresh();
  check(`${seeds.length} prop layouts: every spawn point is free, and every match spawn can be walked to from the yard`, bad.length === 0, bad.slice(0, 5).join("; "));
}

// ---------------------------------------------------------------- 3. traversal
for (const r of ROUTES) {
  const bot = newBot(r.start.x, r.start.z, r.start.floor + PLAYER_CENTER_HEIGHT);
  settle(bot);
  route(r.name, bot, r.points);
}
// Milestone 8: every route is still walkable with the props laid out for other matches.
{
  const isStatic = (c: RAPIER.Collider) => propColliders.propOf(c) === undefined && !doorColliders.isDoor(c);
  for (const seed of [11, 2024, 777777, 31337, 0x5eed]) {
    const L = generatePropLayout(map, seed, phys, isStatic);
    L.poses.forEach((p, i) => propColliders.setRest(i, p));
    propColliders.refresh();
    let ok = 0;
    const routes = routesFor(L.poses.map((p) => [p.x, p.y, p.z] as const));
    for (const r of routes) {
      const bot = newBot(r.start.x, r.start.z, r.start.floor + PLAYER_CENTER_HEIGHT);
      settle(bot);
      const before = failures;
      if (route(`  [layout ${seed}] ${r.name.split(":")[0]}`, bot, r.points) && failures === before) ok++;
      phys.world.removeCollider(bot.c, false);
    }
    check(`layout seed ${seed}: all ${routes.length} walking routes still pass (${L.moved} props moved)`, ok === routes.length, `${ok}/${routes.length}`);
  }
  map.props.forEach((p, i) => propColliders.setRest(i, { x: p.pos[0], y: p.pos[1], z: p.pos[2], yaw: p.yaw }));
  propColliders.refresh();
}
const F = HOUSE.floorY, CF = CELLAR.floorY;

// ---------------------------------------------------------------- 4. blocking
blocked("Farmhouse front wall blocks (outside)", [-9.5, 1], YAW.south, "z", HOUSE.area.minZ);
blocked("Farmhouse window opening blocks", [-11.5, 1], YAW.south, "z", HOUSE.area.minZ);
blocked("Interior wall blocks (bedroom 1 -> 2)", [-20.5, 14], YAW.east, "x", -19, F + PLAYER_CENTER_HEIGHT);
blocked("Barn wall blocks (outside, east)", [29, -12], YAW.west, "x", BARN.area.maxX);
blocked("Dairy stall partition blocks", [63.7, -69.0], YAW.west, "x", 62.5);
blocked("Boards beside the dairy's loft stairs block (from the foot of the stairs)", [75.3, -70.3], YAW.west, "x", 74.75);
blocked("Corn blocks movement", [-40, -44.5], YAW.north, "z", -46);
blocked("Cellar corridor wall blocks", [-24, -6.3], YAW.south, "z", CELLAR.corridor1.maxZ, CF + PLAYER_CENTER_HEIGHT);
// Round objects deflect a player sideways (correct sliding), so check the
// closest approach to the silo axis from several headings instead.
{
  const cx = 32, cz = -36, apothem = 3.5 * Math.cos(Math.PI / 16);
  let minDist = Infinity;
  for (const [sx, sz] of [[32, -29], [24.5, -31], [26, -42.5]] as const) {
    const bot = newBot(sx, sz);
    settle(bot);
    for (let i = 0; i < 300; i++) {
      step(bot, Button.Forward | Button.Sprint, Math.atan2(-(cx - bot.s.x), -(cz - bot.s.z)));
      minDist = Math.min(minDist, Math.hypot(bot.s.x - cx, bot.s.z - cz));
    }
  }
  check("Silo blocks (never closer than its radius + player radius)", minDist > apothem + PLAYER_SHAPE.radius - 0.05, `closest approach ${minDist.toFixed(2)} m from axis, silo apothem ${apothem.toFixed(2)} m`);
}
blocked("Map boundary blocks", [-45, 0], YAW.west, "x", map.bounds.minX);
blocked("Map boundary blocks (sprinting south)", [0, 20], YAW.south, "z", map.bounds.maxZ);

// ---------------------------------------------------------------- 5. server physics cost
{
  const bots = map.spawnPoints.map((p) => newBot(p[0], p[2]));
  bots.forEach((b) => settle(b));
  const ticks = 600;
  const t0 = performance.now();
  for (let t = 0; t < ticks; t++) {
    bots.forEach((b, i) => step(b, Button.Forward | (t % 90 === 0 ? Button.Jump : 0), (i / bots.length) * Math.PI * 2 + t * 0.01));
  }
  const ms = (performance.now() - t0) / ticks;
  check("server physics: 6 players per tick well under the 16.7 ms budget", ms < 2, `${ms.toFixed(3)} ms per tick (${((ms / 16.67) * 100).toFixed(1)}% of budget)`);
}

// ---------------------------------------------------------------- 6. props
{
  // Milestone 8: 15 -> 30 types; prop variety: 37.
  check("prop catalogue has 44 distinct types", PROP_TYPES.length === 44 && new Set(PROP_TYPES.map((t) => t.id)).size === 44, PROP_TYPES.map((t) => t.id).join(", "));
  const unused = PROP_TYPES.filter((t) => !map.props.some((p) => p.type === t.id)).map((t) => t.id);
  check("every prop type is placed in the farm", unused.length === 0, unused.length ? `unused: ${unused.join(", ")}` : `${map.props.length} instances`);
  check("prop instance ids are unique and equal their index", map.props.every((p, i) => p.id === i));

  let visualOut = 0;
  for (const t of PROP_TYPES) {
    const b = axialBounds([...t.shapes, ...t.parts.flatMap((p) => p.shapes)]); // animated parts at rest too
    if (b.radius > t.collision.radius || b.maxY > t.collision.height || b.minY < 0) { visualOut++; console.log(`      ${t.id}: visual r ${b.radius.toFixed(3)} h ${b.maxY.toFixed(3)} vs collision r ${t.collision.radius} h ${t.collision.height}`); }
  }
  check("every prop's visible geometry lies inside its collision cylinder", visualOut === 0);

  const bad: string[] = [];
  for (const p of map.props) {
    const { radius, height } = propType(p.type).collision;
    const own = propColliders.collider(p.id)!;
    let overlaps = 0;
    phys.world.intersectionsWithShape(
      { x: p.pos[0], y: p.pos[1] + height / 2 + 0.01, z: p.pos[2] }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Cylinder(height / 2 - 0.005, radius - 0.005),
      (c) => { if (!c.isSensor()) overlaps++; return true; }, undefined, undefined, own,
    );
    const down = phys.world.castRay(new RAPIER.Ray({ x: p.pos[0], y: p.pos[1] + 0.02, z: p.pos[2] }, { x: 0, y: -1, z: 0 }), 0.05, true, undefined, undefined, own);
    if (overlaps > 0 || !down) bad.push(`#${p.id} ${p.type} (${overlaps} overlaps, ${down ? "supported" : "floating"})`);
  }
  check("props rest on a surface without overlapping walls, furniture or other props", bad.length === 0, bad.length ? bad.join("; ") : `${map.props.length} props`);

  const perArea = map.areas.map((a) => ({ name: a.name, n: map.props.filter((p) => insideRect(a.rect, p.pos[0], p.pos[2]) && (a.name !== "Root cellar" ? p.pos[1] >= 0 : p.pos[1] < 0)).length }));
  check("props are spread across all five areas and the yard", perArea.every((a) => a.n > 0), perArea.map((a) => `${a.name} ${a.n}`).join(", "));
}

// ------------------------------------------------------------ Milestone 6 interactives
console.log("\n--- Interactives: doors, switches, devices");
{
  const ix = map.interactives;
  const ident = { x: 0, y: 0, z: 0, w: 1 };
  // Both leaf states must be clear of walls, furniture and props (the leaf's own colliders excluded).
  const bad: string[] = [];
  ix.doors.forEach((d) => {
    for (const open of [false, true]) {
      const { center, half } = doorLeafBox(d, open);
      let hits = 0;
      phys.world.intersectionsWithShape({ x: center[0], y: center[1] + 0.01, z: center[2] }, ident, new RAPIER.Cuboid(half[0] - 0.01, half[1] - 0.02, half[2] - 0.005),
        (c) => { if (!c.isSensor() && !doorColliders.isDoor(c)) hits++; return true; });
      if (hits > 0) bad.push(`${d.id} ${open ? "open" : "closed"} (${hits})`);
    }
  });
  check("door leaves are clear of walls, furniture and props when open and when closed", bad.length === 0, bad.length ? bad.join(", ") : `${ix.doors.length} doors`);
  // Each door can be reached and seen from both sides.
  const unreachable: string[] = [];
  for (const d of ix.doors) {
    const c = doorCenter(d);
    const [ox, oz] = d.openDir;
    for (const side of [1, -1]) {
      const eye = { x: c[0] + ox * 1.2 * side, y: d.hinge[1] + 1.6, z: c[2] + oz * 1.2 * side };
      const to = { x: c[0], y: d.hinge[1] + 1.1, z: c[2] };
      const len = Math.hypot(to.x - eye.x, to.y - eye.y, to.z - eye.z);
      const hit = phys.world.castRay(new RAPIER.Ray(eye, { x: (to.x - eye.x) / len, y: (to.y - eye.y) / len, z: (to.z - eye.z) / len }), len - 0.05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS,
        undefined, undefined, undefined, (col) => !doorColliders.isDoor(col));
      if (hit) unreachable.push(`${d.id} side ${side}`);
    }
  }
  check("every door's handle can be seen from both sides", unreachable.length === 0, unreachable.join(", "));
  // Switches and devices: a person fits at the stand spot and sees the panel.
  const sites = [
    ...ix.switches.map((s) => ({ id: s.id, stand: s.stand, point: s.point })),
    ...ix.devices.map((d) => ({ id: d.id, stand: d.stand, point: d.point })),
    // Milestone 8: every machine and prison lock too.
    ...map.round.objectives.map((o) => ({ id: o.id, stand: o.stand, point: o.point })),
    ...map.round.prisons.map((p) => ({ id: `${p.id} lock`, stand: p.lock.stand, point: p.lock.point })),
  ];
  const badSites: string[] = [];
  const capsule = new RAPIER.Capsule(PLAYER_SHAPE.halfHeight - 0.01, PLAYER_SHAPE.radius - 0.01);
  for (const s of sites) {
    let blocked = 0;
    phys.world.intersectionsWithShape({ x: s.stand[0], y: s.stand[1] + PLAYER_CENTER_HEIGHT + 0.05, z: s.stand[2] }, ident, capsule, (c) => { if (!c.isSensor()) blocked++; return true; });
    const eye = { x: s.stand[0], y: s.stand[1] + PLAYER_CENTER_HEIGHT + PLAYER_SHAPE.eyeOffset, z: s.stand[2] };
    const len = Math.hypot(s.point[0] - eye.x, s.point[1] - eye.y, s.point[2] - eye.z);
    const dir = { x: (s.point[0] - eye.x) / len, y: (s.point[1] - eye.y) / len, z: (s.point[2] - eye.z) / len };
    const hit = phys.world.castRay(new RAPIER.Ray(eye, dir), len - 0.05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
    const down = phys.world.castRay(new RAPIER.Ray({ x: s.stand[0], y: s.stand[1] + 0.3, z: s.stand[2] }, { x: 0, y: -1, z: 0 }), 0.6, true);
    if (blocked > 0 || hit || !down) badSites.push(`${s.id} (${blocked ? "blocked " : ""}${hit ? "no line of sight " : ""}${down ? "" : "no floor"})`);
  }
  check("switches, devices, machines and prison locks: a person fits at the spot and sees the panel", badSites.length === 0, badSites.length ? badSites.join(", ") : `${sites.length} sites`);
  // Milestone 8: 7 machines (5 required), 4 prisons whose slots fit a person inside the bars, 2 escape zones on open ground.
  check("seven machines, five required; four prisons; two escape doors", map.round.objectives.length === 7 && BALANCE.objectives.required === 5 && map.round.prisons.length === 4 && map.round.escapes.length === 2);
  const badSlots: string[] = [];
  for (const pr of map.round.prisons) {
    for (const [i, sl] of pr.slots.entries()) {
      let n = 0;
      // The cage collides as one solid box around its bars (captives never move): that box is not an obstacle here.
      const cx = (pr.area.minX + pr.area.maxX) / 2, cz = (pr.area.minZ + pr.area.maxZ) / 2;
      const isCage = (c: RAPIER.Collider) => Math.abs(c.translation().x - cx) < 0.01 && Math.abs(c.translation().z - cz) < 0.01;
      phys.world.intersectionsWithShape({ x: sl[0], y: sl[1] + PLAYER_CENTER_HEIGHT + 0.05, z: sl[2] }, ident, capsule, (c) => { if (!c.isSensor() && !isCage(c)) n++; return true; });
      const floor = phys.world.castRay(new RAPIER.Ray({ x: sl[0], y: sl[1] + 0.3, z: sl[2] }, { x: 0, y: -1, z: 0 }), 0.6, true);
      if (n > 0 || !floor || !insideRect(pr.area, sl[0], sl[2])) badSlots.push(`${pr.id}#${i}`);
    }
  }
  check("prison slots: inside the bars, on a floor, room for a person", badSlots.length === 0, badSlots.join(", "));
  const badZones: string[] = [];
  for (const e of map.round.escapes) {
    const cx = (e.zone.minX + e.zone.maxX) / 2, cz = (e.zone.minZ + e.zone.maxZ) / 2;
    let n = 0;
    phys.world.intersectionsWithShape({ x: cx, y: PLAYER_CENTER_HEIGHT + 0.05, z: cz }, ident, capsule, (c) => { if (!c.isSensor()) n++; return true; });
    if (n > 0 || !insideRect(map.bounds, cx, cz)) badZones.push(e.id);
  }
  check("escape zones: inside the farm, open ground", badZones.length === 0, badZones.join(", "));
  // Interaction spots stay apart: a press-E site never shares reach with an objective or the cage lock.
  const holds = [...map.round.objectives.map((o) => o.stand), ...map.round.prisons.map((p) => p.lock.stand)];
  const press = [...ix.doors.map((d) => doorCenter(d)), ...ix.switches.map((s) => s.stand), ...ix.devices.map((d) => d.stand)];
  const minGap = Math.min(...press.flatMap((p) => holds.map((h) => Math.hypot(p[0] - h[0], p[2] - h[2]) + (Math.abs(p[1] - h[1]) > 1.5 ? 99 : 0))));
  check("door / switch / device spots are away from machines and prison locks", minGap >= 3, `closest ${minGap.toFixed(1)} m`);
  check("light groups: every switch and grouped light names a known group", ix.switches.every((s) => ix.lightGroups.includes(s.group)) && map.lights.every((l) => !l.group || ix.lightGroups.includes(l.group)));
}

console.log(failures === 0 ? "\nAll map checks passed." : `\n${failures} map check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
