/**
 * The drivable barn tractor and the C roll toggle:
 *   npm run test:tractor
 *
 * Driving runs the shared step (TRACTOR_FORM) on the synthetic flat test level; the
 * ride rules run the server's TractorSystem and CombatSystem on the real farm, wired
 * the way NiddyRoom wires them.
 */
import RAPIER from "@dimforge/rapier3d-compat";
import {
  BALANCE, Button, DRIVE_STEPS, FIXED_DT, HUMAN_FORM, HUNTER_FORM, NO_PROP, PLAYER_SHAPE, POSE, PROP_TYPES, TRACTOR, TRACTOR_FORM,
  createFormCollider, createMoveState, createPhysicsWorld, encodeInputFrame, findFreeSpot, formSpec, initPhysics, parseInputMessage, stepMovement,
  type FormSpec, type MoveInput, type MoveState, type PropInstance,
} from "@niddynight/shared";
import { TEST_LEVEL } from "./fixtures/testLevel.js";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { TractorSystem, type TractorPlayer } from "../server/src/systems/TractorSystem.js";
import { CombatSystem, type Combatant } from "../server/src/systems/CombatSystem.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
const T = BALANCE.tractor;
/** yaw 0 faces -Z, PI faces +Z. */
const input = (buttons: number, yaw = Math.PI): MoveInput => ({ buttons, yaw, pitch: 0 });
const IDLE = input(0);
const speed = (s: MoveState) => Math.hypot(s.vx, s.vz);

// ---------------------------------------------------------------------------
section("Driving (shared step, flat ground)");
{
  const phys = createPhysicsWorld(TEST_LEVEL);
  // Open ground in the middle of the test level's south half, heading west (-X).
  const s = createMoveState(25, -TRACTOR_FORM.centerToBase + 0.02, -28);
  s.heading = Math.PI / 2; // nose toward -X
  const c = createFormCollider(phys, TRACTOR_FORM, s.x, s.y, s.z);
  const run = (inp: MoveInput, n: number, each?: () => void) => { for (let i = 0; i < n; i++) { stepMovement(phys, c, s, inp, FIXED_DT, TRACTOR_FORM.params); each?.(); } };
  run(IDLE, 20);
  /** Back to open ground (south half of the test level), stopped, facing `h`. */
  const reset = (x: number, z: number, h: number) => {
    s.x = x; s.z = z; s.vx = s.vz = 0; s.heading = h; s.steer = 0;
    c.setTranslation({ x: s.x, y: s.y, z: s.z });
    run(IDLE, 5);
  };
  const fwd = () => s.vx * -Math.sin(s.heading) + s.vz * -Math.cos(s.heading);
  // Steering at a standstill does nothing: it never spins on the spot.
  const h00 = s.heading;
  run(input(Button.Left), 60);
  check("A/D at a standstill only turn the wheels, not the tractor", s.heading === h00 && Math.abs(s.steer) > 0.3, `steer ${s.steer.toFixed(2)}`);
  run(IDLE, 60);
  check("let go of A/D: the wheels straighten", s.steer === 0);
  // Full throttle (W; where the camera looks doesn't matter).
  let top = 0, at1s = 0, k = 0;
  run(input(Button.Forward, 2.0), 60 * 5, () => { k++; top = Math.max(top, speed(s)); if (k === 60) at1s = speed(s); });
  check(`top speed is well above the hunter's sprint (${BALANCE.hunter.sprintSpeed} m/s) and capped at ${T.maxSpeed}`, top > BALANCE.hunter.sprintSpeed + 3 && top <= T.maxSpeed + 1e-3, `top ${top.toFixed(2)} m/s`);
  check("it takes a moment to get up to speed (no instant top speed)", at1s > 2 && at1s < T.maxSpeed * 0.6, `${at1s.toFixed(2)} m/s after 1 s`);
  check("W drives where the tractor points, not where the camera looks", Math.abs(s.heading - h00) < 1e-6 && fwd() > 0);
  const st0 = s.stamina, y0 = s.y;
  run(input(Button.Forward | Button.Sprint | Button.Jump, 0), 30);
  check("no jumping, no sprint boost, no stamina use", Math.abs(s.y - y0) < 0.02 && speed(s) <= T.maxSpeed + 1e-3 && s.stamina >= st0);
  // Steering at speed: the wheels turn in gradually and it follows a wide, smooth arc.
  const h0 = s.heading;
  run(input(Button.Forward | Button.Left), 1);
  const firstStep = Math.abs(s.steer);
  let maxRate = 0, prevH = s.heading;
  run(input(Button.Forward | Button.Left), 90, () => {
    maxRate = Math.max(maxRate, Math.abs(Math.atan2(Math.sin(s.heading - prevH), Math.cos(s.heading - prevH))) / FIXED_DT);
    prevH = s.heading;
  });
  const turned = Math.atan2(Math.sin(s.heading - h0), Math.cos(s.heading - h0));
  check("A at speed: the wheels turn in gradually (no snap)", firstStep > 0 && firstStep < 0.06, `${firstStep.toFixed(3)} rad in one tick`);
  check("A turns it left in a smooth arc", turned > 0.5, `${(turned * 57.3).toFixed(0)}° in 1.5 s`);
  check("at speed the arc is wide (no spinning)", maxRate < 1.6, `max ${maxRate.toFixed(2)} rad/s`);
  // S at speed brakes hard, then reverses slowly.
  reset(-25, -28, -Math.PI / 2); // heading east (+X), 60 m of open ground ahead
  run(input(Button.Forward), 60 * 2);
  let stopAt = -1; k = 0;
  run(input(Button.Back), 60 * 3, () => { k++; if (stopAt < 0 && fwd() <= 0) stopAt = k; });
  check("S at speed brakes hard", stopAt > 0 && stopAt < 75, `stopped after ${(stopAt / 60).toFixed(2)} s`);
  check(`keep holding S: it reverses (up to ${T.reverseSpeed} m/s)`, fwd() < -2 && fwd() >= -T.reverseSpeed - 1e-3, `${fwd().toFixed(2)} m/s`);
  const hr = s.heading;
  run(input(Button.Back | Button.Left), 40);
  const rturn = Math.atan2(Math.sin(s.heading - hr), Math.cos(s.heading - hr));
  check("reversing with A swings the nose the other way (like a real one)", rturn < -0.1, `${(rturn * 57.3).toFixed(0)}°`);
  // W while reversing brakes, then drives forward.
  run(input(Button.Forward), 60 * 2);
  check("W while reversing: brakes, then drives forward", fwd() > 3, `${fwd().toFixed(2)} m/s at (${s.x.toFixed(1)}, ${s.z.toFixed(1)})`);
  // Let go: it coasts to a stop.
  reset(-25, -28, -Math.PI / 2);
  run(input(Button.Forward), 60 * 2);
  let stopped = -1; k = 0;
  run(IDLE, 60 * 6, () => { k++; if (stopped < 0 && speed(s) < 1e-3) stopped = k; });
  check("let go: it coasts to a stop", stopped > 30 && stopped < 60 * 5, `stopped after ${(stopped / 60).toFixed(1)} s`);
  // Analog controls (a controller): `drive` replaces the direction buttons.
  const analog = (throttle: number, steer: number, buttons = 0): MoveInput => ({ ...input(buttons), drive: { throttle: throttle * DRIVE_STEPS, steer: steer * DRIVE_STEPS } });
  reset(-25, -28, -Math.PI / 2);
  run(analog(0.5, 0), 60 * 4);
  check("half a trigger settles at half the top speed", Math.abs(fwd() - T.maxSpeed / 2) < 0.1, `${fwd().toFixed(2)} m/s`);
  run(analog(0.5, 0.5), 60);
  const half = s.steer;
  run(analog(0.5, 1), 60);
  check("half the stick is half the steering lock", half > 0.05 && Math.abs(half / s.steer - 0.5) < 0.02, `${half.toFixed(2)} of ${s.steer.toFixed(2)} rad`);
  reset(-25, -28, -Math.PI / 2);
  run(analog(1, 0), 60);
  const full = fwd();
  reset(-25, -28, -Math.PI / 2);
  run(input(Button.Forward), 60);
  check("a full trigger drives exactly like W", fwd() === full, `${full.toFixed(2)} m/s`);
  run(analog(-1, 0), 60 * 3);
  check("the brake trigger brakes, then reverses", fwd() < -2 && fwd() >= -T.reverseSpeed - 1e-3, `${fwd().toFixed(2)} m/s`);
  check("it stays upright (no tilt, no pose)", s.tiltX === 0 && s.tiltZ === 0 && s.pose === POSE.upright);
}

// ---------------------------------------------------------------------------
section("Walls and clutter");
{
  // A long wall along X (its face at z = -10) and a low step across x = 20, on flat ground.
  const box = (x: number, y: number, z: number, w: number, h: number, d: number) => ({ kind: "box" as const, pos: [x, y, z] as [number, number, number], size: [w, h, d] as [number, number, number], color: 0 });
  const STEP_H = 0.4;
  const phys = createPhysicsWorld({ ...TEST_LEVEL, props: [], shapes: [box(0, -0.5, 0, 120, 1, 120), box(0, 2, -11, 100, 4, 2), box(20, STEP_H / 2, 20, 0.4, STEP_H, 8)] });
  const s = createMoveState();
  const c = createFormCollider(phys, TRACTOR_FORM, 0, 0, 0);
  const run = (inp: MoveInput, n: number, each?: () => void) => { for (let i = 0; i < n; i++) { stepMovement(phys, c, s, inp, FIXED_DT, TRACTOR_FORM.params); each?.(); } };
  const place = (x: number, z: number, h: number) => {
    Object.assign(s, createMoveState(x, -TRACTOR_FORM.centerToBase, z), { heading: h });
    run(IDLE, 10);
  };
  for (const deg of [15, 40]) {
    // Heading 0 is square at the wall (-Z); turned left until `deg` short of running along it.
    place(0, 0, ((90 - deg) * Math.PI) / 180);
    let touched = -1, slowest = Infinity, k = 0;
    run(input(Button.Forward), 60 * 6, () => { k++; if (touched < 0 && s.z < -8.7) touched = k; if (touched > 0) slowest = Math.min(slowest, speed(s)); });
    check(`scraping a wall at ${deg}° it carries on along it`, touched > 0 && slowest > 5 && speed(s) > T.maxSpeed * 0.6 && s.x < -10, `slowest ${slowest.toFixed(1)}, then ${speed(s).toFixed(1)} m/s`);
  }
  place(0, -4, 0);
  run(input(Button.Forward), 60 * 3);
  check("square into a wall it stops, without turning by itself", speed(s) < 0.2 && s.heading === 0);
  const z0 = s.z;
  run(IDLE, 60);
  check("parked against a wall it stays put", s.heading === 0 && Math.abs(s.z - z0) < 0.005, `${((s.z - z0) * 1000).toFixed(1)} mm`);
  let reached = 0; // (held for good, A then takes it round in a circle)
  run(input(Button.Forward | Button.Left), 60 * 3, () => { reached = Math.min(reached, s.x); });
  check("steering away swings it round and off along the wall", reached < -3 && speed(s) > 3, `${speed(s).toFixed(1)} m/s, reached x ${reached.toFixed(1)}`);
  place(0, -4, 0);
  run(input(Button.Forward), 60 * 3);
  run(input(Button.Back), 60 * 2);
  check("it can always back off a wall", s.z > z0 + 3, `${(s.z - z0).toFixed(1)} m`);
  // Reversing into the wall at an angle works the same way (tail along the wall).
  place(0, 0, Math.PI - (50 * Math.PI) / 180);
  run(input(Button.Back), 60 * 5);
  check("reversing along a wall doesn't stick either", speed(s) > 2, `${speed(s).toFixed(1)} m/s`);
  place(26, 20, Math.PI / 2);
  run(input(Button.Forward), 60 * 3);
  check(`it rolls over something ${STEP_H} m high instead of stopping at it`, s.x < 17 && speed(s) > 3, `x ${s.x.toFixed(1)}, ${speed(s).toFixed(1)} m/s`);
  // The physics controller is shared: people keep their own step height.
  const hs = createMoveState(22, -HUMAN_FORM.centerToBase + 0.02, 20);
  const hc = createFormCollider(phys, HUMAN_FORM, hs.x, hs.y, hs.z);
  for (let i = 0; i < 90; i++) stepMovement(phys, hc, hs, input(Button.Forward, Math.PI / 2), FIXED_DT, HUMAN_FORM.params);
  check("people still can't walk up it", hs.x > 20, `x ${hs.x.toFixed(2)}`);

  // Out of the barn on the real farm: from home, just hold W.
  const bodies = new PlayerBodies();
  bodies.spawn("d", 0);
  const h = TRACTOR.home;
  bodies.setForm("d", TRACTOR_FORM, { ...createMoveState(h.x, h.y - TRACTOR_FORM.centerToBase, h.z), heading: h.heading, grounded: true }, 0);
  let jam = 0;
  // (Until it is well into the yard: further on the farm bell's post is in the way.)
  for (let i = 0; i < 60 * 4 && bodies.get("d")!.state.x > -5; i++) { bodies.step("d", input(Button.Forward), FIXED_DT); if (i > 30 && speed(bodies.get("d")!.state) < 1) jam++; }
  check("holding W from home drives out of the barn into the yard without jamming", jam === 0 && bodies.get("d")!.state.x < 0, `x ${bodies.get("d")!.state.x.toFixed(1)}, ${jam} ticks jammed`);
}

// ---------------------------------------------------------------------------
section("Analog input on the wire");
{
  const f = encodeInputFrame(7, { buttons: 0, yaw: 0, pitch: 0, drive: { throttle: 40, steer: -100 } });
  const back = parseInputMessage([f]);
  check("throttle and steering survive the round trip", back?.[0]?.input.drive?.throttle === 40 && back[0].input.drive.steer === -100 && back[0].target === undefined);
  check("plain and transform frames are unchanged", encodeInputFrame(1, IDLE).length === 4 && encodeInputFrame(1, IDLE, 3).length === 5 && parseInputMessage([[1, 0, 0, 0, 3]])?.[0]?.target === 3);
  const bad: unknown[][] = [[101, 0], [0, -101], [0.5, 0], [NaN, 0], ["1", 0], [0, null], [0, 0, 0]];
  check("out-of-range, fractional or non-numeric values are refused", bad.every((d) => parseInputMessage([[1, 0, 0, 0, ...d]]) === null));
}

// ---------------------------------------------------------------------------
section("C toggles rolling");
{
  const phys = createPhysicsWorld(TEST_LEVEL);
  const PROPS: PropInstance[] = PROP_TYPES.map((t, i) => ({ id: i, type: t.id, pos: [0, 0, 0], yaw: 0 }));
  const f: FormSpec = formSpec(PROPS, PROPS.findIndex((p) => p.type === "barrel"));
  const s = createMoveState(0, -f.centerToBase + PLAYER_SHAPE.skin, 3);
  const c = createFormCollider(phys, f, s.x, s.y, s.z);
  const run = (inp: MoveInput, n: number) => { for (let i = 0; i < n; i++) stepMovement(phys, c, s, inp, FIXED_DT, f.params); };
  run(IDLE, 15);
  run(input(Button.Roll), 30);
  check("C standing still does nothing yet", s.pose === POSE.upright);
  run(input(Button.Forward | Button.Roll), 40);
  check("keep holding C and move off: the barrel tips onto its side", s.pose === POSE.lying);
  run(input(Button.Forward | Button.Roll), 60);
  check("holding C keeps it rolling (holding is not a second press)", s.pose === POSE.lying);
  run(input(Button.Forward), 60);
  check("roll along with C released: still lying", s.pose === POSE.lying && speed(s) > 0.5);
  run(input(Button.Forward | Button.Roll), 30);
  check("press C again: it stands back up", s.pose === POSE.upright);
  run(input(Button.Forward | Button.Roll), 60);
  check("still holding C after standing up: it doesn't tip over again", s.pose === POSE.upright);
  run(input(Button.Forward), 5);
  run(input(Button.Forward | Button.Roll), 30);
  check("a fresh press while moving tips it over again", s.pose === POSE.lying);
}

// ---------------------------------------------------------------------------
section("Ride rules (server, real farm)");
{
  const bodies = new PlayerBodies();
  const tractor = new TractorSystem(bodies);
  const combat = new CombatSystem(bodies);
  type P = TractorPlayer & Combatant;
  const players = new Map<string, P>();
  let tick = 1000;
  const near = (dist: number, angle: number) => {
    const h = TRACTOR.home;
    for (let a = angle; a < angle + Math.PI * 2; a += 0.2) {
      const spot = findFreeSpot(bodies.phys, HUMAN_FORM, { x: h.x + Math.cos(a) * dist, y: 0.2 - HUMAN_FORM.centerToBase, z: h.z + Math.sin(a) * dist }, 0);
      if (spot && Math.hypot(spot.x - h.x, spot.z - h.z) <= dist + 0.3) return spot;
    }
    throw new Error("no free spot near the tractor");
  };
  /** A free standing spot within reach of wherever the tractor is parked now. */
  const beside = () => {
    const t = tractor.pose;
    for (let a = 0; a < Math.PI * 2; a += 0.15) {
      const spot = findFreeSpot(bodies.phys, HUMAN_FORM, { x: t.x + Math.cos(a) * 2.4, y: t.y - HUMAN_FORM.centerToBase + 0.2, z: t.z + Math.sin(a) * 2.4 }, 0);
      if (spot && Math.hypot(spot.x - t.x, spot.z - t.z) <= T.mountRange - 0.1) return spot;
    }
    throw new Error("no free spot beside the parked tractor");
  };
  const add = (id: string, role: "survivor" | "hunter", at: { x: number; y: number; z: number }) => {
    bodies.spawn(id, 0);
    bodies.setForm(id, role === "hunter" ? HUNTER_FORM : HUMAN_FORM, createMoveState(at.x, at.y, at.z), 0);
    for (let i = 0; i < 10; i++) bodies.step(id, IDLE, FIXED_DT);
    const p: P = { role, status: role === "survivor" ? "active" : "none", alive: true, connected: true, prop: NO_PROP, driving: false, tractorUsed: false, tractorFuel: 0, health: 100, protectedUntil: 0 };
    players.set(id, p);
    return p;
  };
  const a = add("A", "survivor", near(2.2, 0));
  const b = add("B", "survivor", near(2.2, Math.PI));
  const far = add("F", "survivor", near(8, 0));
  const hunter = add("H", "hunter", near(6, 1));

  check("out of a round, nobody can get on", tractor.refusal("A", a, null) === "phase");
  check("the hunter can't drive", tractor.refusal("H", hunter, "round") === "role");
  check("too far away: no", tractor.refusal("F", far, "round") === "far");
  a.prop = 3;
  check("a disguised survivor must return to normal first", tractor.refusal("A", a, "round") === "disguised");
  a.prop = NO_PROP;
  check("a survivor in reach can get on", tractor.inReach("A") && tractor.refusal("A", a, "round") === null);

  tractor.mount("A", a, tick);
  const body = bodies.get("A")!;
  check("getting on: the body becomes the tractor, at the tractor", body.form === TRACTOR_FORM && Math.hypot(body.state.x - TRACTOR.home.x, body.state.z - TRACTOR.home.z) < 1e-3 && a.driving && a.tractorUsed && a.tractorFuel === T.fuelTicks);
  check("nobody else can get on while it's driven", tractor.refusal("B", b, "round") === "busy");
  // The driver stays on the ground (spawned on the tractor's base) and doesn't fall through.
  for (let i = 0; i < 30; i++) bodies.step("A", IDLE, FIXED_DT);
  check("it rests on the barn floor", Math.abs(body.state.y + TRACTOR_FORM.centerToBase - TRACTOR.home.y) < 0.1 && body.state.grounded, `base ${(body.state.y + TRACTOR_FORM.centerToBase).toFixed(3)}`);

  // Drive a little: the fuel burns; the room's pose follows the driver.
  for (let i = 0; i < 120; i++) {
    bodies.step("A", input(Button.Forward, TRACTOR.home.heading), FIXED_DT);
    tractor.update(tick++, players);
  }
  check("fuel burns one tick per tick", a.tractorFuel === T.fuelTicks - 120);
  check("while driven, the tractor is where the driver is", Math.abs(tractor.pose.x - body.state.x) < 1e-6 && Math.abs(tractor.pose.z - body.state.z) < 1e-6);
  const moved = Math.hypot(tractor.pose.x - TRACTOR.home.x, tractor.pose.z - TRACTOR.home.z);
  check("it actually drove out of its spot", moved > 1, `${moved.toFixed(2)} m`);

  // Fuel runs out: the ride ends, the driver steps off beside it, can't get back on.
  let end = null;
  for (let i = 0; i < T.fuelTicks && !end; i++) end = tractor.update(tick++, players);
  check(`after ${T.fuelTicks / 60} s the fuel runs out and the ride ends`, end?.reason === "fuel" && end.id === "A" && tractor.driver === null && !a.driving);
  const sa = bodies.get("A")!;
  check("the driver steps off beside it in normal form", sa.form === HUMAN_FORM && Math.hypot(sa.state.x - tractor.pose.x, sa.state.z - tractor.pose.z) > 1.0);
  check("once per round: the same survivor can't drive it again", tractor.refusal("A", a, "round") === "used" || tractor.refusal("A", a, "round") === "far");
  check("the tractor stays where it was left", Math.hypot(tractor.pose.x - TRACTOR.home.x, tractor.pose.z - TRACTOR.home.z) > 1);

  // A teammate takes it from there.
  const spotB = beside();
  bodies.setForm("B", HUMAN_FORM, createMoveState(spotB.x, spotB.y, spotB.z), tick);
  check("a teammate who hasn't had their ride can take it from where it was left", tractor.refusal("B", b, "round") === null);
  tractor.mount("B", b, tick);

  // The hunter hits it once: 45 damage and the driver is off.
  const bb = bodies.get("B")!;
  const hs = bodies.get("H")!;
  const dirX = Math.cos(0.4), dirZ = Math.sin(0.4);
  const hunterAt = { x: bb.state.x + dirX * (TRACTOR_FORM.shape.radius + 0.9), z: bb.state.z + dirZ * (TRACTOR_FORM.shape.radius + 0.9) };
  const spotH = findFreeSpot(bodies.phys, HUNTER_FORM, { x: hunterAt.x, y: bb.state.y + TRACTOR_FORM.centerToBase - HUNTER_FORM.centerToBase + 0.1, z: hunterAt.z }, 0)!;
  bodies.setForm("H", HUNTER_FORM, createMoveState(spotH.x, spotH.y, spotH.z), tick);
  for (let i = 0; i < 10; i++) bodies.step("H", IDLE, FIXED_DT);
  // Look at the tractor (yaw 0 faces -Z: yaw = atan2(-dx, -dz)).
  const dx = bb.state.x - hs.state.x, dz = bb.state.z - hs.state.z;
  const vBefore = { x: bb.state.vx, z: bb.state.vz };
  hunter.role = "hunter";
  const hit = combat.swing("H", { buttons: Button.Attack, yaw: Math.atan2(-dx, -dz), pitch: -0.2 }, tick, players, true);
  check(`one hunter hit on the tractor deals ${T.knockOffDamage} damage to the driver`, hit.ok && hit.victim === "B" && hit.damage === T.knockOffDamage && b.health === 100 - T.knockOffDamage,
    hit.ok ? `victim ${hit.victim}, ${hit.damage} damage` : `swing refused: ${hit.reason}`);
  check("the tractor itself isn't shoved (the room throws the driver clear after the dismount)", bb.state.vx === vBefore.x && bb.state.vz === vBefore.z);
  const off = tractor.dismount(b, tick);
  check("and knocks them off", off !== null && !b.driving && bodies.get("B")!.form === HUMAN_FORM && tractor.driver === null);

  // A driver who stops being an active survivor (escaped, left...) gets off.
  const c2 = add("C", "survivor", near(2.2, 0));
  const spotC = beside();
  bodies.setForm("C", HUMAN_FORM, createMoveState(spotC.x, spotC.y, spotC.z), tick);
  if (tractor.refusal("C", c2, "round") === null) {
    tractor.mount("C", c2, tick);
    c2.status = "escaped";
    const out = tractor.update(tick++, players);
    check("a driver who escapes (or drops out) leaves the tractor parked", out?.reason === "out" && tractor.driver === null && !c2.driving);
  } else check("a third survivor could reach the tractor for the drop-out check", false, String(tractor.refusal("C", c2, "round")));

  // Warm-up (lobby): anyone without a role, as often as they like; a role ends the ride.
  tractor.reset(players, tick);
  const w = add("W", "survivor", near(2.2, 0.5));
  w.role = "none"; w.status = "none"; w.tractorUsed = false;
  check("warm-up: a player in the lobby can get on", tractor.refusal("W", w, "warmup") === null);
  tractor.mount("W", w, tick, true);
  check("a warm-up ride doesn't use up the round's ride", w.driving && !w.tractorUsed);
  for (let i = 0; i < 30; i++) { bodies.step("W", IDLE, FIXED_DT); tractor.update(tick++, players); }
  check("the warm-up ride carries on (no round status needed)", tractor.driver === "W");
  tractor.dismount(w, tick);
  const spotW = beside();
  bodies.setForm("W", HUMAN_FORM, createMoveState(spotW.x, spotW.y, spotW.z), tick);
  check("warm-up: get straight back on, as often as you like", tractor.refusal("W", w, "warmup") === null);
  tractor.mount("W", w, tick, true);
  w.role = "survivor"; w.status = "active";
  const ended = tractor.update(tick++, players);
  check("a warm-up ride ends when the player gets a role (the match starts)", ended?.reason === "out" && tractor.driver === null);
  hunter.role = "hunter";
  check("the round's hunter can't take a warm-up ride either", tractor.refusal("H", hunter, "warmup") === "role" || tractor.refusal("H", hunter, "warmup") === "far");

  // New round: back home.
  tractor.reset(players, tick);
  check("a new round puts it back in the barn, nobody driving", tractor.driver === null && tractor.pose.x === TRACTOR.home.x && tractor.pose.z === TRACTOR.home.z && tractor.pose.heading === TRACTOR.home.heading);
  // Parked, it is solid: a ray across it hits its box.
  const h = TRACTOR.home;
  const ray = new RAPIER.Ray({ x: h.x, y: 1, z: h.z + 6 }, { x: 0, y: 0, z: -1 });
  const blocked = bodies.phys.world.castRay(ray, 5.5, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
  check("parked, it is a solid obstacle", blocked !== null && blocked.timeOfImpact < 5.5);
}

console.log(failures === 0 ? "\nAll tractor checks passed." : `\n${failures} tractor check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
