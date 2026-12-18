/**
 * Prop variety and interactive physics:
 *   npm run test:prop-variety
 *
 * The new and reworked props: catalogue behaviours and animated parts; every
 * one transforms, walks, jumps, lands and collides; size-based agility; the
 * per-prop physics (tyre steering lost at speed, drum momentum, ladder toppling
 * into a wall, rockers rocking and settling, round bales rolling, being bowled
 * over by a hit); and the server's prop interactions (cupboard doors on
 * originals and copies, birdhouse birds on E / a strike / a knock-over, with
 * cooldowns), on the real farm.
 */
import RAPIER from "@dimforge/rapier3d-compat";
import {
  BALANCE, FARM_MAP, FIXED_DT, HUMAN_FORM, PLAYER_SHAPE, POSE, PROP_FLAG, PROP_TYPES, Button, createFormCollider,
  createMoveState, createPhysicsWorld, formSpec, initPhysics, knockOver, propType, stepMovement,
  type FormSpec, type MapDefinition, type MoveInput, type MoveParams, type MoveState, type PropInstance,
} from "@niddynight/shared";
import { TEST_LEVEL } from "./fixtures/testLevel.js";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { PropSystem } from "../server/src/systems/PropSystem.js";
import { PropActions } from "../server/src/systems/PropActions.js";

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
/** yaw 0 faces -Z, PI faces +Z, -PI/2 faces +X. */
const input = (buttons: number, yaw = Math.PI): MoveInput => ({ buttons, yaw, pitch: 0 });
const IDLE = input(0);

class Body {
  readonly c: RAPIER.Collider;
  constructor(readonly f: FormSpec, readonly s: MoveState, readonly params: MoveParams = f.params) {
    this.c = createFormCollider(phys, f, s.x, s.y, s.z);
  }
  static at(id: string, x: number, baseY: number, z: number, params?: MoveParams): Body {
    const f = form(id);
    const b = new Body(f, createMoveState(x, baseY - f.centerToBase + PLAYER_SHAPE.skin, z), params ?? f.params);
    b.run(IDLE, 15);
    return b;
  }
  run(inp: MoveInput, ticks: number, each?: (s: MoveState) => void): this {
    for (let i = 0; i < ticks; i++) {
      stepMovement(phys, this.c, this.s, inp, FIXED_DT, this.params);
      each?.(this.s);
    }
    return this;
  }
  get base(): number { return this.s.y + this.f.centerToBase; }
  dispose(): void { phys.world.removeCollider(this.c, false); }
}

/** The props named by the prop-variety spec (catalogue ids). */
const SPEC = ["wheelbarrow", "drum", "rocking_chair", "scarecrow", "tire", "hay_bale", "round_bale", "watering_can", "cupboard", "rocking_horse",
  "ladder", "grandfather_clock", "milk_can", "barrel", "bench", "toolbox", "birdhouse"];

// ------------------------------------------------------------------ catalogue
section("Catalogue");
{
  const missing = SPEC.filter((id) => !PROP_TYPES.some((t) => t.id === id));
  check("every prop in the spec exists and can be transformed into", missing.length === 0 && SPEC.every((id) => propType(id).transformable), missing.join(", "));
  const b = (id: string) => propType(id).behaviour;
  const motions = (id: string) => propType(id).parts.map((p) => p.motion).join(",");
  check("wheelbarrow: a turning wheel part and a squeak while moved", motions("wheelbarrow") === "wheel" && b("wheelbarrow").moveSound === "squeak");
  check("toolbox: a rattling lid", motions("toolbox") === "rattle" && b("toolbox").moveSound === "rattle");
  check("scarecrow: swaying arms", motions("scarecrow") === "sway");
  check("cupboard: two doors that open on E", motions("cupboard") === "door,door" && b("cupboard").doors);
  check("grandfather clock: a pendulum and a ticking sound", motions("grandfather_clock") === "pendulum" && b("grandfather_clock").ambientSound === "tick");
  check("rocking chair and rocking horse rock while idle", !!b("rocking_chair").idleRock && !!b("rocking_horse").idleRock);
  check("watering can leaves water; birdhouse releases birds; bench has a seat", b("watering_can").water && b("birdhouse").birds && b("bench").seat > 0.3);
  check("materials: metal drum, hollow milk can, hay bales, rubber tyre, cloth scarecrow",
    b("drum").material === "metal" && b("milk_can").material === "hollow" && b("hay_bale").material === "hay" && b("round_bale").material === "hay" && b("tire").material === "rubber" && b("scarecrow").material === "cloth");
  check("barrels, drums, bales, birdhouses and ladders are bowled over by a hit",
    ["barrel", "drum", "hay_bale", "round_bale", "birdhouse", "ladder"].every((id) => form(id).params.tip?.hitTopple));
  check("a ladder also topples when it bumps into a wall; a crate never does", (form("ladder").params.tip?.bumpTopple ?? 0) > 0 && (form("crate").params.tip?.bumpTopple ?? 0) === 0);
  check("rollables: drum, tyre, barrel, round bale", ["drum", "tire", "barrel", "round_bale"].every((id) => !!form(id).params.pose));
  // Parts stay within the collision cylinder at rest (visual-inside-collision is also in map-validation).
  let worst = "";
  for (const t of PROP_TYPES) for (const p of t.parts) for (const s of p.shapes) {
    const r = Math.hypot(s.pos[0], s.pos[2]);
    if (r > t.collision.radius + 0.6 || s.pos[1] > t.collision.height + 0.1) worst = `${t.id}/${p.id}`;
  }
  check("animated parts sit on their prop (within its collision bounds)", worst === "", worst);
}

// ------------------------------------------------------------------ every new prop moves, jumps, lands and collides
section("Movement, jumping and collision (each prop)");
for (const id of SPEC) {
  const f = form(id);
  // Walk +Z in the open south part of the level (turning to face +Z first).
  const b = Body.at(id, 0, 0, 3);
  b.run(input(Button.Forward), 90);
  const z0 = b.s.z;
  b.run(input(Button.Forward), 60);
  const walked = b.s.z - z0;
  b.run(IDLE, 60);
  // Jump in place: leaves the ground and lands back on it, upright.
  let peak = 0;
  b.run(input(Button.Jump), 1).run(IDLE, 150, (s) => { peak = Math.max(peak, s.y + f.centerToBase); });
  const landed = b.s.grounded && Math.abs(b.base) < 0.05 && b.s.pose === POSE.upright && deg(b.s) < 1;
  b.dispose();
  // Walk into the wall at z = -10 (south face at z = -9.7) from the south.
  const w = Body.at(id, 0, 0, -6.5);
  w.run(input(Button.Forward, 0), 240);
  // Walking -Z at heading 0: a box-shaped body meets the wall with its front face (hz), a round one with its radius.
  const front = w.s.z - (f.type!.collision.box?.hz ?? f.type!.collision.radius);
  const blocked = front > -9.7 - 0.05;
  w.dispose();
  check(`${id} (${f.type!.size}): walks, jumps ${(peak).toFixed(2)} m, lands upright and is stopped by a wall`, walked > 0.8 && peak > 0.3 && landed && blocked,
    `walked ${walked.toFixed(2)} m in 1 s, landed base ${b.base.toFixed(3)}, front at z ${front.toFixed(2)}`);
}
{
  // Transformation and reversion: the form switches collider and movement, and back to human on revert.
  const bodies = new PlayerBodies(FARM_MAP as MapDefinition);
  bodies.spawn("T", 0);
  const t = bodies.get("T")!;
  let ok = true;
  const ids = SPEC.map((id) => FARM_MAP.props.find((p) => p.type === id)?.id ?? -1);
  for (const pid of ids) {
    if (pid < 0) continue;
    const f = formSpec(FARM_MAP.props, pid);
    bodies.setForm("T", f, { ...t.state }, 1);
    for (let i = 0; i < 20; i++) bodies.step("T", IDLE, FIXED_DT);
    if (t.form !== f || Math.abs(t.collider.radius() - f.type!.collision.radius) > 0.05 || !Number.isFinite(t.state.y)) ok = false;
    bodies.setForm("T", HUMAN_FORM, { ...t.state }, 2);
    for (let i = 0; i < 20; i++) bodies.step("T", IDLE, FIXED_DT);
    if (t.form !== HUMAN_FORM || t.state.pose !== POSE.upright) ok = false;
  }
  check("each new prop placed on the farm can be taken on and reverted (form and collider switch both ways)", ok && ids.filter((i) => i >= 0).length >= 15, `${ids.filter((i) => i >= 0).length} placed types`);
  bodies.dispose();
}

// ------------------------------------------------------------------ agility by size
section("Agility");
{
  const sp = (id: string) => form(id).params.walkSpeed;
  check("small props are quicker than medium, medium than large (birdhouse > cupboard > grandfather clock)", sp("birdhouse") > sp("cupboard") && sp("cupboard") > sp("grandfather_clock"),
    `${sp("birdhouse")} / ${sp("cupboard")} / ${sp("grandfather_clock")} m/s`);
  // Wheelbarrow: slow to push, but rolls on when let go (wheels).
  const coast = (id: string) => {
    const b = Body.at(id, 0, 0, 3);
    b.run(input(Button.Forward), 150);
    const z0 = b.s.z;
    b.run(IDLE, 120);
    const d = b.s.z - z0;
    b.dispose();
    return d;
  };
  const wb = coast("wheelbarrow"), crate = coast("crate");
  check("a wheelbarrow rolls on further than a crate when let go", wb > crate * 1.3, `${wb.toFixed(2)} m vs ${crate.toFixed(2)} m`);
}

// ------------------------------------------------------------------ rolling props
section("Rolling");
function startRoll(id: string, params?: MoveParams, x = 0, z = 3) {
  const b = Body.at(id, x, 0, z, params);
  b.run(input(Button.Forward), 90).run(input(Button.Forward | Button.Roll), 1);
  let n = 0;
  while (b.s.pose !== POSE.lying && n++ < 60) b.run(input(Button.Forward), 1);
  return b;
}
{
  const r = startRoll("round_bale");
  const z0 = r.s.z;
  r.run(input(Button.Forward), 60);
  check("a round bale tips onto its side and rolls", r.s.pose === POSE.lying && r.s.z - z0 > 0.8, `${(r.s.z - z0).toFixed(2)} m in 1 s`);
  r.dispose();
}
{
  // Drum: keeps rolling momentum (lower resistance and damping than the default rollable).
  const drum = form("drum").params;
  const plain: MoveParams = { ...drum, pose: { ...drum.pose!, rollResistance: 1.0, rollDamping: 0.12 } };
  const coast = (params: MoveParams) => {
    const b = startRoll("drum", params);
    b.run(input(Button.Forward), 40);
    const z0 = b.s.z;
    // Short enough that neither coasts into anything.
    b.run(IDLE, 60);
    const d = Math.abs(b.s.z - z0), v = Math.hypot(b.s.vx, b.s.vz);
    b.dispose();
    return { d, v };
  };
  const a = coast(drum), c = coast(plain);
  check("an oil drum coasts further on its momentum than a default rollable and slows gradually", a.d > c.d && a.v > c.v * 1.15 && a.v > 0,
    `${a.d.toFixed(2)} m vs ${c.d.toFixed(2)} m, still ${a.v.toFixed(2)} vs ${c.v.toFixed(2)} m/s after 1 s`);
}
{
  // Tyre: steering fades at speed (hard to control), compared with the same tyre without the loss.
  const tire = form("tire").params;
  const easy: MoveParams = { ...tire, pose: { ...tire.pose!, turnLoss: 0 } };
  const turn = (params: MoveParams) => {
    const b = startRoll("tire", params);
    b.run(input(Button.Forward), 40);
    // Direction of travel (heading is the spin while lying).
    const h0 = Math.atan2(b.s.vx, b.s.vz);
    b.run(input(Button.Forward | Button.Left), 30);
    let d = Math.atan2(b.s.vx, b.s.vz) - h0;
    if (d > Math.PI) d -= 2 * Math.PI; else if (d < -Math.PI) d += 2 * Math.PI;
    b.dispose();
    return Math.abs(d);
  };
  const hard = turn(tire), soft = turn(easy);
  check("a tractor tyre is hard to steer at speed (turns less than without its steering loss)", hard < soft * 0.8 && hard > 0, `${(hard * 57.3).toFixed(1)}° vs ${(soft * 57.3).toFixed(1)}° in 0.5 s`);
}

// ------------------------------------------------------------------ toppling
section("Toppling and rocking");
{
  const ladder = Body.at("ladder", 0, 0, -6.5);
  let fell = false;
  ladder.run(input(Button.Forward, 0), 180, (s) => { if (s.pose !== POSE.upright) fell = true; });
  check("a ladder walked into a wall topples over", fell);
  ladder.run(IDLE, 60 * 6);
  check("...lies there a while, then gets back up (a body, so it recovers)", ladder.s.pose === POSE.upright, `pose ${ladder.s.pose}`);
  ladder.dispose();
  const crate = Body.at("crate", 0, 0, -6.5);
  let crateFell = false;
  crate.run(input(Button.Forward, 0), 180, (s) => { if (s.pose !== POSE.upright) crateFell = true; });
  check("a crate walked into the same wall stays upright", !crateFell);
  crate.dispose();
}
{
  // Knocked over by a hit (the server's knockback uses knockOver for hitTopple props).
  const b = Body.at("barrel", 0, 0, 3);
  knockOver(b.s, 1, 0);
  let lay = false;
  const poses: number[] = [];
  b.run(IDLE, 180, (s) => { if (s.pose === POSE.lying) lay = true; if (poses[poses.length - 1] !== s.pose) poses.push(s.pose); });
  check("knockOver: a barrel falls away from the blow and lies on its side", lay, `poses ${poses.join(" → ")}, tilt ${deg(b.s).toFixed(1)}°`);
  b.dispose();
}
{
  // Rockers: a jump landing sets them rocking back and forth, then they settle.
  const rocks = (id: string) => {
    const b = Body.at(id, 0, 0, 3);
    b.run(input(Button.Forward), 90).run(input(Button.Forward | Button.Jump), 1).run(input(Button.Forward), 50).run(IDLE, 10);
    let swaps = 0, last = 0;
    b.run(IDLE, 240, (s) => {
      const t = s.tiltX + s.tiltZ;
      const sign = Math.abs(t) < 1e-3 ? 0 : Math.sign(t);
      if (sign !== 0 && last !== 0 && sign !== last) swaps++;
      if (sign !== 0) last = sign;
    });
    b.run(IDLE, 120);
    const settled = deg(b.s) < 0.5 && b.s.pose === POSE.upright;
    b.dispose();
    return { swaps, settled, tilt: deg(b.s) };
  };
  const chair = rocks("rocking_chair"), horse = rocks("rocking_horse"), crate = rocks("crate");
  check("a rocking chair rocks back and forth more than a crate after moving, then settles", chair.swaps > crate.swaps && chair.settled, `${chair.swaps} vs ${crate.swaps} swings, ${chair.tilt.toFixed(2)}° after 6 s`);
  check("a rocking horse wobbles after a jump and settles upright", horse.swaps >= 1 && horse.settled, `${horse.swaps} swings`);
}

// ------------------------------------------------------------------ server interactions on the farm
section("Prop interactions (farm, server)");
{
  const bodies = new PlayerBodies(FARM_MAP as MapDefinition);
  const props = new PropSystem(bodies);
  const actions = new PropActions(bodies, props.records);
  const idOf = (type: string, x: number, z: number) => FARM_MAP.props.find((p) => p.type === type && Math.hypot(p.pos[0] - x, p.pos[2] - z) < 1.5)!.id;
  const cup = idOf("cupboard", -10.4, 4.6);
  const pose = props.records[cup]!.pose;
  const yaw = FARM_MAP.props[cup]!.yaw;
  const r = propType("cupboard").collision.radius;
  // Stand in front of it (its front faces local -Z).
  const fx = pose.x - Math.sin(yaw) * (r + 0.6), fz = pose.z - Math.cos(yaw) * (r + 0.6);
  bodies.spawn("A", 0);
  bodies.placeAt("A", [fx, pose.y, fz], yaw + Math.PI);
  for (let i = 0; i < 20; i++) bodies.step("A", IDLE, FIXED_DT);
  let tick = 100;
  const open = actions.press("A", tick);
  check("E by the kitchen cupboard opens its doors (flag set, mirrored to the synced state)", open?.kind === "cupboard" && open.open && (actions.propFlags[cup]! & PROP_FLAG.doorsOpen) !== 0 && actions.dirtyProps.has(cup), JSON.stringify(open));
  check("...pressing again at once does nothing (door cooldown)", actions.press("A", tick + 1) === null);
  tick += BALANCE.propActions.doorCooldownTicks;
  const shut = actions.press("A", tick);
  check("...and after the cooldown it shuts them", shut?.kind === "cupboard" && !shut.open && actions.propFlags[cup] === 0);

  // A disguised player's cupboard copy works the same, with its own flag.
  bodies.spawnForm("C", formSpec(FARM_MAP.props, cup), { x: fx - Math.cos(yaw) * 1.2, y: pose.y - formSpec(FARM_MAP.props, cup).centerToBase + PLAYER_SHAPE.skin, z: fz + Math.sin(yaw) * 1.2 }, yaw);
  for (let i = 0; i < 20; i++) bodies.step("C", IDLE, FIXED_DT);
  bodies.placeAt("A", [fx + Math.cos(yaw) * 0.3, pose.y, fz - Math.sin(yaw) * 0.3], yaw);
  for (let i = 0; i < 10; i++) bodies.step("A", IDLE, FIXED_DT);
  // Find which is nearest and press until the copy toggles (the copy is placed nearer than the original).
  const c = bodies.get("C")!;
  const a = bodies.get("A")!;
  const dCopy = Math.hypot(c.state.x - a.state.x, c.state.z - a.state.z), dOrig = Math.hypot(pose.x - a.state.x, pose.z - a.state.z);
  tick += BALANCE.propActions.doorCooldownTicks;
  const res = actions.press("A", tick);
  const copyToggled = (actions.flagsFor("C", cup) & PROP_FLAG.doorsOpen) !== 0;
  const origToggled = (actions.propFlags[cup]! & PROP_FLAG.doorsOpen) !== 0;
  check("a cupboard copy's doors open on E too (its own flag; nearest cupboard wins)", res?.kind === "cupboard" && (dCopy < dOrig ? copyToggled && !origToggled : origToggled),
    `copy ${dCopy.toFixed(2)} m, original ${dOrig.toFixed(2)} m, ${JSON.stringify(res)}`);
  check("a copy's flags reset when its form changes", actions.flagsFor("C", -1) === 0);

  // Birdhouse: birds on E, then a cooldown; a strike on another; a knocked-over copy.
  const bh = idOf("birdhouse", -24.5, 19.5);
  const bp = props.records[bh]!.pose;
  bodies.placeAt("A", [bp.x + 1.0, bp.y, bp.z], Math.PI / 2);
  for (let i = 0; i < 20; i++) bodies.step("A", IDLE, FIXED_DT);
  tick += 10;
  const birds = actions.press("A", tick);
  check("E by a birdhouse sends its birds flying", birds?.kind === "birds", JSON.stringify(birds));
  check("...not again until they come back (cooldown)", actions.press("A", tick + 60) === null);
  const bh2 = idOf("birdhouse", 12, -52);
  const p2 = props.records[bh2]!.pose;
  check("a hunter's strike on a birdhouse sends its birds flying", actions.struck(tick, { x: p2.x, y: p2.y + 1.2, z: p2.z }, null) !== null);
  check("...a strike far from any birdhouse does not", actions.struck(tick, { x: p2.x + 5, y: p2.y + 1.2, z: p2.z }, null) === null);
  bodies.spawnForm("B", formSpec(FARM_MAP.props, bh2), { x: p2.x + 2, y: p2.y + 1, z: p2.z }, 0);
  for (let i = 0; i < 30; i++) bodies.step("B", IDLE, FIXED_DT);
  actions.update(tick);
  knockOver(bodies.get("B")!.state, 1, 0);
  bodies.step("B", IDLE, FIXED_DT);
  const fly = actions.update(tick + 1);
  check("a birdhouse copy knocked over releases birds", fly.length === 1, JSON.stringify(fly));
  actions.reset();
  check("reset shuts every door", actions.propFlags.every((f) => f === 0) && actions.flagsOf("C") === 0);
  bodies.dispose();
}

console.log(failures === 0 ? "\nAll prop variety checks passed." : `\n${failures} prop variety check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
