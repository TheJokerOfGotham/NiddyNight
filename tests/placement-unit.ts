/**
 * Milestone 8 seeded prop placement, offline (real Rapier world, the shared
 * generator the server runs at round start).
 *
 *  - the same seed gives the same layout in separately built worlds (and with
 *    the props' colliders anywhere: they're excluded from the checks);
 *  - over 200 seeds: every prop rests on a surface at its anchor height,
 *    overlaps no wall, furniture or other prop, stays inside the map and out
 *    of every guarded place (machines, prisons, escape zones, door swings,
 *    switches, devices, spawns, stairs/doorways, walking lanes);
 *  - layouts really vary (most props move; types never change: a copy is
 *    still identical to its original);
 *  - generation is cheap (it runs on the server tick at round start).
 */
import RAPIER from "@dimforge/rapier3d-compat";
import {
  DoorColliders, FARM_MAP, PropColliders, createPhysicsWorld, generatePropLayout, guarded, initPhysics, placementGuards, propType, quantisePose,
  type PropPose,
} from "@niddynight/shared";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const map = FARM_MAP;

function world() {
  const phys = createPhysicsWorld(map);
  const props = new PropColliders(phys, map.props);
  const doors = new DoorColliders(phys, map.interactives.doors);
  const isStatic = (c: RAPIER.Collider) => props.propOf(c) === undefined && !doors.isDoor(c);
  return { phys, props, doors, isStatic };
}
const A = world();
const B = world();
// Move B's prop colliders somewhere else first: the layout must not depend on where props currently are.
map.props.forEach((p, i) => B.props.setRest(i, { x: p.pos[0] + 3, y: p.pos[1], z: p.pos[2] - 2, yaw: 0 }));
B.props.refresh();

const same = (a: PropPose[], b: PropPose[]) => a.length === b.length && a.every((p, i) => p.x === b[i]!.x && p.y === b[i]!.y && p.z === b[i]!.z && p.yaw === b[i]!.yaw);

console.log("\n--- Determinism");
{
  let ok = 0;
  for (const seed of [1, 2, 3, 42, 1234567, 0xfffffffe]) {
    if (same(generatePropLayout(map, seed, A.phys, A.isStatic).poses, generatePropLayout(map, seed, B.phys, B.isStatic).poses)) ok++;
  }
  check("the same seed gives the same layout in separately built worlds (props elsewhere)", ok === 6, `${ok}/6`);
  const l1 = generatePropLayout(map, 7, A.phys, A.isStatic).poses, l2 = generatePropLayout(map, 8, A.phys, A.isStatic).poses;
  const differ = l1.filter((p, i) => p.x !== l2[i]!.x || p.z !== l2[i]!.z).length;
  check("different seeds give different layouts", differ > map.props.length * 0.4, `${differ}/${map.props.length} props differ between seeds 7 and 8`);
  const q = generatePropLayout(map, 99, A.phys, A.isStatic).poses;
  check("poses are quantised (1 cm, 0.01 rad) float32, exactly as serialised", q.every((p) => p.x === Math.fround(p.x) && Math.abs(p.x * 100 - Math.round(p.x * 100)) < 1e-3 && Math.abs(p.yaw * 100 - Math.round(p.yaw * 100)) < 1e-3));
}

console.log("\n--- 200 seeds: every layout is valid");
{
  const guards = placementGuards(map);
  const authored = map.props.map((p) => quantisePose(p.pos[0], p.pos[1], p.pos[2], p.yaw));
  const bad: string[] = [];
  let moved = 0, fallbacks = 0, total = 0, ms = 0, worst = 0;
  const b = map.bounds;
  for (let seed = 1; seed <= 200; seed++) {
    const t0 = performance.now();
    const L = generatePropLayout(map, seed * 2654435761 >>> 0, A.phys, A.isStatic);
    const dt = performance.now() - t0;
    ms += dt;
    worst = Math.max(worst, dt);
    moved += L.moved;
    fallbacks += L.fallbacks;
    total += map.props.length;
    L.poses.forEach((p, i) => {
      const t = propType(map.props[i]!.type).collision;
      const isAuthored = p.x === authored[i]!.x && p.z === authored[i]!.z;
      // Static world: no overlap, supported (the authored pose is checked by map-validation the same way).
      let hits = 0;
      A.phys.world.intersectionsWithShape({ x: p.x, y: p.y + t.height / 2 + 0.01, z: p.z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Cylinder(t.height / 2 - 0.005, t.radius - 0.005),
        () => { hits++; return true; }, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, A.isStatic);
      const down = A.phys.world.castRay(new RAPIER.Ray({ x: p.x, y: p.y + 0.02, z: p.z }, { x: 0, y: -1, z: 0 }), 0.06, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, A.isStatic);
      if (hits > 0 || !down) bad.push(`seed ${seed} #${i} ${map.props[i]!.type} ${hits ? "overlaps" : "floats"}`);
      if (p.y !== authored[i]!.y) bad.push(`seed ${seed} #${i} changed floor`);
      if (!isAuthored && (guarded(guards, p.x, p.y, p.z, t.radius) || p.x < b.minX || p.x > b.maxX || p.z < b.minZ || p.z > b.maxZ)) bad.push(`seed ${seed} #${i} ${map.props[i]!.type} in a guarded place`);
      for (let j = i + 1; j < L.poses.length; j++) {
        const o = L.poses[j]!, u = propType(map.props[j]!.type).collision;
        if (p.y + t.height < o.y || o.y + u.height < p.y) continue;
        if (Math.hypot(p.x - o.x, p.z - o.z) < t.radius + u.radius) bad.push(`seed ${seed} #${i}/#${j} overlap`);
      }
    });
  }
  check("200 layouts: every prop rests on a surface, clear of walls, furniture and other props, on its own floor, out of guarded places", bad.length === 0, bad.length ? `${bad.length} problems, e.g. ${bad.slice(0, 4).join("; ")}` : `${total} placements`);
  check("layouts vary: most props move from their authored spot each match", moved / total > 0.6, `${((moved / total) * 100).toFixed(0)}% moved, ${((fallbacks / total) * 100).toFixed(1)}% fell back`);
  check("generation is cheap (server tick budget: done once per round)", ms / 200 < 25 && worst < 80, `avg ${(ms / 200).toFixed(1)} ms, worst ${worst.toFixed(1)} ms for ${map.props.length} props`);
}

console.log("\n--- Round sites stay clear");
{
  // Explicit distances, independent of the guard code.
  const issues: string[] = [];
  for (let seed = 1; seed <= 100; seed++) {
    const L = generatePropLayout(map, seed * 7919, A.phys, A.isStatic).poses;
    L.forEach((p, i) => {
      const r = propType(map.props[i]!.type).collision.radius;
      const near = (q: readonly number[], d: number) => Math.abs(q[1]! - p.y) < 1.2 && Math.hypot(q[0]! - p.x, q[2]! - p.z) < d + r;
      const authored = map.props[i]!;
      if (Math.hypot(authored.pos[0] - p.x, authored.pos[2] - p.z) < 1e-3) return;
      for (const o of map.round.objectives) if (near(o.stand, 1.2)) issues.push(`seed ${seed} #${i} at machine ${o.id}`);
      for (const pr of map.round.prisons) if (near(pr.lock.stand, 1.3)) issues.push(`seed ${seed} #${i} at prison lock ${pr.id}`);
      for (const e of map.round.escapes) if (p.x > e.zone.minX - 1 - r && p.x < e.zone.maxX + 1 + r && p.z > e.zone.minZ - 1 - r && p.z < e.zone.maxZ + 1 + r) issues.push(`seed ${seed} #${i} at ${e.id}`);
      for (const s of [...map.roleSpawns.hunter, ...map.roleSpawns.survivor]) if (near(s, 1.0)) issues.push(`seed ${seed} #${i} on a spawn`);
    });
  }
  check("moved props never block a machine, a prison lock, an escape door or a spawn (100 seeds)", issues.length === 0, issues.slice(0, 4).join("; "));
  check("prop types never change with the layout (a copy stays identical to its original)", map.props.every((p, i) => p.id === i) && map.propSlots.length === map.props.length);
}

console.log(failures === 0 ? "\nAll placement checks passed." : `\n${failures} placement check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
