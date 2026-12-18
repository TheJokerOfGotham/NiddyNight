/**
 * Prop transformation unit tests (no server, no browser):  npm run test:props
 *
 * Exercises the server's PropSystem and PlayerBodies directly, in the real
 * farm world (map + every prop's resting collider), plus small purpose-built
 * maps for edge cases. Covers: transform validation (range, line of sight,
 * occupancy, invalid ids, cooldown, simultaneous claims), the return-to-normal
 * lifecycle (safe exit spot, no space, mid-air, someone in the way, forced
 * release), where a copy appears (beside its original: open ground, blocked
 * sides, tight rooms, simultaneous transforms, every prop on the farm),
 * ownership invariants, and prop movement (speeds by size,
 * collision dimensions, doors, under-table gaps, walls, stairs, determinism).
 */
import {
  CELLAR, FARM_MAP, FIXED_DT, HOUSE, HUMAN_FORM, NO_PROP, PLAYER_SHAPE, PROP_RULES, PROP_TYPES, Button,
  createFormCollider, createMoveState, createPhysicsWorld, findCopySpot, formFitsAt, formSpec, generatePropLayout, initPhysics, propType, viewOrigin,
  stepMovement, PropColliders, type MapDefinition, type MapShape, type MoveInput, type MoveState,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { PropSystem } from "../server/src/systems/PropSystem.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
const idOf = (type: string, near: [number, number]) =>
  FARM_MAP.props.filter((p) => p.type === type).sort((a, b) => Math.hypot(a.pos[0] - near[0], a.pos[2] - near[1]) - Math.hypot(b.pos[0] - near[0], b.pos[2] - near[1]))[0]!.id;

// ------------------------------------------------------------------ helpers
let tick = 1000;
function world(map: MapDefinition = FARM_MAP) {
  const bodies = new PlayerBodies(map);
  const props = new PropSystem(bodies);
  return { bodies, props, map };
}
type W = ReturnType<typeof world>;
/** Adds a human standing at (x, feetY, z). */
function human(w: W, id: string, x: number, feetY: number, z: number) {
  w.bodies.spawn(id, 0);
  const b = w.bodies.get(id)!;
  Object.assign(b.state, createMoveState(Math.fround(x), Math.fround(feetY - HUMAN_FORM.centerToBase + PLAYER_SHAPE.skin), Math.fround(z)));
  b.collider.setTranslation(b.state);
  for (let i = 0; i < 10; i++) w.bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
  return b;
}
/** View direction that puts the centre of a prop under the crosshair (eye or third-person camera). */
function aim(w: W, id: string, prop: number): MoveInput {
  const b = w.bodies.get(id)!;
  const rec = w.props.records[prop]!;
  const h = propType(w.map.props[prop]!.type).collision.height;
  let yaw = 0, pitch = 0;
  let from = { x: b.state.x, y: b.state.y + b.form.centerToEye, z: b.state.z };
  for (let i = 0; i < 4; i++) {
    const dx = rec.pose.x - from.x, dy = rec.pose.y + h / 2 - from.y, dz = rec.pose.z - from.z;
    yaw = Math.atan2(-dx, -dz);
    pitch = Math.atan2(dy, Math.hypot(dx, dz));
    from = viewOrigin(w.bodies.phys, b.form, b.state, yaw, pitch).camera;
  }
  return { buttons: 0, yaw, pitch };
}
function idle(w: W, id: string, ticks: number, input: MoveInput = { buttons: 0, yaw: 0, pitch: 0 }) {
  for (let i = 0; i < ticks; i++) { w.bodies.step(id, input, FIXED_DT); tick++; }
}
const invariants = (w: W) => w.props.checkInvariants();

// ------------------------------------------------------------------ catalogue
section("Catalogue and forms");
{
  const fields = PROP_TYPES.every((t) => t.id && t.name && t.shapes.length > 0 && t.scale > 0 && t.collision.radius > 0 && t.collision.height > 0 &&
    t.movement.walkSpeed > 0 && t.rotation.axis === "yaw" && typeof t.transformable === "boolean" && t.material.shading === "flat-vertex-color");
  check("every prop type defines id, name, geometry, material, scale, collision, movement, rotation and eligibility", fields);
  const homes = new Set(PROP_TYPES.map((t) => t.home));
  check("catalogue covers farmhouse, barn and outdoor props", homes.size === 3, [...homes].join(", "));
  const sizes = { small: 0, medium: 0, large: 0 } as Record<string, number>;
  PROP_TYPES.forEach((t) => sizes[t.size]!++);
  check("small, medium and large props all exist", sizes.small! > 0 && sizes.medium! > 0 && sizes.large! > 0, JSON.stringify(sizes));
  let eyeOk = true;
  for (const p of FARM_MAP.props) {
    const f = formSpec(FARM_MAP.props, p.id);
    const top = f.shape.halfHeight; // collider top relative to centre
    const visualTop = f.centerToBase + f.type!.collision.height;
    if (!(f.centerToEye > visualTop && f.centerToEye < top - 0.04)) eyeOk = false;
  }
  check("the camera's pivot sits above the prop's top but inside the player's own collider", eyeOk);
}

// ------------------------------------------------------------------ transform validation
section("Transform validation");
{
  const w = world();
  const chair = idOf("chair", [-12.4, 5.5]); // kitchen chair
  human(w, "A", -13.6, HOUSE.floorY, 7.3);
  const r = w.props.transform("A", chair, aim(w, "A", chair), tick);
  const a = w.bodies.get("A")!;
  const rec = w.props.records[chair]!;
  check("valid transformation succeeds", r.ok && r.changed, JSON.stringify(r));
  const r0 = propType("chair").collision.radius;
  const apart = Math.hypot(a.state.x - rec.pose.x, a.state.z - rec.pose.z);
  check("the copy appears beside the original (not on it), with its orientation, on the same floor",
    a.form.prop === chair && apart >= 2 * r0 + PROP_RULES.copyGap - 1e-4 && apart <= 2 * r0 + PROP_RULES.copyGap + 0.6 + 1e-4 &&
    a.state.heading === rec.pose.yaw && Math.abs(a.state.y + a.form.centerToBase - rec.pose.y) < 0.01 && formFitsAt(w.bodies.phys, a.form, a.state.x, a.state.y, a.state.z),
    `copy at (${a.state.x.toFixed(3)}, ${a.state.z.toFixed(3)}), original at (${rec.pose.x.toFixed(3)}, ${rec.pose.z.toFixed(3)}), ${apart.toFixed(2)} m apart (touching at ${(2 * r0).toFixed(2)})`);
  check("the original stays where it is, solid, and is marked as copied", rec.owner === "A" && invariants(w) === null, invariants(w) ?? "");
  // The original is as solid to its own copy as to anyone: walking straight at it stops at contact.
  let nearest = Infinity;
  for (let i = 0; i < 90; i++) {
    w.bodies.step("A", { buttons: Button.Forward, yaw: Math.atan2(-(rec.pose.x - a.state.x), -(rec.pose.z - a.state.z)), pitch: 0 }, FIXED_DT);
    nearest = Math.min(nearest, Math.hypot(a.state.x - rec.pose.x, a.state.z - rec.pose.z));
  }
  // A chair collides as a box, so it can come closer than the circles around two chairs; never through each other.
  const chairBox = propType("chair").collision.box!;
  const contact = 2 * Math.min(chairBox.hx, chairBox.hz);
  check("the copy can't walk into its own original", nearest > contact - 0.03 && invariants(w) === null, `closest approach ${nearest.toFixed(2)} m (box contact ${contact.toFixed(2)} m)`);
  // Everyone else still collides with the original.
  human(w, "Z", rec.pose.x + 1.5, HOUSE.floorY, rec.pose.z);
  const z = w.bodies.get("Z")!.state;
  let closest = Infinity;
  for (let i = 0; i < 90; i++) {
    w.bodies.step("Z", { buttons: Button.Forward, yaw: Math.PI / 2, pitch: 0 }, FIXED_DT);
    closest = Math.min(closest, Math.hypot(z.x - rec.pose.x, z.z - rec.pose.z));
  }
  const minGap = Math.min(chairBox.hx, chairBox.hz) + PLAYER_SHAPE.radius;
  check("the original still blocks other players", closest > minGap - 0.03, `closest approach ${closest.toFixed(2)} m (box + player ${minGap.toFixed(2)} m)`);

  const w2 = world();
  human(w2, "B", -13.6, HOUSE.floorY, 7.3);
  const look = aim(w2, "B", chair);
  check("invalid target id rejected", (w2.props.transform("B", 9999, look, tick) as { code?: string }).code === "invalid");
  check("negative target id rejected", (w2.props.transform("B", -1, look, tick) as { code?: string }).code === "invalid");
  const lookAway = { ...look, yaw: look.yaw + Math.PI };
  check("target not under the crosshair rejected", (w2.props.transform("B", chair, lookAway, tick) as { code?: string }).code === "not_visible");

  // Out of range: the yard drum from 6.2 m away with a clear view, then from 3.8 m.
  const far = world();
  const drumId = idOf("drum", [-6.5, 3]);
  human(far, "E", -6.5, 0, 3 - 6.2);
  const rf = far.props.transform("E", drumId, aim(far, "E", drumId), tick);
  check("target beyond transformation range rejected", !rf.ok && rf.code === "out_of_range", JSON.stringify(rf));
  const near = world();
  human(near, "E", -6.5, 0, 3 - 3.8);
  const rn = near.props.transform("E", drumId, aim(near, "E", drumId), tick);
  check("same target within range accepted", rn.ok, JSON.stringify(rn));

  // Obstructed: bathroom bucket seen from outside the back wall (no window there).
  const ob = world();
  const bucket = idOf("bucket", [-9.2, 15.4]);
  human(ob, "F", -9.2, 0, 17.4);
  const ro = ob.props.transform("F", bucket, aim(ob, "F", bucket), tick);
  check("target behind a wall rejected (line of sight)", !ro.ok && ro.code === "not_visible", JSON.stringify(ro));

}

section("Ownership: occupied, simultaneous, repeated, switching");
{
  const w = world();
  const drum = idOf("drum", [33.5, -24.5]);
  human(w, "A", 31.5, 0, -24.0);
  human(w, "B", 35.5, 0, -23.0);
  const la = aim(w, "A", drum), lb = aim(w, "B", drum);
  // Same tick, both clicked: the room processes players one after another.
  const ra = w.props.transform("A", drum, la, tick);
  const rb = w.props.transform("B", drum, lb, tick);
  check("simultaneous requests for one prop: exactly one copy", ra.ok && !rb.ok && w.props.records[drum]!.owner === "A", `A ${JSON.stringify(ra)}, B ${JSON.stringify(rb)}`);
  check("loser is told the prop is taken and stays human", !rb.ok && rb.code === "taken" && w.bodies.get("B")!.form.prop === NO_PROP);

  // Repeated clicks on the same prop (e.g. rapid double click) do nothing.
  const again = w.props.transform("A", drum, aim(w, "A", drum), tick + 1);
  check("repeated request for the prop you already copy is a no-op", again.ok && !again.changed);
  // Rapid switch to another prop inside the cooldown is refused.
  const other = idOf("drum", [34.4, -25.0]);
  const quick = w.props.transform("A", other, aim(w, "A", other), tick + 2);
  check("rapid second transformation refused by cooldown", !quick.ok && quick.code === "cooldown");
  let dup = 0;
  for (let i = 0; i < 20; i++) if (w.props.transform("B", drum, lb, tick + i).ok) dup++;
  check("duplicate requests never create a second copy", dup === 0 && invariants(w) === null, invariants(w) ?? "");
  // After the cooldown, switch from third person to another prop: the old copy simply ends.
  tick += PROP_RULES.cooldownTicks;
  const third = idOf("drum", [33.7, -25.5]); // (the first drum stands between A and `other`)
  const sw = w.props.transform("A", third, aim(w, "A", third), tick);
  check("switching props (aimed from the third-person camera) ends the previous copy", sw.ok && w.props.records[drum]!.owner === null && w.props.records[third]!.owner === "A" && w.bodies.get("A")!.form.prop === third && invariants(w) === null, JSON.stringify(sw));
  check("the previous original is free again", w.props.transform("B", drum, aim(w, "B", drum), tick).ok);
}

// ------------------------------------------------------------------ where a copy appears
section("Where a copy appears (beside its original)");
{
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number): MapShape => ({ kind: "box", pos: [x, y, z], size: [sx, sy, sz], color: 0 });
  /** A flat 40 × 40 m test yard (no doors) with the given props and extra shapes. */
  const yard = (props: MapDefinition["props"], shapes: MapShape[] = []): MapDefinition => ({
    ...FARM_MAP, name: "copy-yard", shapes: [box(0, -0.5, 0, 40, 1, 40), ...shapes], props, spawnPoints: [[0, 0, 15]],
    interactives: { ...FARM_MAP.interactives, doors: [] },
  });
  const radiusOf = (w: W, id: number) => propType(w.map.props[id]!.type).collision.radius;
  /** Everything a valid spawn must satisfy; returns a description of the first problem, or null. */
  const spawnProblem = (w: W, pid: string, prop: number): string | null => {
    const b = w.bodies.get(pid)!, rec = w.props.records[prop]!, r = radiusOf(w, prop);
    const apart = Math.hypot(b.state.x - rec.pose.x, b.state.z - rec.pose.z);
    if (b.form.prop !== prop) return "not transformed";
    if (apart < 2 * r + PROP_RULES.copyGap - 1e-4) return `overlaps / touches its original (${apart.toFixed(3)} m apart)`;
    if (b.state.heading !== rec.pose.yaw) return "orientation differs from the original";
    if (!formFitsAt(w.bodies.phys, b.form, b.state.x, b.state.y, b.state.z)) return "collider overlaps the world";
    for (const [oid, o] of w.bodies.entries()) {
      if (oid === pid) continue;
      const gap = Math.hypot(o.state.x - b.state.x, o.state.z - b.state.z);
      if (gap < r + (o.form.shape.radius) - 1e-4) return `overlaps player ${oid} (${gap.toFixed(2)} m)`;
    }
    if (invariants(w) !== null) return invariants(w);
    return null;
  };
  /** Pose of the original before / after: never moved. */
  const poseKey = (w: W, id: number) => JSON.stringify(w.props.records[id]!.pose);

  // 1. Open ground, one prop per size: on the original's own side (perpendicular to its front), the side
  //    facing the player, touching distance + gap, resting exactly on the ground, same orientation.
  for (const [type, yaw] of [["bucket", 0.4], ["barrel", 1.1], ["hay_bale", -0.7]] as const) {
    const w = world(yard([{ id: 0, type, pos: [0, 0, 0], yaw }]));
    const before = poseKey(w, 0);
    human(w, "A", 1.2, 0, 2.6);
    const res = w.props.transform("A", 0, aim(w, "A", 0), tick);
    const a = w.bodies.get("A")!.state, rec = w.props.records[0]!, r = radiusOf(w, 0);
    const dx = a.x - rec.pose.x, dz = a.z - rec.pose.z, d = Math.hypot(dx, dz);
    const front = { x: Math.sin(rec.pose.yaw), z: Math.cos(rec.pose.yaw) };
    const side = Math.abs((dx * front.x + dz * front.z) / d) < 1e-3; // perpendicular to the front: a side
    const towardPlayer = dx * (1.2 - rec.pose.x) + dz * (2.6 - rec.pose.z) > 0;
    const size = propType(type).size;
    check(`${size} (${type}) in the open: the copy appears beside it, on the side facing the player, ${(PROP_RULES.copyGap * 100).toFixed(0)} cm from touching`,
      res.ok && spawnProblem(w, "A", 0) === null && side && towardPlayer && Math.abs(d - (2 * r + PROP_RULES.copyGap)) < 1e-3,
      `${JSON.stringify(res)} ${spawnProblem(w, "A", 0) ?? ""} ${d.toFixed(3)} m apart (radius ${r.toFixed(2)}), side ${side}, toward player ${towardPlayer}`);
    const baseY = a.y + w.bodies.get("A")!.form.centerToBase;
    idle(w, "A", 30);
    check(`${size}: rests exactly on the ground (no drop, no sinking) and the original never moved`,
      Math.abs(baseY - rec.pose.y) < 1e-5 && Math.abs(a.y + w.bodies.get("A")!.form.centerToBase - rec.pose.y) < 0.01 && a.grounded && poseKey(w, 0) === before,
      `base ${baseY.toFixed(4)} -> ${(a.y + w.bodies.get("A")!.form.centerToBase).toFixed(4)}, original y ${rec.pose.y}`);
  }

  // 2. The preferred side is blocked by a wall: the other side. Both sides blocked (a wall and another
  //    player standing there): a diagonal or the front/back, still valid.
  {
    const r = propType("barrel").collision.radius;
    const wallX = 2 * r + 0.05; // a wall right where the +X side copy would stand
    const w = world(yard([{ id: 0, type: "barrel", pos: [0, 0, 0], yaw: 0 }], [box(wallX + 0.1, 1, 0, 0.2, 2, 6)]));
    human(w, "A", 0.6, 0, 2.6); // nearer the +X side, which the wall blocks
    const res = w.props.transform("A", 0, aim(w, "A", 0), tick);
    const a = w.bodies.get("A")!.state;
    check("preferred side blocked by a wall: the copy appears on the other side", res.ok && spawnProblem(w, "A", 0) === null && a.x < -2 * r && Math.abs(a.z) < 1e-3,
      `${JSON.stringify(res)} ${spawnProblem(w, "A", 0) ?? ""} copy at (${a.x.toFixed(2)}, ${a.z.toFixed(2)})`);

    const w2 = world(yard([{ id: 0, type: "barrel", pos: [0, 0, 0], yaw: 0 }], [box(wallX + 0.1, 1, 0, 0.2, 2, 6)]));
    human(w2, "B", -(2 * r + PROP_RULES.copyGap), 0, 0); // a player standing on the other side spot
    human(w2, "A", 0.6, 0, 2.6);
    const res2 = w2.props.transform("A", 0, aim(w2, "A", 0), tick);
    const a2 = w2.bodies.get("A")!.state;
    const onSide = Math.abs(a2.z) < 1e-3;
    check("both sides blocked (a wall, a player standing there): a diagonal or front/back spot, overlapping nobody", res2.ok && spawnProblem(w2, "A", 0) === null && !onSide,
      `${JSON.stringify(res2)} ${spawnProblem(w2, "A", 0) ?? ""} copy at (${a2.x.toFixed(2)}, ${a2.z.toFixed(2)})`);
  }

  // 3. Tight spaces.
  {
    // A corridor just wider than a crate: never beside it, but along the corridor.
    const r = propType("crate").collision.radius;
    const half = r + 0.15;
    const w = world(yard([{ id: 0, type: "crate", pos: [0, 0, 0], yaw: 0 }], [box(-half - 0.1, 1, 0, 0.2, 2, 12), box(half + 0.1, 1, 0, 0.2, 2, 12)]));
    human(w, "A", 0, 0, 3);
    const res = w.props.transform("A", 0, aim(w, "A", 0), tick);
    const a = w.bodies.get("A")!.state;
    check("narrow corridor: the copy appears along the corridor (toward the player), inside the walls", res.ok && spawnProblem(w, "A", 0) === null && Math.abs(a.x) + r < half && a.z > 2 * r,
      `${JSON.stringify(res)} ${spawnProblem(w, "A", 0) ?? ""} copy at (${a.x.toFixed(2)}, ${a.z.toFixed(2)})`);
  }
  {
    // A bucket in a low pen (seen over its wall) with no room beside it inside: the copy appears where the player stands
    // (outside the pen, never through its wall, never overlapping the original).
    const r = propType("bucket").collision.radius, half = r + 0.12;
    const pen = [box(-half - 0.05, 0.15, 0, 0.1, 0.3, 2 * half + 0.2), box(half + 0.05, 0.15, 0, 0.1, 0.3, 2 * half + 0.2), box(0, 0.15, -half - 0.05, 2 * half + 0.2, 0.3, 0.1), box(0, 0.15, half + 0.05, 2 * half + 0.2, 0.3, 0.1)];
    const w = world(yard([{ id: 0, type: "bucket", pos: [0, 0, 0], yaw: 0 }], pen));
    const pa = human(w, "A", 0, 0, 2.2);
    const stood = { x: pa.state.x, z: pa.state.z };
    const res = w.props.transform("A", 0, aim(w, "A", 0), tick);
    const a = w.bodies.get("A")!.state;
    check("no room beside it (a pen): the copy appears where the player stands instead",
      res.ok && spawnProblem(w, "A", 0) === null && Math.hypot(a.x - stood.x, a.z - stood.z) < 1e-3,
      `${JSON.stringify(res)} ${spawnProblem(w, "A", 0) ?? ""} copy at (${a.x.toFixed(2)}, ${a.z.toFixed(2)}), player stood at (${stood.x.toFixed(2)}, ${stood.z.toFixed(2)})`);

    // ...and if someone else stands right there too, it is refused: nothing changes, nobody overlaps.
    const w2 = world(yard([{ id: 0, type: "bucket", pos: [0, 0, 0], yaw: 0 }], pen));
    human(w2, "B", 0, 0, 2.2);
    human(w2, "A", 0, 0, 2.2);
    const before = { ...w2.bodies.get("A")!.state };
    const res2 = w2.props.transform("A", 0, aim(w2, "A", 0), tick);
    const a2 = w2.bodies.get("A")!;
    check("no valid spot anywhere: the transformation is refused (no_room) and nothing changes",
      !res2.ok && res2.code === "no_room" && a2.form === HUMAN_FORM && a2.state.x === before.x && a2.state.z === before.z && w2.props.records[0]!.owner === null && invariants(w2) === null,
      JSON.stringify(res2));
  }
  {
    // Indoors on the farm: the kitchen chair (table, walls and other chairs around it) and the kitchen bucket.
    for (const [type, near, from] of [["chair", [-12.4, 5.5], [-13.6, 7.3]], ["bucket", [-8.65, 4.65], [-9.9, 5.2]]] as const) {
      const w = world();
      const id = idOf(type, near as [number, number]);
      human(w, "A", from[0], HOUSE.floorY, from[1]);
      const res = w.props.transform("A", id, aim(w, "A", id), tick);
      const a = w.bodies.get("A")!.state;
      check(`farmhouse kitchen ${type}: a valid spot beside it, on the floor`, res.ok && spawnProblem(w, "A", id) === null && Math.abs(a.y + w.bodies.get("A")!.form.centerToBase - HOUSE.floorY) < 0.01,
        `${JSON.stringify(res)} ${spawnProblem(w, "A", id) ?? ""} copy at (${a.x.toFixed(2)}, ${a.z.toFixed(2)})`);
    }
  }

  // 4. Simultaneous transformations in one tick into neighbouring props, and one with a player in the way.
  {
    const w = world(yard([
      { id: 0, type: "drum", pos: [0, 0, 0], yaw: 0 }, { id: 1, type: "drum", pos: [1.3, 0, 0], yaw: 0 },
      { id: 2, type: "tire", pos: [-2.6, 0, 0.2], yaw: 0.3 },
    ]));
    human(w, "A", 0.2, 0, 2.6);
    human(w, "B", 1.1, 0, 2.6);
    human(w, "C", -2.3, 0, 2.9);
    // A and B, same tick (the room handles them one after another): B's preferred spot is A's new copy.
    const ra = w.props.transform("A", 0, aim(w, "A", 0), tick);
    const rb = w.props.transform("B", 1, aim(w, "B", 1), tick);
    const rc = w.props.transform("C", 2, aim(w, "C", 2), tick);
    const problems = ([["A", 0], ["B", 1], ["C", 2]] as const).map(([p, id]) => spawnProblem(w, p, id)).filter(Boolean);
    const pa = w.bodies.get("A")!.state, pb = w.bodies.get("B")!.state, pc = w.bodies.get("C")!.state;
    const ab = Math.hypot(pa.x - pb.x, pa.z - pb.z), rD = propType("drum").collision.radius;
    let originalsClear = true;
    for (const p of [pa, pb, pc]) for (const id of [0, 1, 2]) {
      const rec = w.props.records[id]!, need = propType(w.map.props[id]!.type).collision.radius;
      const me = p === pc ? propType("tire").collision.radius : rD;
      if (Math.hypot(p.x - rec.pose.x, p.z - rec.pose.z) < me + need - 1e-4) originalsClear = false;
    }
    check("three transformations in one tick: all succeed, each copy beside its own original", ra.ok && rb.ok && rc.ok && problems.length === 0, `${JSON.stringify([ra, rb, rc])} ${problems.join("; ")}`);
    check("...and no copy overlaps another copy or any original", ab >= 2 * rD - 1e-4 && originalsClear, `A–B ${ab.toFixed(2)} m (radii ${(2 * rD).toFixed(2)})`);
    idle(w, "A", 1); idle(w, "B", 1); idle(w, "C", 1);
    check("...and every original stays exactly where it was", [0, 1, 2].every((id) => {
      const p = w.map.props[id]!, rec = w.props.records[id]!;
      return rec.pose.x === Math.fround(p.pos[0]) && rec.pose.z === Math.fround(p.pos[2]) && rec.pose.y === Math.fround(p.pos[1]);
    }) && invariants(w) === null, invariants(w) ?? "");
  }

  // 5. Every prop on the farm, in the authored layout and two seeded ones: where a beside-spot exists it is
  //    valid (fits, clear of the original and the map bounds, on the original's level); report the coverage.
  {
    const w = world();
    const isStatic = (c: Parameters<typeof w.bodies.props.propOf>[0]) => w.bodies.props.propOf(c) === undefined && !w.bodies.doors.isDoor(c);
    const bySize: Record<string, [number, number]> = { small: [0, 0], medium: [0, 0], large: [0, 0] };
    let bad = "";
    for (const seed of [0, 2024, 31337]) {
      if (seed) w.props.applyLayout(generatePropLayout(FARM_MAP, seed, w.bodies.phys, isStatic).poses);
      for (const p of FARM_MAP.props) {
        const f = formSpec(FARM_MAP.props, p.id), rec = w.props.records[p.id]!, r = f.shape.radius, size = propType(p.type).size;
        const s = findCopySpot(w.bodies.phys, f, rec.pose, { x: rec.pose.x + 2, z: rec.pose.z + 2 }, FARM_MAP.bounds, [],
          w.bodies.props.collider(p.id), (c) => w.bodies.props.propOf(c) !== undefined);
        bySize[size]![1]++;
        if (!s) continue;
        bySize[size]![0]++;
        const apart = Math.hypot(s.x - rec.pose.x, s.z - rec.pose.z), baseY = s.y + f.centerToBase;
        if (!bad && (apart < 2 * r + PROP_RULES.copyGap - 1e-4 || !formFitsAt(w.bodies.phys, f, s.x, s.y, s.z) || Math.abs(baseY - rec.pose.y) > PROP_RULES.copyMaxStep ||
          s.x - r < FARM_MAP.bounds.minX || s.x + r > FARM_MAP.bounds.maxX || s.z - r < FARM_MAP.bounds.minZ || s.z + r > FARM_MAP.bounds.maxZ)) bad = `${p.type} #${p.id} (seed ${seed})`;
      }
    }
    const found = Object.values(bySize).reduce((n, [a]) => n + a, 0), total = Object.values(bySize).reduce((n, [, b]) => n + b, 0);
    check("every prop on the farm (3 layouts): each spot found is valid", bad === "", bad);
    check("a spot beside the original exists for at least 90% of farm props of every size (the rest use the fallback)",
      Object.values(bySize).every(([a, b]) => a >= 0.9 * b), Object.entries(bySize).map(([k, [a, b]]) => `${k} ${a}/${b}`).join(", ") + `, all ${found}/${total}`);
  }
}

// ------------------------------------------------------------------ return to normal
section("Return to normal form");
{
  const w = world();
  const barrel = idOf("barrel", [13.4, 5.2]); // outside the barn's south wall
  human(w, "A", 13.4, 0, 7.5);
  const t = w.props.transform("A", barrel, aim(w, "A", barrel), tick);
  check("transform into the barrel", t.ok);
  // Roll the copy 1.5 m east, then wait out the cooldown.
  idle(w, "A", 60, { buttons: Button.Forward, yaw: -Math.PI / 2, pitch: 0 });
  idle(w, "A", 30);
  const a = w.bodies.get("A")!;
  const base = { x: a.state.x, y: a.state.y + a.form.centerToBase, z: a.state.z };
  const r = w.props.revert("A", { buttons: Button.Revert, yaw: Math.PI, pitch: 0 }, tick);
  const rec = w.props.records[barrel]!;
  check("return to normal succeeds", r.ok && r.changed && a.form === HUMAN_FORM, JSON.stringify(r));
  check("the copy is gone: the player stands where it was", rec.owner === null && Math.hypot(a.state.x - base.x, a.state.z - base.z) < 1e-4,
    `player at (${a.state.x.toFixed(2)}, ${a.state.z.toFixed(2)}), copy was at (${base.x.toFixed(2)}, ${base.z.toFixed(2)})`);
  check("the original barrel never moved", invariants(w) === null && Math.hypot(rec.pose.x - 13.4, rec.pose.z - 5.2) < 1e-5, invariants(w) ?? "");
  check("player is clear of walls, furniture and props", formFitsAt(w.bodies.phys, HUMAN_FORM, a.state.x, a.state.y, a.state.z));
  idle(w, "A", 30);
  check("player lands on the ground", a.state.grounded && Math.abs(a.state.y + HUMAN_FORM.centerToBase) < 0.05, `y ${a.state.y.toFixed(3)}`);
}
{
  // Under the kitchen table a small copy fits but a standing human doesn't: they stand up beside it.
  const w = world();
  const bucket = idOf("bucket", [-8.65, 4.65]);
  human(w, "A", -9.9, HOUSE.floorY, 5.2);
  check("transform into the kitchen bucket", w.props.transform("A", bucket, aim(w, "A", bucket), tick).ok);
  const a = w.bodies.get("A")!;
  for (const [x, z] of [[-11.75, 5.0], [-11.75, 6.4]] as const) {
    for (let i = 0; i < 240 && Math.hypot(x - a.state.x, z - a.state.z) > 0.1; i++) w.bodies.step("A", { buttons: Button.Forward, yaw: Math.atan2(-(x - a.state.x), -(z - a.state.z)), pitch: 0 }, FIXED_DT);
  }
  idle(w, "A", 40);
  const under = { x: a.state.x, z: a.state.z };
  const r = w.props.revert("A", { buttons: Button.Revert, yaw: Math.PI, pitch: 0 }, tick);
  const clearOfTable = a.state.z < 5.95 - PLAYER_SHAPE.radius + 0.01 || a.state.z > 6.85 + PLAYER_SHAPE.radius - 0.01 || a.state.x > -11.3 + PLAYER_SHAPE.radius - 0.01;
  check("no room to stand up here: the player appears at the nearest spot that fits", r.ok && clearOfTable && formFitsAt(w.bodies.phys, HUMAN_FORM, a.state.x, a.state.y, a.state.z),
    `under the table at (${under.x.toFixed(2)}, ${under.z.toFixed(2)}) -> stood up at (${a.state.x.toFixed(2)}, ${a.state.z.toFixed(2)})`);
}
{
  // A box too small for a standing player anywhere: return to normal is refused, nothing changes.
  const box = (x: number, y: number, z: number, sx: number, sy: number, sz: number): MapShape => ({ kind: "box", pos: [x, y, z], size: [sx, sy, sz], color: 0 });
  const tiny: MapDefinition = {
    ...FARM_MAP, name: "tiny", shapes: [
      box(0, -0.5, 0, 20, 1, 20), // ground
      box(0, 0.7, -0.75, 1.5, 1.4, 0.1), box(0, 0.7, 0.75, 1.5, 1.4, 0.1), box(-0.75, 0.7, 0, 0.1, 1.4, 1.5), box(0.75, 0.7, 0, 0.1, 1.4, 1.5), // walls
      box(0, 1.45, 0, 1.6, 0.1, 1.6), // lid: 1.4 m inside, too low to stand
    ],
    props: [{ id: 0, type: "bucket", pos: [6, 0, 6], yaw: 0 }],
    spawnPoints: [[8, 0, 8]],
  };
  const w = world(tiny);
  // A bucket copy shut inside the box (as if it had slipped in through a gap).
  w.bodies.spawn("A", 0);
  const f = formSpec(tiny.props, 0);
  w.props.records[0]!.owner = "A";
  (w.props as unknown as { owned: Map<string, number> }).owned.set("A", 0);
  w.bodies.setForm("A", f, { ...createMoveState(0, 0 - f.centerToBase, 0), heading: 0 }, tick - 100);
  idle(w, "A", 20);
  const r = w.props.revert("A", { buttons: Button.Revert, yaw: 0, pitch: 0 }, tick);
  check("no safe position anywhere: return to normal refused", !r.ok && r.code === "no_exit", JSON.stringify(r));
  check("refused return leaves the player as the copy (no half state)", w.bodies.get("A")!.form.prop === 0 && w.props.records[0]!.owner === "A" && invariants(w) === null, invariants(w) ?? "");
}
{
  // Mid-jump return: allowed; the human keeps falling and lands.
  const w = world();
  const sack = idOf("sack", [-4.4, -16.2]);
  human(w, "A", -4.4, 0, -13.6);
  check("transform into the sack", w.props.transform("A", sack, aim(w, "A", sack), tick).ok);
  idle(w, "A", 40, { buttons: Button.Forward, yaw: -Math.PI / 2, pitch: 0 }); // off its original first
  idle(w, "A", 20);
  w.bodies.step("A", { buttons: Button.Jump, yaw: 0, pitch: 0 }, FIXED_DT);
  idle(w, "A", 25);
  const airborne = !w.bodies.get("A")!.state.grounded;
  const r = w.props.revert("A", { buttons: Button.Revert, yaw: 0, pitch: 0 }, tick);
  idle(w, "A", 90);
  const a = w.bodies.get("A")!;
  check("returning to normal mid-jump works and the player lands", airborne && r.ok && a.form === HUMAN_FORM && a.state.grounded && Math.abs(a.state.y + HUMAN_FORM.centerToBase) < 0.05, `${JSON.stringify(r)} airborne ${airborne} grounded ${a.state.grounded} y ${a.state.y.toFixed(3)} at (${a.state.x.toFixed(2)}, ${a.state.z.toFixed(2)})`);
}
{
  // Leaving (consented, or after the reconnection window) ends the copy.
  const w = world();
  const tire = idOf("tire", [-9.5, -9.0]);
  human(w, "A", -9.5, 0, -6.5);
  check("transform into the tyre", w.props.transform("A", tire, aim(w, "A", tire), tick).ok);
  idle(w, "A", 50, { buttons: Button.Forward, yaw: Math.PI, pitch: 0 });
  w.props.forceRelease("A", tick);
  w.bodies.despawn("A");
  const rec = w.props.records[tire]!;
  check("disconnect ends the copy and frees the original", rec.owner === null && invariants(w) === null, invariants(w) ?? "");
  human(w, "B", -9.5, 0, -6.5);
  const rb = w.props.transform("B", tire, aim(w, "B", tire), tick);
  check("the original can be copied by someone else", rb.ok, JSON.stringify(rb));
}

// ------------------------------------------------------------------ camera and flips
section("Third-person camera");
{
  const w = world();
  const tire = idOf("tire", [-9.5, -9.0]);
  human(w, "A", -9.5, 0, -6.5);
  w.props.transform("A", tire, aim(w, "A", tire), tick);
  const a = w.bodies.get("A")!;
  const open = viewOrigin(w.bodies.phys, a.form, a.state, Math.PI / 2, -0.3);
  const d = Math.hypot(open.camera.x - open.eye.x, open.camera.y - open.eye.y, open.camera.z - open.eye.z);
  const lifted = Math.hypot(open.camera.x - open.eye.x, open.camera.y - (open.eye.y + PROP_RULES.cameraLift), open.camera.z - open.eye.z);
  check("in the open, the camera sits behind and above the prop at its full distance", Math.abs(lifted - a.form.cameraDistance) < 1e-6 && open.camera.x > open.eye.x && open.camera.y > open.eye.y, `${d.toFixed(2)} m from the prop`);
  // The tyre right against the farmhouse's east wall (outer face x = -7.875), looking away from it.
  w.bodies.setForm("A", a.form, { ...createMoveState(-7.875 + 0.65, 0 - a.form.centerToBase, 8.4) }, tick);
  idle(w, "A", 10);
  const atWall = viewOrigin(w.bodies.phys, a.form, a.state, -Math.PI / 2, -0.2); // looking east: camera would be west, inside the house
  const dw = Math.hypot(atWall.camera.x - atWall.eye.x, atWall.camera.z - atWall.eye.z);
  check("against a wall, the camera is pulled in front of it (never sees through)", atWall.camera.x > -7.875 && dw < a.form.cameraDistance, `prop at x ${a.state.x.toFixed(2)}, camera x ${atWall.camera.x.toFixed(2)} (wall -7.875)`);

}

// ------------------------------------------------------------------ movement
section("Transformed movement");
const phys = createPhysicsWorld(FARM_MAP);
new PropColliders(phys, FARM_MAP.props);
interface Bot { s: MoveState; f: ReturnType<typeof formSpec>; c: ReturnType<typeof createFormCollider> }
function bot(prop: number, x: number, baseY: number, z: number): Bot {
  const f = formSpec(FARM_MAP.props, prop);
  const s = createMoveState(x, baseY - f.centerToBase, z);
  const b = { s, f, c: createFormCollider(phys, f, s.x, s.y, s.z) };
  run(b, 0, 0, 20);
  return b;
}
function run(b: Bot, buttons: number, yaw: number, ticks: number) {
  for (let i = 0; i < ticks; i++) stepMovement(phys, b.c, b.s, { buttons, yaw, pitch: 0 }, FIXED_DT, b.f.params);
}
const firstOf = (type: string) => FARM_MAP.props.find((p) => p.type === type)!.id;
{
  // Open yard, heading south for 2 s.
  const dist: Record<string, number> = {};
  for (const [label, prop] of [["human", NO_PROP], ["small (bucket)", firstOf("bucket")], ["medium (barrel)", firstOf("barrel")], ["large (wheelbarrow)", firstOf("wheelbarrow")]] as const) {
    const b = bot(prop, -1, 0, -9);
    const z0 = b.s.z;
    run(b, Button.Forward | Button.Sprint, Math.PI, 120);
    dist[label] = b.s.z - z0;
  }
  const d = Object.values(dist);
  check("props are slower than humans; larger props are slower", d[0]! > d[1]! && d[1]! > d[2]! && d[2]! > d[3]!, Object.entries(dist).map(([k, v]) => `${k} ${(v / 2).toFixed(2)} m/s`).join(", "));
  // Acceleration: how far in the first 0.25 s.
  const accel: number[] = [];
  for (const prop of [firstOf("bucket"), firstOf("wheelbarrow")]) {
    const b = bot(prop, -1, 0, -9);
    run(b, Button.Forward, Math.PI, 6);
    accel.push(b.s.vz / b.f.params.walkSpeed);
  }
  check("large props accelerate more slowly than small ones", accel[0]! > accel[1]! * 1.5, `share of top speed after 0.1 s: small ${(accel[0]! * 100).toFixed(0)}%, large ${(accel[1]! * 100).toFixed(0)}%`);
  // Turning: rate-limited, smooth, toward the view.
  const b = bot(firstOf("wheelbarrow"), -1, 0, -9);
  const h0 = b.s.heading;
  run(b, Button.Forward, h0 + Math.PI / 2, 12);
  const turned = b.s.heading - h0;
  check("large props turn gradually toward the view direction", turned > 0.3 && turned < 0.6, `${turned.toFixed(2)} rad in 0.2 s (limit ${(propType("wheelbarrow").movement.turnRate * 0.2).toFixed(2)})`);
  const still = bot(firstOf("wheelbarrow"), -1, 0, -9);
  const hs = still.s.heading;
  run(still, 0, hs + 2, 60);
  check("a standing prop does not spin when the player looks around", still.s.heading === hs);
}
{
  // Doors (1.2 m): farmhouse front door from the porch.
  const through = (prop: number) => {
    const b = bot(prop, -19.6, HOUSE.floorY, 2.6);
    run(b, Button.Forward, Math.PI, 150);
    return b.s.z;
  };
  // (A hay bale is a 1.2 x 0.6 m box, so it fits through a 1.2 m door end-first; the round tyre and the wheelbarrow don't.)
  const sizes: Array<[string, number]> = [["large: tyre", firstOf("tire")], ["large: wheelbarrow", firstOf("wheelbarrow")]];
  const stuck = sizes.map(([n, p]) => [n, through(p)] as const);
  check("large props cannot pass the 1.2 m farmhouse door", stuck.every(([, z]) => z < HOUSE.area.minZ), stuck.map(([n, z]) => `${n} stops at z=${z.toFixed(2)}`).join(", "));
  const ok = [["medium: barrel", firstOf("barrel")], ["medium: crate", firstOf("crate")], ["small: bucket", firstOf("bucket")]].map(([n, p]) => [n, through(p as number)] as const);
  check("medium and small props fit through the same door", ok.every(([, z]) => z > HOUSE.area.minZ + 1), ok.map(([n, z]) => `${n} reaches z=${z.toFixed(2)}`).join(", "));
}
{
  // Under the kitchen table (underside at 1.22 m): a bucket fits, a human does not.
  const b = bot(firstOf("bucket"), -11.75, HOUSE.floorY, 5.0);
  run(b, Button.Forward, Math.PI, 90);
  const h = bot(NO_PROP, -11.75, HOUSE.floorY, 5.0);
  run(h, Button.Forward, Math.PI, 90);
  check("small props fit through gaps players can't (under the kitchen table)", b.s.z > 7.0 && h.s.z < 5.95, `bucket reaches z=${b.s.z.toFixed(2)}, human stops at z=${h.s.z.toFixed(2)} (table z 5.95..6.85)`);
}
{
  // Walls: a barrel walking into the barn's east wall from outside.
  const b = bot(firstOf("barrel"), 29, 0, -12);
  run(b, Button.Forward, Math.PI / 2, 240);
  const r = propType("barrel").collision.radius;
  check("props cannot move through walls", b.s.x > 26.15 + r - 0.05 && b.s.x < 26.15 + r + 0.1, `stopped at x=${b.s.x.toFixed(2)} (wall face 26.15 + radius ${r})`);
  // Prop collision radius is what stops it (not the human capsule).
  const s = bot(firstOf("bucket"), 29, 0, -12);
  run(s, Button.Forward, Math.PI / 2, 240);
  check("collision uses the prop's own dimensions", Math.abs((b.s.x - s.s.x) - (r - propType("bucket").collision.radius)) < 0.03, `barrel stops ${(b.s.x - 26.15).toFixed(2)} m from the wall, bucket ${(s.s.x - 26.15).toFixed(2)} m`);
}
{
  // Stairs: cellar stairwell A (1.5 m wide, 12 steps of 0.23 m) down and back up, every size class.
  const rows: string[] = [];
  let all = true;
  const steer = (b: Bot, x: number, z: number) => {
    for (let t = 0; t < 60 * 15 && Math.hypot(x - b.s.x, z - b.s.z) > 0.25; t++) run(b, Button.Forward, Math.atan2(-(x - b.s.x), -(z - b.s.z)), 1);
  };
  for (const [n, p] of [["small", firstOf("bucket")], ["medium", firstOf("barrel")], ["large", firstOf("tire")]] as const) {
    const b = bot(p, -30.25, 0, 6.0);
    steer(b, -30.25, -4.5); // down into room 1
    run(b, 0, 0, 30);
    const down = b.s.y + b.f.centerToBase;
    steer(b, -30.25, 5.5); // back up to the yard
    run(b, 0, 0, 30);
    const up = b.s.y + b.f.centerToBase;
    const ok = Math.abs(down - CELLAR.floorY) < 0.05 && Math.abs(up) < 0.05;
    all &&= ok;
    rows.push(`${n}: down to ${down.toFixed(2)}, back up to ${up.toFixed(2)}`);
  }
  check("props of every size go down and up stairs", all, rows.join("; "));
}
{
  // Determinism: the server and the client replay the same inputs to the same state.
  const inputs = Array.from({ length: 300 }, (_, i) => ({ buttons: [Button.Forward, Button.Forward | Button.Jump, Button.Right, Button.Left][(i >> 5) % 4]!, yaw: Math.sin(i / 25) * 2, pitch: 0 }));
  const sim = () => {
    const b = bot(firstOf("crate"), -1, 0, -9);
    for (const inp of inputs) stepMovement(phys, b.c, b.s, inp, FIXED_DT, b.f.params);
    phys.world.removeCollider(b.c, false);
    return b.s;
  };
  const r1 = sim(), r2 = sim();
  check("transformed movement is deterministic (prediction == server)", JSON.stringify(r1) === JSON.stringify(r2), `(${r1.x.toFixed(3)}, ${r1.y.toFixed(3)}, ${r1.z.toFixed(3)}) heading ${r1.heading.toFixed(3)}`);
}

console.log(failures === 0 ? "\nAll prop checks passed." : `\n${failures} prop check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
