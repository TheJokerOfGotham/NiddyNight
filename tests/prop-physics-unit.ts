/**
 * Prop movement, toppling, rolling and the prop / human health rules:
 *   npm run test:prop-physics
 *
 * Movement runs the shared step on the synthetic test level (flat ground, a
 * 17° ramp, a wall at known coordinates); the health rules run the server's
 * HealthRules and PropSystem on the real farm.
 */
import RAPIER from "@dimforge/rapier3d-compat";
import {
  BALANCE, FARM_MAP, FIXED_DT, HOUSE, HUMAN_FORM, HUNTER_FORM, PLAYER_CENTER_HEIGHT, PLAYER_SHAPE, POSE, PROP_TYPES, ROLLING, TIPPING, Button, applyTipImpulse, createFormCollider,
  createMoveState, createPhysicsWorld, formSpec, initPhysics, posedCollider, propType, stepMovement, viewOrigin,
  type FormSpec, type MapDefinition, type MoveInput, type MoveState, type PropInstance,
} from "@niddynight/shared";
import { TEST_LEVEL } from "./fixtures/testLevel.js";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { HeadJumpSystem } from "../server/src/systems/HeadJumpSystem.js";
import { PropSystem } from "../server/src/systems/PropSystem.js";
import { HealthRules, propHealthMax, takeDamage, type HealthPlayer } from "../server/src/systems/HealthSystem.js";

await initPhysics();
const phys = createPhysicsWorld(TEST_LEVEL);
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);

const PROPS: PropInstance[] = PROP_TYPES.map((t, i) => ({ id: i, type: t.id, pos: [0, 0, 0], yaw: 0 }));
const form = (id: string): FormSpec => formSpec(PROPS, PROPS.findIndex((p) => p.type === id));
const deg = (s: MoveState) => (Math.hypot(s.tiltX, s.tiltZ) * 180) / Math.PI;
const speed = (s: MoveState) => Math.hypot(s.vx, s.vz);
/** yaw 0 faces -Z, PI faces +Z, -PI/2 faces +X. */
const input = (buttons: number, yaw = Math.PI): MoveInput => ({ buttons, yaw, pitch: 0 });
const IDLE = input(0);

/** A prop body on the test level with its own controlled collider (kept across steps, like a real body). */
class Body {
  readonly c: RAPIER.Collider;
  constructor(readonly f: FormSpec, readonly s: MoveState) {
    this.c = createFormCollider(phys, f, s.x, s.y, s.z);
  }
  static at(id: string, x: number, baseY: number, z: number): Body {
    const f = form(id);
    const b = new Body(f, createMoveState(x, baseY - f.centerToBase + PLAYER_SHAPE.skin, z));
    b.run(IDLE, 15);
    return b;
  }
  run(inp: MoveInput, ticks: number, each?: (s: MoveState) => void): this {
    for (let i = 0; i < ticks; i++) {
      stepMovement(phys, this.c, this.s, inp, FIXED_DT, this.f.params);
      each?.(this.s);
    }
    return this;
  }
  /** Base of the body (on the ground when resting, in every pose). */
  get base(): number { return this.s.y + this.f.centerToBase; }
  /** Lowest point of the lying cylinder (pose LYING). */
  get lyingBottom(): number { const p = this.f.params.pose!; return this.s.y + posedCollider(p, this.s)!.offset.y - p.radius; }
  dispose(): void { phys.world.removeCollider(this.c, false); }
}

/** Running jump along +Z: run up, jump, keep going, stop. Returns the peak tilt and whether it ever left UPRIGHT. */
function runningJump(id: string) {
  const b = Body.at(id, 0, 0, 3);
  let peak = 0, toppled = false;
  const track = (s: MoveState) => { peak = Math.max(peak, deg(s)); if (s.pose !== POSE.upright) toppled = true; };
  b.run(input(Button.Forward), 50, track).run(input(Button.Forward | Button.Jump), 1, track).run(input(Button.Forward), 60, track).run(IDLE, 240, track);
  b.dispose();
  return { peak, toppled, final: deg(b.s), pose: b.s.pose };
}

/** Running jump knocked forward (along the motion) `at` ticks into the flight, then left alone. */
function knockedJump(id: string, at: number, strength: number) {
  const b = Body.at(id, 0, 0, 3);
  let toppled = false, lay = 0, minBottom = Infinity, minBase = Infinity;
  b.run(input(Button.Forward), 50).run(input(Button.Forward | Button.Jump), 1).run(input(Button.Forward), at);
  applyTipImpulse(b.s, b.f.params.tip!, 0, 1, strength);
  b.run(input(Button.Forward), 60 - at, (s) => { if (s.pose !== POSE.upright) toppled = true; });
  const states: number[] = [];
  b.run(IDLE, 600, (s) => {
    if (s.pose !== POSE.upright) toppled = true;
    if (s.pose === POSE.lying) { lay++; minBottom = Math.min(minBottom, b.lyingBottom); }
    minBase = Math.min(minBase, b.base);
    if (states[states.length - 1] !== s.pose) states.push(s.pose);
  });
  b.dispose();
  return { toppled, lay, minBottom, minBase, states, final: b.s };
}

// ------------------------------------------------------------------ speed
section("Speeds");
{
  const OLD = { small: 4.2, medium: 3.5, large: 2.8 };
  const rows = (["bucket", "drum", "tire"] as const).map((id) => {
    const b = Body.at(id, 0, 0, 3);
    b.run(input(Button.Forward), 120);
    let top = 0;
    b.run(input(Button.Forward | Button.Sprint), 60, (s) => { top = Math.max(top, speed(s)); });
    b.dispose();
    return { id, size: b.f.type!.size, top };
  });
  check("every prop is a little faster than before", rows.every((r) => r.top > OLD[r.size] + 0.2), rows.map((r) => `${r.id} ${r.top.toFixed(2)} m/s (was ${OLD[r.size]})`).join(", "));
  check("props stay slower than the hunter walking (and so sprinting), even holding Shift", rows.every((r) => r.top < BALANCE.hunter.walkSpeed && r.top < BALANCE.hunter.sprintSpeed),
    `hunter ${BALANCE.hunter.walkSpeed} / ${BALANCE.hunter.sprintSpeed}`);
  check("small > medium > large, at least 0.5 m/s apart", rows[0]!.top - rows[1]!.top >= 0.5 && rows[1]!.top - rows[2]!.top >= 0.5);
  const rolls = PROP_TYPES.filter((t) => t.movement.pose?.rollable).map((t) => ({ id: t.id, max: t.movement.pose!.maxRollSpeed, walk: t.movement.walkSpeed }));
  check("rolling beats the prop's upright walk but never a sprinting hunter (or survivor)",
    rolls.every((r) => r.max > r.walk && r.max < BALANCE.hunter.sprintSpeed && r.max < BALANCE.survivor.sprintSpeed),
    rolls.map((r) => `${r.id} ${r.max.toFixed(2)} m/s`).join(", "));
}

// ------------------------------------------------------------------ jumping and landing
section("Jumping and landing");
{
  const rows = ["bucket", "drum", "tire"].map((id) => ({ id, ...runningJump(id), groundLimit: (form(id).params.tip!.groundMaxTilt * 180) / Math.PI }));
  check("running jumps tip further in the air than the old ground limit (small and medium)", rows[0]!.peak > rows[0]!.groundLimit + 1 && rows[1]!.peak > rows[1]!.groundLimit - 2,
    rows.map((r) => `${r.id} ${r.peak.toFixed(1)}° (ground limit ${r.groundLimit.toFixed(0)}°)`).join(", "));
  check("a flat running jump is a stable landing: it settles upright, no topple", rows.every((r) => !r.toppled && r.final === 0 && r.pose === POSE.upright));
  const all = PROP_TYPES.map((t) => {
    const b = Body.at(t.id, 0, 0, 3);
    let left = false;
    b.run(input(Button.Jump), 1).run(IDLE, 150, (s) => { if (s.pose !== POSE.upright) left = true; });
    b.dispose();
    return { id: t.id, left, final: deg(b.s) };
  });
  check("a standing jump never topples anything (all 30 types)", all.every((r) => !r.left && r.final === 0), all.filter((r) => r.left || r.final !== 0).map((r) => r.id).join(", "));

  const drum = knockedJump("drum", 25, 3);
  check("an angled landing (knocked forward mid-jump) topples a drum", drum.toppled && drum.lay > 0, `poses ${drum.states.join(" → ")}`);
  check("...it goes over, lies, gets up again and settles exactly upright", drum.states.join(",").startsWith("1,2") && drum.states.includes(POSE.rising) && drum.final.pose === POSE.upright && deg(drum.final) === 0);
  check("...without sinking into the floor", drum.minBottom > -0.01 && drum.minBase > -0.02, `lying bottom ${drum.minBottom.toFixed(3)}, base ${drum.minBase.toFixed(3)}`);
  const milk = knockedJump("milk_can", 25, 3);
  const tyre = knockedJump("tire", 25, 3);
  const crate = knockedJump("crate", 25, 3);
  check("a tall, narrow small prop topples from the same landing (milk churn)", milk.toppled);
  check("squat, wide props ride it out (tyre, crate)", !tyre.toppled && !crate.toppled && deg(tyre.final) === 0 && deg(crate.final) === 0);
  const tip = form("drum").params.tip!;
  check("the landing-tip cap was adapted to the higher jump (a full jump's ~9.3 m/s landing is felt in full)", TIPPING.maxLandingFall > 9.6 && TIPPING.maxLandingFall <= 12, `cap ${TIPPING.maxLandingFall} m/s`);
  check("tilt limits: more in the air than on the ground; critical angle from the shape", tip.maxTilt > tip.groundMaxTilt && Math.abs(tip.critical - Math.atan2(2 * 0.31, 0.9)) < 0.02);

  // A knockback hop is not a landing: a struck prop wobbles and stays up.
  const b = Body.at("barrel", 0, 0, 3);
  b.s.vz = -BALANCE.melee.knockbackHorizontal; b.s.vy = BALANCE.melee.knockbackVertical; b.s.grounded = false;
  applyTipImpulse(b.s, b.f.params.tip!, 0, -1, BALANCE.melee.knockbackTilt);
  let left = false;
  b.run(IDLE, 180, (s) => { if (s.pose !== POSE.upright) left = true; });
  b.dispose();
  check("a knockback hop never topples a prop (it settles upright)", !left && deg(b.s) === 0);
}

// ------------------------------------------------------------------ double jump
section("Double jump");
{
  const J = input(Button.Jump);
  const NAMES = ["bucket", "barrel", "wheelbarrow"];
  /** Presses Jump at tick 0 and on each tick of `presses`, from standing still; how high it got and how many rises began. */
  const hop = (f: FormSpec, presses: number[], held = false) => {
    const b = new Body(f, createMoveState(0, -f.centerToBase + PLAYER_SHAPE.skin, 3));
    b.run(IDLE, 15);
    const from = b.base;
    let top = 0, air = 0, vy = 0, landed = -1;
    for (let t = 0; t < 200 && landed < 0; t++) {
      b.run(held || t === 0 || presses.includes(t) ? J : IDLE, 1);
      if (t > 0 && !b.s.grounded && b.s.vy > vy) air++;
      vy = b.s.vy;
      top = Math.max(top, b.base - from);
      if (b.s.grounded) landed = t;
    }
    const r = { top, air, landed, used: b.s.airJumped };
    b.dispose();
    return r;
  };
  const rows = NAMES.map((id) => ({ id, one: hop(form(id), []), two: hop(form(id), [28]), many: hop(form(id), [28, 34, 40, 50, 60]), held: hop(form(id), [], true) }));
  check("a second press in the air jumps once more, at BALANCE.props.airJumpFactor of the first", rows.every((r) => r.one.air === 0 && r.two.air === 1 && r.two.top > r.one.top + 0.9 && r.two.top < r.one.top * (1 + BALANCE.props.airJumpFactor ** 2) + 0.05),
    rows.map((r) => `${r.id} ${r.one.top.toFixed(2)} -> ${r.two.top.toFixed(2)} m`).join(", "));
  check("only one: further presses in the air do nothing", rows.every((r) => r.many.air === 1 && r.many.top === r.two.top && r.many.landed === r.two.landed));
  check("holding Jump doesn't trigger it (same jump as a tap)", rows.every((r) => r.held.air === 0 && r.held.top === r.one.top && r.held.landed === r.one.landed));
  check("landing gives it back", rows.every((r) => !r.two.used));
  const people = [HUMAN_FORM, HUNTER_FORM].map((f) => ({ one: hop(f, []), two: hop(f, [15, 20]) }));
  check("humans and the hunter have none", people.every((r) => r.two.air === 0 && r.two.top === r.one.top));

  // Holding still re-jumps on landing, and that jump has its own air jump.
  const again = Body.at("bucket", 0, 0, 3);
  let jumps = 0, vy = 0;
  again.run(J, 150, (st) => { if (st.vy > 5 && vy <= 0) jumps++; vy = st.vy; });
  check("holding Jump still re-jumps on every landing", jumps === 3, `${jumps} jumps in 2.5 s`);
  again.dispose();

  // Off a ledge (the 1 m platform): one air jump, no more.
  const ledge = Body.at("bucket", 13.5, 1, -8);
  while (ledge.s.grounded && ledge.s.x < 17) ledge.run(input(Button.Forward, -Math.PI / 2), 1);
  ledge.run(J, 1);
  const up = ledge.s.vy;
  ledge.run(IDLE, 3).run(J, 1);
  check("walking off a ledge leaves the one air jump", ledge.s.airJumped && up > 6 && ledge.s.vy < up, `rises at ${up.toFixed(1)} m/s`);
  ledge.dispose();

  // Pressed against the 4 m perimeter wall (its face at z = -39.5): touching it gives nothing back.
  const wall = Body.at("bucket", 0, 0, -38.8);
  wall.run(input(Button.Forward, 0), 30).run(input(Button.Forward | Button.Jump, 0), 1).run(input(Button.Forward, 0), 27).run(input(Button.Forward | Button.Jump, 0), 1);
  let back = false, tries = 0;
  for (let i = 0; i < 40 && !wall.s.grounded; i++) { wall.run(input(Button.Forward | (i % 2 ? Button.Jump : 0), 0), 1); if (!wall.s.grounded) { tries++; if (!wall.s.airJumped || wall.s.vy > 7) back = true; } }
  check("a wall doesn't give it back", tries > 20 && !back && wall.s.z < -39, `${tries} ticks against it`);
  wall.dispose();

  // Knocked over: Jump keeps meaning "get up" or "hop"; no air jump while lying.
  const lying = Body.at("drum", 0, 2, 3);
  lying.s.grounded = false; lying.s.pose = POSE.lying; lying.s.tiltZ = ROLLING.lieTilt; lying.s.y += 1;
  lying.run(J, 1);
  check("no air jump while lying", !lying.s.airJumped && lying.s.vy < 0);
  lying.dispose();

  // Stunned: nothing, and a press held through the stun isn't a fresh one.
  const stunned = Body.at("bucket", 0, 0, 3);
  stunned.run(J, 1).run(IDLE, 5);
  stunned.s.stun = 5;
  stunned.run(J, 12);
  check("no air jump while stunned, nor by holding through it", !stunned.s.airJumped);
  stunned.dispose();
}
{
  // Real farm bodies: slippery tops, form changes and the bounce off the hunter's head don't give it back.
  const bodies = new PlayerBodies();
  const small = FARM_MAP.props.findIndex((p) => p.type === "wooden_box"), other = FARM_MAP.props.findIndex((p) => p.type === "crate");
  const F1 = formSpec(FARM_MAP.props, small), F2 = formSpec(FARM_MAP.props, other);
  const corn = FARM_MAP.shapes.find((s) => s.slippery && s.kind !== "cylinder")!;
  bodies.spawnForm("C", F1, { x: corn.pos[0], y: 4.2 - F1.centerToBase, z: corn.pos[2] }, 0);
  const c = bodies.get("C")!.state;
  c.airJumped = true;
  let onCorn = 0, given = false;
  for (let i = 0; i < 300 && !c.grounded; i++) {
    const before = c.vy;
    bodies.step("C", { buttons: i % 2 ? Button.Jump : 0, yaw: 0, pitch: 0 }, FIXED_DT);
    if (!c.grounded && c.y + F1.centerToBase > 1) { if (c.vy > before) onCorn++; if (!c.airJumped || c.vy > 3) given = true; }
  }
  check("sliding off the corn doesn't give it back; the ground beside it does", onCorn > 0 && !given && c.grounded && !c.airJumped, `held up by it for ${onCorn} ticks`);

  // From the dairy barn's roof (4 m from the edge of the farm), bursting and jumping twice outwards.
  bodies.spawnForm("R", F1, { x: 66, y: 9.3 - F1.centerToBase, z: -79 }, 0);
  for (let i = 0; i < 30; i++) bodies.step("R", IDLE, FIXED_DT);
  const r = bodies.get("R")!.state, ridge = r.y + F1.centerToBase;
  let reach = 0, top = 0;
  for (let i = 0; i < 180; i++) {
    bodies.step("R", { buttons: Button.Forward | (i < 2 ? Button.Ability2 : 0) | (i === 4 || i === 34 ? Button.Jump : 0), yaw: 0, pitch: 0 }, FIXED_DT);
    reach = Math.min(reach, r.z); top = Math.max(top, r.y + F1.centerToBase);
  }
  check("no roof is high enough to get out of the farm", ridge > 6 && top > 9 && reach < FARM_MAP.bounds.minZ + 1 && reach > FARM_MAP.bounds.minZ && r.grounded, `from ${ridge.toFixed(1)} m up to ${top.toFixed(1)} m, stopped at z ${reach.toFixed(2)}`);

  bodies.spawnForm("A", F1, { x: -1, y: 3 - F1.centerToBase, z: -5 }, 0);
  const a = bodies.get("A")!;
  bodies.step("A", { buttons: Button.Jump, yaw: 0, pitch: 0 }, FIXED_DT);
  const used = a.state.airJumped && a.state.vy > 6;
  const fresh = () => createMoveState(a.state.x, a.state.y, a.state.z);
  const kept: boolean[] = [];
  for (const f of [F2, HUMAN_FORM, F1]) {
    bodies.setForm("A", f, fresh(), 0);
    bodies.step("A", { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
    bodies.step("A", { buttons: Button.Jump, yaw: 0, pitch: 0 }, FIXED_DT);
    kept.push(a.state.airJumped && a.state.vy < 0);
  }
  check("switching props, reverting and transforming in the air don't give it back", used && kept.every(Boolean), kept.join(", "));

  bodies.spawnForm("H", HUNTER_FORM, { x: 2, y: PLAYER_CENTER_HEIGHT + PLAYER_SHAPE.skin, z: -5 }, 0);
  bodies.setForm("A", F1, createMoveState(2, 3.5 - F1.centerToBase, -5), 0);
  const heads = new HeadJumpSystem(bodies);
  const who = new Map([["A", { role: "survivor", status: "active", alive: true, connected: true }], ["H", { role: "hunter", status: "none", alive: true, connected: true }]]);
  let bounced = false;
  for (let i = 0; i < 90 && !bounced; i++) {
    bodies.step("H", IDLE, FIXED_DT); bodies.step("A", IDLE, FIXED_DT);
    a.state.airJumped = true; // used on the way
    bounced = heads.update(i, who, true).length > 0;
  }
  bodies.step("A", { buttons: Button.Jump, yaw: 0, pitch: 0 }, FIXED_DT);
  check("the bounce off the hunter's head doesn't give it back", bounced && a.state.airJumped && a.state.vy < BALANCE.headJump.bounceSpeed);
  bodies.dispose();
}

// ------------------------------------------------------------------ rolling
section("Rolling");
/** Runs along +Z and presses C (Roll): returns the body lying on its side, rolling. */
function startRoll(id: string, x = 0, z = 3, yaw = Math.PI) {
  const b = Body.at(id, x, 0, z);
  b.run(input(Button.Forward, yaw), 50).run(input(Button.Forward | Button.Roll, yaw), 1);
  return b;
}
for (const id of ["drum", "tire", "bucket"]) {
  const b = startRoll(id);
  const p = b.f.params.pose!;
  let lyingAt = -1, t = 0, maxSp = 0, spin = 0, lastHeading = b.s.heading, rolled = 0, lastZ = b.s.z, minBottom = Infinity;
  b.run(input(Button.Forward), 90, (s) => {
    t++;
    if (s.pose === POSE.lying && lyingAt < 0) { lyingAt = t; lastHeading = s.heading; lastZ = s.z; }
    if (s.pose === POSE.lying) {
      let d = s.heading - lastHeading; if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
      spin += d; lastHeading = s.heading; rolled += s.z - lastZ; lastZ = s.z;
      maxSp = Math.max(maxSp, speed(s)); minBottom = Math.min(minBottom, b.lyingBottom);
    }
  });
  const rot = b.c.rotation();
  const lyingShape = Math.abs(b.c.halfHeight() - p.length / 2) < 1e-4 && Math.abs(b.c.radius() - p.radius) < 1e-4 && Math.abs(rot.w - Math.SQRT1_2) < 1e-3;
  check(`${id} (${b.f.type!.size}): C tips it onto its side within half a second; the collider is its cylinder lying down`, lyingAt > 0 && lyingAt < 30 && lyingShape,
    `lying after ${lyingAt} ticks, collider half-length ${b.c.halfHeight().toFixed(3)} r ${b.c.radius().toFixed(3)}`);
  check(`${id}: rolling moves it, with no slip (spin × radius = distance) and capped speed`, rolled > 2 && Math.abs(Math.abs(spin) * p.radius - rolled) < 0.05 && maxSp <= p.maxRollSpeed + 1e-3 && minBottom > -0.01,
    `${rolled.toFixed(2)} m rolled, spin ${(Math.abs(spin) * p.radius).toFixed(2)} m, top ${maxSp.toFixed(2)} m/s (cap ${p.maxRollSpeed.toFixed(2)})`);
  // Let go: friction slows it down, it stops, and gets back up by itself.
  const z0 = b.s.z;
  let stoppedAt = -1, k = 0;
  b.run(IDLE, 60 * 12, (s) => { k++; if (stoppedAt < 0 && speed(s) === 0) stoppedAt = k; });
  check(`${id}: let go, it coasts on, slows to a stop and gets up by itself`, b.s.z - z0 > 0.5 && stoppedAt > 0 && stoppedAt < 60 * 8 && b.s.pose === POSE.upright && deg(b.s) === 0,
    `coasted ${(b.s.z - z0).toFixed(2)} m, stopped after ${(stoppedAt / 60).toFixed(1)} s`);
  b.dispose();
}
{
  // Non-rollable props ignore C: identical movement with and without it.
  const a = Body.at("crate", 0, 0, 3), c = Body.at("crate", 0, 0, 3);
  a.run(input(Button.Forward), 50).run(input(Button.Forward | Button.Roll), 30);
  c.run(input(Button.Forward), 50).run(input(Button.Forward), 30);
  check("non-rollable props keep their movement (C does nothing to a crate)", JSON.stringify({ ...a.s, rollHeld: false }) === JSON.stringify({ ...c.s, rollHeld: false }) && a.s.pose === POSE.upright);
  a.dispose(); c.dispose();
  // Standing still, C does nothing either (it needs momentum).
  const s = Body.at("drum", 0, 0, 3);
  s.run(input(Button.Roll), 30);
  check("C standing still doesn't tip a drum over", s.s.pose === POSE.upright);
  s.dispose();
}
{
  // Steering and pushing while rolling (in the open west part of the level).
  const b = startRoll("drum", -30, -25);
  b.run(input(Button.Forward), 40);
  const dir0 = Math.atan2(b.s.vx, b.s.vz);
  let maxTurn = 0, prev = dir0;
  b.run(input(Button.Forward | Button.Left), 60, (s) => { if (speed(s) > 0.5) { const d = Math.atan2(s.vx, s.vz); maxTurn = Math.max(maxTurn, Math.abs(d - prev)); prev = d; } });
  const turned = Math.atan2(b.s.vx, b.s.vz) - dir0;
  check("steering a roll turns it gradually toward the input (controllable, no snapping)", Math.abs(turned) > 0.5 && maxTurn <= ROLLING.rollTurnRate * FIXED_DT + 1e-3,
    `turned ${(turned * 57.3).toFixed(0)}° in 1 s, at most ${(maxTurn * 57.3).toFixed(1)}° per tick`);
  // Jump while rolling fast: a hop, still lying.
  const sp = speed(b.s);
  let up = 0;
  b.run(input(Button.Jump), 1).run(IDLE, 40, (s) => { up = Math.max(up, b.base); });
  check("jumping while rolling fast hops and keeps rolling", sp > ROLLING.standUpSpeed && up > 0.2 && b.s.pose === POSE.lying, `hop ${up.toFixed(2)} m at ${sp.toFixed(2)} m/s`);
  // Coast until slow, then jump: it stands up.
  for (let i = 0; i < 600 && speed(b.s) > ROLLING.standUpSpeed * 0.8; i++) b.run(IDLE, 1);
  const slow = speed(b.s);
  b.run(input(Button.Jump), 1);
  const rising = b.s.pose === POSE.rising;
  b.run(IDLE, 180);
  check("jumping when slow makes it stand up again", slow < ROLLING.standUpSpeed && rising && b.s.pose === POSE.upright && deg(b.s) === 0, `speed ${slow.toFixed(2)} m/s`);
  b.dispose();
}
{
  // Slopes: a drum lying across the ramp (axis along X) rolls down it by itself; on flat ground it stays put.
  const lay = (b: Body) => { b.s.pose = POSE.lying; b.s.tiltX = 0; b.s.tiltZ = -ROLLING.lieTilt; b.s.vx = b.s.vz = 0; };
  const r = Body.at("drum", -12, 1.6, -5.5);
  lay(r);
  r.s.y += 0.1;
  const z0 = r.s.z;
  let top = 0;
  r.run(IDLE, 90, (s) => { top = Math.max(top, speed(s)); });
  check("on the 17° ramp a lying drum rolls downhill by itself, never faster than its cap", r.s.z - z0 > 1.2 && top > 1.5 && top <= r.f.params.pose!.maxRollSpeed + 1e-3, `${(r.s.z - z0).toFixed(2)} m in 1.5 s, top ${top.toFixed(2)} m/s`);
  r.dispose();
  const f = Body.at("drum", 0, 0, 3);
  lay(f);
  const x0 = f.s.x, fz0 = f.s.z;
  f.run(IDLE, 30);
  check("on flat ground a lying drum stays where it is", Math.hypot(f.s.x - x0, f.s.z - fz0) < 0.01);
  f.dispose();
}
{
  // Collisions: rolling flat out into the wall north of spawn (face at z = -9.7): it stops at the wall, no tunnelling, no bounce.
  const b = startRoll("drum", 0, -3, 0);
  let minFront = Infinity, maxSp = 0;
  const p = b.f.params.pose!;
  b.run(input(Button.Forward, 0), 150, (s) => { if (s.pose === POSE.lying) { minFront = Math.min(minFront, s.z - p.radius); maxSp = Math.max(maxSp, speed(s)); } });
  check("rolling into a wall stops at the wall: no tunnelling, no bounce back", minFront > -9.7 - 0.03 && b.s.z < -8.5 && Math.abs(b.s.vz) < 0.5,
    `front of the drum ${minFront.toFixed(3)} (wall face -9.7), top speed ${maxSp.toFixed(2)}`);
  b.dispose();
  // A tyre rolled along the wall face still fits beside it and gets up afterwards (no getting stuck).
  const t = startRoll("tire", 3, -8.6, -Math.PI / 2);
  t.run(input(Button.Forward, -Math.PI / 2), 60).run(IDLE, 60 * 16);
  check("a tyre rolling along a wall doesn't get stuck: it stops and stands up", t.s.pose === POSE.upright && deg(t.s) === 0);
  t.dispose();
}
{
  // Determinism and re-simulation (what client prediction and reconciliation rely on): the same inputs twice give the
  // same result, and restarting from a copied mid-roll state on a fresh collider continues identically.
  const script = (b: Body) => b.run(input(Button.Forward), 50).run(input(Button.Forward | Button.Roll), 1).run(input(Button.Forward | Button.Right), 40).run(input(Button.Jump), 1).run(IDLE, 200);
  const a = script(Body.at("barrel", 0, 0, 3)), b = script(Body.at("barrel", 0, 0, 3));
  check("rolling is deterministic", JSON.stringify(a.s) === JSON.stringify(b.s));
  const c = Body.at("barrel", 0, 0, 3);
  c.run(input(Button.Forward), 50).run(input(Button.Forward | Button.Roll), 1).run(input(Button.Forward | Button.Right), 20);
  const copy = new Body(c.f, { ...c.s });
  const rest = (x: Body) => x.run(input(Button.Forward | Button.Right), 20).run(input(Button.Jump), 1).run(IDLE, 200);
  rest(c); rest(copy);
  check("replaying from a copied lying state on a fresh collider matches exactly (reconciliation)", JSON.stringify(c.s) === JSON.stringify(copy.s));
  for (const x of [a, b, c, copy]) x.dispose();
}

// ------------------------------------------------------------------ eye / camera while lying
section("Camera");
{
  const b = startRoll("drum");
  b.run(input(Button.Forward), 30);
  const p = b.f.params.pose!;
  const v = viewOrigin(phys, b.f, b.s, Math.PI, -0.2);
  check("lying, the camera pivot sits inside the lying body (under its top)", Math.abs(v.eye.y - (b.lyingBottom + 2 * p.radius - ROLLING.lyingEyeBelowTop)) < 1e-6 && v.eye.y < b.lyingBottom + 2 * p.radius);
  b.dispose();
}

// ------------------------------------------------------------------ health
section("Health rules");
const player = (health = 100): HealthPlayer & { role: "survivor"; alive: boolean } => ({
  role: "survivor", alive: true, status: "active", sprinting: false, health, propHealth: 0, propMax: 0, propWear: 1, milkHealth: 0, lastHurtTick: -Infinity, regenCarry: 0, disguiseLockedUntil: 0, breakPending: false,
});
check("disguise pools are below the human maximum, larger props sturdier", propHealthMax("small") < propHealthMax("medium") && propHealthMax("medium") < propHealthMax("large") && propHealthMax("large") < BALANCE.survivor.maxHealth,
  `${propHealthMax("small")} / ${propHealthMax("medium")} / ${propHealthMax("large")} (human ${BALANCE.survivor.maxHealth})`);
const PH = BALANCE.propHealth, MAX = BALANCE.survivor.maxHealth, SWING = BALANCE.melee.damage, SLAM = BALANCE.abilities.slam;
/** Damage as the room deals it. Returns true if the disguise broke. */
const strike = (p: HealthPlayer, amount: number, tick: number, floor = 0) => { takeDamage(p, amount, floor); return HealthRules.hurt(p, tick); };
{
  // The same swings on every size; only the pool pays until it breaks.
  let own = true, after = true;
  const hits = (["small", "medium", "large"] as const).map((size) => {
    const p = player();
    HealthRules.disguise(p, size, 0);
    own &&= p.propHealth === propHealthMax(size);
    for (let n = 1; ; n++) {
      if (strike(p, SWING, n)) { after &&= p.health === MAX - PH.breakPenalty && p.propHealth === 0 && p.breakPending; return n; }
      own &&= p.health === MAX && p.propHealth === propHealthMax(size) - n * SWING;
    }
  });
  check("identical hits: a small disguise breaks before a medium one, a medium one before a large one", hits[0]! < hits[1]! && hits[1]! < hits[2]!, `${hits.join(" / ")} hits`);
  check("separate pools: hits on a disguise cost no human health until it breaks", own);
  check("a break costs the fixed penalty only, whatever the last hit had left over", after && PH.breakPenalty > 0 && MAX - PH.breakPenalty > MAX - 2 * SWING, `${MAX - PH.breakPenalty} of ${MAX} left`);
}
{
  const p = player();
  HealthRules.disguise(p, "small", 0);
  strike(p, SWING, 200);
  check("no new disguise for a few seconds after a break", !HealthRules.mayDisguise(p, 200 + PH.breakLockoutTicks - 1) && HealthRules.mayDisguise(p, 200 + PH.breakLockoutTicks));
  check("no room to turn back yet: a further hit reaches the human, and costs no second penalty", !strike(p, SWING, 201) && p.health === MAX - PH.breakPenalty - SWING);
  HealthRules.undisguise(p);
  const health = p.health;
  HealthRules.disguise(p, "medium", 200 + PH.breakLockoutTicks);
  check("after a break the next disguise is a fresh one", p.propHealth === PH.medium && p.health === health);
  // Break after break: the penalties add up, and never down anyone.
  let t = 1000, sum = true, floor = true;
  for (let i = 0; i < 8; i++) {
    HealthRules.disguise(p, "small", t);
    const was = p.health;
    strike(p, SWING, t++);
    sum &&= p.health === Math.max(1, was - PH.breakPenalty);
    floor &&= p.health >= 1;
    HealthRules.undisguise(p);
  }
  check("repeated breaks add up but never down", sum && floor && p.health === 1, `${p.health}`);
}
{
  // Reverting is no repair.
  const p = player(55);
  let t = 100;
  HealthRules.disguise(p, "large", t);
  strike(p, SWING, t);
  const left = p.propHealth;
  let level = true;
  for (let i = 0; i < 40; i++) {
    HealthRules.undisguise(p); level &&= p.propHealth === 0 && p.health === 55;
    HealthRules.disguise(p, "small", ++t); level &&= p.propHealth === Math.round((left / PH.large) * PH.small) && p.health === 55;
    HealthRules.disguise(p, "medium", ++t); level &&= p.propHealth === Math.round((left / PH.large) * PH.medium) && p.health === 55;
    HealthRules.undisguise(p);
    HealthRules.disguise(p, "large", ++t); level &&= p.propHealth === left && p.health === 55;
  }
  check("reverting, transforming and switching over and over neither mends the disguise nor touches human health", level && left === PH.large - SWING, `${p.propHealth} of ${PH.large}, health ${p.health}`);
  HealthRules.undisguise(p);
  HealthRules.disguise(p, "large", 100 + PH.mendTicks - 1);
  const early = p.propHealth;
  HealthRules.undisguise(p);
  HealthRules.disguise(p, "large", 100 + PH.mendTicks);
  check(`it has mended ${PH.mendTicks / 60} s after the last damage, not sooner`, early === left && p.propHealth === PH.large);
  strike(p, SWING, 5000);
  HealthRules.undisguise(p); HealthRules.freshDisguise(p);
  HealthRules.disguise(p, "large", 5001);
  check("a new round, prison or release starts with a fresh one", p.propHealth === PH.large);
}
{
  // A slam's and the dog's human-health floors don't shield a disguise.
  const p = player(BALANCE.dog.minHealth);
  HealthRules.disguise(p, "medium", 0);
  strike(p, BALANCE.dog.biteDamage, 1, BALANCE.dog.minHealth);
  check("a bite wears a disguise in full even at the health the dog leaves people", p.propHealth === PH.medium - BALANCE.dog.biteDamage && p.health === BALANCE.dog.minHealth);
  let broke = false;
  for (let i = 0; i < 6 && !broke; i++) broke = strike(p, SLAM.damage, 2 + i, SLAM.minHealthLeft);
  check("slams can break a disguise, and don't down whoever was in it", broke && p.health === 1);
}
{
  const p = player(40);
  HealthRules.hurt(p, 1000);
  const D = BALANCE.survivor.regen.delayTicks;
  let tick = 1000;
  const run = (n: number, active = true) => { for (let i = 0; i < n; i++) HealthRules.regen(p, ++tick, active); };
  run(D - 1);
  check("no regeneration while being hurt (until the delay after the last damage)", p.health === 40);
  run(60 * 5 + 1);
  check(`then slow regeneration: ${BALANCE.survivor.regen.perSecond} health per second`, p.health === 40 + 5 * BALANCE.survivor.regen.perSecond, `${p.health}`);
  p.sprinting = true; run(60 * 5);
  check("no regeneration while sprinting", p.health === 40 + 5 * BALANCE.survivor.regen.perSecond, `${p.health}`);
  p.sprinting = false; run(60);
  check("...and it resumes right after the sprint (no new wait)", p.health === 40 + 6 * BALANCE.survivor.regen.perSecond, `${p.health}`);
  HealthRules.hurt(p, tick);
  run(60 * 3);
  check("a new hit restarts the wait", p.health === 46);
  const h = p.health;
  run(D + 60 * 5, false);
  check("no regeneration outside an active round", p.health === h);
  p.status = "downed"; run(D + 60 * 5);
  const downed = p.health;
  p.status = "captured"; run(60 * 5);
  check("no regeneration while downed or captured", downed === h && p.health === h);
  p.status = "active"; p.health = 99; p.lastHurtTick = -Infinity; run(60 * 30);
  check("regeneration stops at the maximum", p.health === BALANCE.survivor.maxHealth);
}

// ------------------------------------------------------------------ forced revert on the farm (server PropSystem)
section("Broken disguise (farm)");
{
  const bodies = new PlayerBodies(FARM_MAP as MapDefinition);
  const props = new PropSystem(bodies);
  let tick = 1000;
  bodies.spawn("A", 0);
  const a = bodies.get("A")!;
  Object.assign(a.state, createMoveState(-13.6, HOUSE.floorY - HUMAN_FORM.centerToBase + PLAYER_SHAPE.skin, 7.3));
  a.collider.setTranslation(a.state);
  for (let i = 0; i < 10; i++) bodies.step("A", IDLE, FIXED_DT);
  const chair = FARM_MAP.props.find((p) => p.type === "chair" && Math.hypot(p.pos[0] + 12.4, p.pos[2] - 5.5) < 0.6)!.id;
  const rec = props.records[chair]!;
  const h = propType("chair").collision.height;
  let yaw = 0, pitch = 0, from = { x: a.state.x, y: a.state.y + a.form.centerToEye, z: a.state.z };
  for (let i = 0; i < 4; i++) {
    const dx = rec.pose.x - from.x, dy = rec.pose.y + h / 2 - from.y, dz = rec.pose.z - from.z;
    yaw = Math.atan2(-dx, -dz); pitch = Math.atan2(dy, Math.hypot(dx, dz));
    from = viewOrigin(bodies.phys, a.form, a.state, yaw, pitch).camera;
  }
  const r = props.transform("A", chair, { buttons: 0, yaw, pitch }, tick);
  check("(setup) disguised as the kitchen chair", r.ok && r.changed && a.form.prop === chair, JSON.stringify(r));
  // Walk the copy a little (toward where the player stood), then it gets knocked over.
  const away = Math.atan2(-(-13.6 - a.state.x), -(7.3 - a.state.z));
  for (let i = 0; i < 40; i++) { bodies.step("A", { buttons: Button.Forward, yaw: away, pitch: 0 }, FIXED_DT); tick++; }
  for (let i = 0; i < 30; i++) { bodies.step("A", IDLE, FIXED_DT); tick++; }
  // Knocked over: lying on its side when the disguise breaks.
  a.state.pose = POSE.lying; a.state.tiltX = 0; a.state.tiltZ = ROLLING.lieTilt;
  for (let i = 0; i < 5; i++) { bodies.step("A", IDLE, FIXED_DT); tick++; }
  const lyingNow = a.state.pose === POSE.lying;
  const was = { x: a.state.x, z: a.state.z };
  const back = props.breakDisguise("A", 0, tick);
  check("a broken disguise turns the survivor back into a human at once (even lying, no cooldown)", lyingNow && back && a.form === HUMAN_FORM && props.propOf("A") === -1 && rec.owner === null && a.state.pose === POSE.upright && a.state.tiltX === 0);
  for (let i = 0; i < 30; i++) { bodies.step("A", IDLE, FIXED_DT); tick++; }
  check("...standing on the floor where the copy was, collider upright again", a.state.grounded && Math.abs(a.state.y + HUMAN_FORM.centerToBase - HOUSE.floorY) < 0.05 && Math.hypot(a.state.x - was.x, a.state.z - was.z) < 2.3 && a.collider.rotation().w === 1,
    `at (${a.state.x.toFixed(2)}, ${a.state.z.toFixed(2)}), copy was at (${was.x.toFixed(2)}, ${was.z.toFixed(2)})`);
  check("invariants hold", props.checkInvariants() === null, props.checkInvariants() ?? "");
}

console.log(failures === 0 ? "\nAll prop physics and health checks passed." : `\n${failures} prop physics / health check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
