/**
 * Soft body separation (BALANCE.bodyPush), offline: real Rapier bodies and the
 * shared movement step, wired the way NiddyRoom wires them (every body moves,
 * then PlayerBodies.separate pushes overlapping pairs apart).
 *
 * Covers: two humans spawned on top of each other move apart, symmetrically; a
 * walker can't walk through someone standing in the open (they are shoved
 * along, the overlap stays small); against a wall the pinned body isn't pushed
 * into it and gives way sideways, so nobody walls off a gap; disguised players, the
 * hunter and decoy-shaped bodies all collide; a prop on the hunter's head isn't
 * pushed off; bodies outside the list aren't touched; and the client's share
 * (addPush / applyPush against a body it draws) matches the server's for the
 * pushed body.
 */
import {
  BALANCE, Button, FARM_MAP, FIXED_DT, HUNTER_FORM, NO_PROP, addPush, applyPush, capPush, copyMoveState, createMoveState, formSpec, initPhysics, propType, pushBodyAt, pushExtent,
  type MoveInput, type MoveState, type PushBody, type Vec3,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
const BP = BALANCE.bodyPush;
/** Open yard: clear ground around here (the head-jump suite uses it too). */
const YARD: Vec3 = [-1, 0, -6];
const IDLE: MoveInput = { buttons: 0, yaw: 0, pitch: 0 };

function world() {
  const bodies = new PlayerBodies();
  const inputs = new Map<string, MoveInput>();
  const ids: string[] = [];
  const settle = (id: string) => { for (let i = 0; i < 10; i++) bodies.step(id, IDLE, FIXED_DT); };
  const add = (id: string, feet: Vec3, opts: { hunter?: boolean; prop?: number } = {}) => {
    bodies.spawn(id, 0);
    if (opts.hunter) bodies.setForm(id, HUNTER_FORM, createMoveState(), 0);
    bodies.placeAt(id, feet, 0);
    settle(id);
    if (opts.prop !== undefined && opts.prop !== NO_PROP) {
      const f = formSpec(FARM_MAP.props, opts.prop);
      bodies.setForm(id, f, createMoveState(feet[0], feet[1] - f.centerToBase + 0.02, feet[2]), 0);
      settle(id);
    }
    ids.push(id);
    return bodies.get(id)!;
  };
  /** One server tick: everyone moves, then the pushes. */
  const step = (only = ids) => {
    for (const id of ids) bodies.step(id, inputs.get(id) ?? IDLE, FIXED_DT);
    return bodies.separate(only);
  };
  const at = (id: string): MoveState => bodies.get(id)!.state;
  const gap = (a: string, b: string) => Math.hypot(at(a).x - at(b).x, at(a).z - at(b).z);
  const reach = (a: string, b: string) => pushExtent(bodies.get(a)!.form).radius + pushExtent(bodies.get(b)!.form).radius;
  return { bodies, inputs, add, step, at, gap, reach };
}

section("Two bodies on the same spot");
{
  const w = world();
  w.add("A", [YARD[0], 0, YARD[2]]);
  w.add("B", [YARD[0] + 0.1, 0, YARD[2]]);
  const a0 = { ...w.at("A") }, b0 = { ...w.at("B") };
  const moved = w.step();
  const da = w.at("A").x - a0.x, db = w.at("B").x - b0.x;
  check("overlapping humans are both pushed, in opposite directions, by the same amount", moved.length === 2 && da < 0 && db > 0 && Math.abs(da + db) < 1e-3 && Math.abs(db) <= BP.maxPerTick + 1e-6,
    `A ${da.toFixed(3)}, B ${db.toFixed(3)}`);
  check("the push moves bodies only, not their velocity", w.at("A").vx === 0 && w.at("B").vx === 0);
  for (let i = 0; i < 60; i++) w.step();
  check("within a second they stand apart (no overlap left)", w.gap("A", "B") >= w.reach("A", "B") - 0.01, `${w.gap("A", "B").toFixed(3)} m, need ${w.reach("A", "B").toFixed(2)}`);
  check("pushing kept them on the ground", Math.abs(w.at("A").y - a0.y) < 0.02 && Math.abs(w.at("B").y - b0.y) < 0.02 && w.at("A").grounded && w.at("B").grounded);
}
{
  const w = world();
  w.add("A", [YARD[0], 0, YARD[2]]);
  w.add("B", [YARD[0], 0, YARD[2]]);
  w.step();
  check("exactly the same centre: still pushed apart (a fixed side for each)", w.gap("A", "B") > 0.05, `${w.gap("A", "B").toFixed(3)} m`);
}
{
  const w = world();
  w.add("A", [YARD[0], 0, YARD[2]]);
  w.add("B", [YARD[0] + 0.1, 0, YARD[2]]);
  const b0 = { ...w.at("B") };
  const moved = w.step(["A"]);
  check("a body that isn't in the list (downed, caged, in the lineup...) is neither pushed nor pushes", moved.length === 0 && w.at("B").x === b0.x);
}

section("Walking into someone");
{
  const w = world();
  w.add("A", [YARD[0] - 2, 0, YARD[2]]);
  w.add("B", [YARD[0], 0, YARD[2]]);
  // Yaw -pi/2 faces +X.
  w.inputs.set("A", { buttons: Button.Forward, yaw: -Math.PI / 2, pitch: 0 });
  const b0 = w.at("B").x;
  let worst = 0, passed = false;
  for (let i = 0; i < 90; i++) {
    w.step();
    worst = Math.max(worst, w.reach("A", "B") - w.gap("A", "B"));
    if (w.at("A").x > w.at("B").x) passed = true;
  }
  check("in the open, a walker can't pass through: they shove the other body along", !passed && w.at("B").x - b0 > 0.5, `B moved ${(w.at("B").x - b0).toFixed(2)} m`);
  check("the overlap while shoving stays small", worst < 0.2, `worst ${worst.toFixed(3)} m of ${w.reach("A", "B").toFixed(2)} m`);
}

section("Against a wall");
{
  // A wall in the yard: the first solid thing east of it.
  const probe = new PlayerBodies();
  const r = probe.phys.world.castRay(new probe.phys.rapier.Ray({ x: YARD[0], y: 1, z: YARD[2] }, { x: 1, y: 0, z: 0 }), 60, true, probe.phys.rapier.QueryFilterFlags.EXCLUDE_SENSORS);
  const wallX = r ? YARD[0] + r.timeOfImpact : NaN;
  probe.dispose();
  check("(setup) found a wall east of the yard", Number.isFinite(wallX), `x ${wallX.toFixed(2)}`);
  const w = world();
  w.add("B", [wallX - 0.4, 0, YARD[2]]);
  w.add("A", [wallX - 2.5, 0, YARD[2]]);
  w.inputs.set("A", { buttons: Button.Forward, yaw: -Math.PI / 2, pitch: 0 });
  let deepest = -Infinity;
  for (let i = 0; i < 240; i++) {
    w.step();
    deepest = Math.max(deepest, w.at("B").x + pushExtent(w.bodies.get("B")!.form).radius);
  }
  check("the pinned body is never pushed into the wall", deepest <= wallX + 0.01, `edge ${deepest.toFixed(3)} vs wall ${wallX.toFixed(3)}`);
  const aEdge = w.at("A").x + pushExtent(w.bodies.get("A")!.form).radius;
  check("soft, not a wall of bodies: the walker still gets to the wall (the pinned body slides aside)", aEdge > wallX - 0.05 && w.gap("A", "B") >= w.reach("A", "B") - 0.02,
    `walker's edge ${aEdge.toFixed(2)}, side by side ${w.gap("A", "B").toFixed(2)} m apart`);
}

section("Who collides");
{
  const bySize = (size: "small" | "medium" | "large") => FARM_MAP.props.find((p) => propType(p.type).size === size)!.id;
  for (const size of ["small", "medium", "large"] as const) {
    const w = world();
    w.add("H", [YARD[0], 0, YARD[2]], { hunter: true });
    w.add("P", [YARD[0] + 0.2, 0, YARD[2]], { prop: bySize(size) });
    for (let i = 0; i < 60; i++) w.step();
    check(`the hunter and a disguised survivor (${size} prop) push apart`, w.gap("H", "P") >= w.reach("H", "P") - 0.01, `${w.gap("H", "P").toFixed(2)} m, need ${w.reach("H", "P").toFixed(2)}`);
  }
  {
    const w = world();
    const id = bySize("medium");
    w.add("P", [YARD[0], 0, YARD[2]], { prop: id });
    // A decoy is a prop body nobody controls (PlayerBodies.spawnForm).
    const f = formSpec(FARM_MAP.props, id);
    const s = w.at("P");
    w.bodies.spawnForm("decoy:1", f, { x: s.x + 0.2, y: s.y, z: s.z }, 0);
    for (let i = 0; i < 30; i++) w.bodies.step("decoy:1", IDLE, FIXED_DT);
    for (let i = 0; i < 60; i++) { w.bodies.step("P", IDLE, FIXED_DT); w.bodies.separate(["P", "decoy:1"]); }
    const d = w.bodies.get("decoy:1")!.state;
    check("a disguised survivor and a decoy push apart like any two props", Math.hypot(d.x - s.x, d.z - s.z) >= 2 * pushExtent(f).radius - 0.01);
  }
}

section("A prop on the hunter's head");
{
  const w = world();
  w.add("H", [YARD[0], 0, YARD[2]], { hunter: true });
  const small = FARM_MAP.props.find((p) => propType(p.type).size === "small")!.id;
  w.add("P", [YARD[0] + 3, 0, YARD[2]], { prop: small });
  const f = formSpec(FARM_MAP.props, small);
  const h = w.at("H");
  const headTop = h.y + pushExtent(HUNTER_FORM).half;
  // Resting just into the crown (closer than the vertical overlap a push needs).
  const s = w.at("P");
  s.x = h.x + 0.1; s.z = h.z; s.y = Math.fround(headTop - (BP.minVerticalOverlap - 0.05) + pushExtent(f).half);
  w.bodies.get("P")!.collider.setTranslation({ x: s.x, y: s.y, z: s.z });
  const moved = w.bodies.separate(["H", "P"]);
  check("a prop over the hunter's crown (head-jump) isn't pushed off, and doesn't push them", moved.length === 0);
}

section("Client prediction: the local share");
{
  // The client predicts only its own body against the other where it draws it; for a body
  // pushed by one other, that is exactly what the server applies to it.
  const w = world();
  w.add("A", [YARD[0], 0, YARD[2]]);
  w.add("B", [YARD[0] + 0.3, 0, YARD[2]]);
  const a = w.bodies.get("A")!, b = w.bodies.get("B")!;
  const local = createMoveState();
  copyMoveState(a.state, local);
  const self: PushBody = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 };
  const other: PushBody = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 };
  pushBodyAt(a.form, local.x, local.y, local.z, self);
  pushBodyAt(b.form, b.state.x, b.state.y, b.state.z, other);
  const acc = { x: 0, z: 0 };
  addPush(self, other, acc);
  capPush(acc);
  w.bodies.separate(["A", "B"]);
  // Apply the client's push to a copy at the pre-push position (the server already moved A).
  const serverA = { ...a.state };
  copyMoveState(local, a.state);
  applyPush(w.bodies.phys, a.collider, a.state, acc.x, acc.z, a.form.params);
  check("the client's predicted push equals the server's for that body", Math.abs(a.state.x - serverA.x) < 1e-6 && Math.abs(a.state.z - serverA.z) < 1e-6,
    `client (${a.state.x.toFixed(4)}, ${a.state.z.toFixed(4)}) vs server (${serverA.x.toFixed(4)}, ${serverA.z.toFixed(4)})`);
}

console.log(failures === 0 ? "\nAll body separation checks passed." : `\n${failures} body separation check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
