/**
 * The broken pickup:
 *   npm run test:truck
 *
 * Its own rules on the real farm, with the server's TruckSystem wired as NiddyRoom wires it
 * (driving itself is the tractor's shared step, covered by test:tractor): one ride a round for
 * everyone, 30 s, then the engine is dead; in the lobby it comes back after a rest.
 */
import RAPIER from "@dimforge/rapier3d-compat";
import {
  BALANCE, Button, FARM_MAP, FIXED_DT, HUMAN_FORM, NO_PROP, TRUCK, TRUCK_FORM, createMoveState, findFreeSpot, initPhysics, type MoveInput,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { TractorSystem, type TractorPlayer } from "../server/src/systems/TractorSystem.js";
import { TruckSystem } from "../server/src/systems/TruckSystem.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const T = BALANCE.truck;
const input = (buttons: number): MoveInput => ({ buttons, yaw: 0, pitch: 0 });
const bodies = new PlayerBodies();
const truck = new TruckSystem(bodies);
const tractor = new TractorSystem(bodies);
const players = new Map<string, TractorPlayer>();
let tick = 100;

const add = (id: string, role = "survivor"): TractorPlayer => {
  bodies.spawn(id, 0);
  const p: TractorPlayer = { role, status: role === "survivor" ? "active" : "none", alive: true, connected: true, prop: NO_PROP, driving: false, tractorUsed: false, tractorFuel: 0 };
  players.set(id, p);
  return p;
};
/** Stands a player within reach of wherever the truck is parked, at angle `from` or the next free one. */
const walkTo = (id: string, from = 0) => {
  const t = truck.pose;
  for (let a = from; a < from + Math.PI * 2; a += 0.15) {
    const s = findFreeSpot(bodies.phys, HUMAN_FORM, { x: t.x + Math.cos(a) * 2.4, y: t.y - HUMAN_FORM.centerToBase + 0.2, z: t.z + Math.sin(a) * 2.4 }, 0);
    if (s && Math.hypot(s.x - t.x, s.z - t.z) <= T.mountRange - 0.1) { bodies.setForm(id, HUMAN_FORM, createMoveState(s.x, s.y, s.z), tick); return; }
  }
  throw new Error("no free spot beside the truck");
};
/** Drives `id` for `n` ticks; stops early when the ride ends. */
const drive = (id: string, n: number, buttons: number) => {
  for (let i = 0; i < n; i++) {
    bodies.step(id, input(buttons), FIXED_DT);
    const end = truck.update(tick++, players);
    if (end) return end;
  }
  return null;
};
const top = () => {
  const hit = bodies.phys.world.castRay(new RAPIER.Ray({ x: truck.pose.x, y: 6, z: truck.pose.z }, { x: 0, y: -1, z: 0 }), 6, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS);
  return hit ? 6 - hit.timeOfImpact : 0;
};

check("no prop waits inside the parked truck", FARM_MAP.props.every((p) => {
  const dx = p.pos[0] - TRUCK.home.x, dz = p.pos[2] - TRUCK.home.z, s = Math.sin(TRUCK.home.heading), c = Math.cos(TRUCK.home.heading);
  return Math.abs(dx * c - dz * s) > 1.1 || Math.abs(dx * s + dz * c) > 2.5;
}));
check("parked, it is solid up to the cab roof", Math.abs(top() - TRUCK.height) < 0.05, `${top().toFixed(2)} m`);

const a = add("A"), b = add("B"), h = add("H", "hunter");
for (const id of ["A", "B", "H"]) walkTo(id);
check("the hunter can't drive it", truck.refusal("H", h, "round") === "role");
check("a survivor in reach can, even after a tractor ride", (a.tractorUsed = true) && truck.refusal("A", a, "round") === null);
truck.mount("A", a, tick);
const A = bodies.get("A")!;
check("the body becomes the truck", A.form === TRUCK_FORM && a.driving && a.truck === true && a.tractorFuel === T.fuelTicks);
check("it isn't the tractor's ride", tractor.driver === null && !b.tractorUsed);
check("nobody else can take it meanwhile", truck.refusal("B", b, "round") === "busy");
let fastest = 0;
for (let i = 0; i < 270; i++) { drive("A", 1, Button.Forward); fastest = Math.max(fastest, Math.hypot(A.state.vx, A.state.vz)); }
const went = Math.hypot(truck.pose.x - TRUCK.home.x, truck.pose.z - TRUCK.home.z);
check("straight ahead it drives out of its spot into the yard", went > 8, `${went.toFixed(1)} m, top ${fastest.toFixed(1)} m/s`);
check("quicker than the hunter's sprint, slower than the tractor", fastest > BALANCE.hunter.sprintSpeed && fastest <= T.maxSpeed && T.maxSpeed < BALANCE.tractor.maxSpeed);
const end = drive("A", T.fuelTicks - 270, 0);
check(`the engine dies ${T.fuelTicks / 60} s after it started, not before`, end?.reason === "fuel" && a.tractorFuel === 0 && truck.dead && T.fuelTicks === 1800);
check("the driver is out, on foot beside it", A.form === HUMAN_FORM && !a.driving && !a.truck && Math.hypot(A.state.x - truck.pose.x, A.state.z - truck.pose.z) > 1.2);
walkTo("A"); walkTo("B");
check("it is dead for everyone, not only its driver", truck.refusal("A", a, "round") === "dead" && truck.refusal("B", b, "round") === "dead");
for (let i = 0; i < 3 * T.warmupRestTicks; i++) truck.update(tick++, players);
check("...and stays dead for the round", truck.refusal("B", b, "round") === "dead");

truck.reset(players, tick);
check("a new round: back home, running again", !truck.dead && truck.pose.x === TRUCK.home.x && truck.pose.heading === TRUCK.home.heading);
for (const [how, stop] of [["getting off early", () => truck.dismount(b, tick)], ["escaping", () => { b.status = "escaped"; return truck.update(tick++, players); }], ["leaving the room", () => { players.delete("B"); return truck.update(tick++, players); }]] as const) {
  truck.reset(players, tick);
  b.status = "active";
  walkTo("B");
  truck.mount("B", b, tick);
  drive("B", 20, Button.Forward);
  check(`${how} kills the engine too`, stop() !== null && truck.dead && truck.driver === null);
}
players.set("B", b); b.driving = false; b.truck = false; b.status = "active";

// A bystander run over as it stops must be able to walk out of the parked wreck.
for (const [along, across] of [[0, 0], [1.7, 0], [-1.7, 0.3]] as const) {
  truck.reset(players, tick);
  walkTo("A");
  truck.mount("A", a, tick);
  drive("A", 90, Button.Forward);
  drive("A", 120, 0);
  const t = truck.pose, s = Math.sin(t.heading), c = Math.cos(t.heading);
  bodies.setForm("B", HUMAN_FORM, createMoveState(t.x + s * along + c * across, t.y - HUMAN_FORM.centerToBase, t.z + c * along - s * across), tick);
  truck.dismount(a, tick);
  const B = bodies.get("B")!;
  let free = 0;
  for (let k = 0; k < 4; k++) {
    const from = { ...B.state };
    for (let i = 0; i < 120; i++) bodies.step("B", { buttons: Button.Forward, yaw: (k * Math.PI) / 2, pitch: 0 }, FIXED_DT);
    free = Math.max(free, Math.hypot(B.state.x - from.x, B.state.z - from.z));
  }
  check(`someone under it (${along} m along) as it parks isn't stuck in it`, free > 3, `walked ${free.toFixed(1)} m`);
}

// Lobby warm-up.
truck.reset(players, tick);
const w = add("W", "none");
walkTo("W");
check("warm-up: anyone in the lobby can drive it", truck.refusal("W", w, "warmup") === null);
truck.mount("W", w, tick, true);
check("warm-up: the same 30 s", drive("W", T.fuelTicks + 5, 0)?.reason === "fuel" && truck.dead);
walkTo("W");
check("warm-up: dead at first", truck.refusal("W", w, "warmup") === "dead");
for (let i = 0; i <= T.warmupRestTicks; i++) truck.update(tick++, players);
check(`warm-up: it can be cranked again after ${T.warmupRestTicks / 60} s`, truck.refusal("W", w, "warmup") === null);
truck.mount("W", w, tick, true);
w.role = "survivor"; w.status = "active";
check("the match starting ends a warm-up ride", truck.update(tick++, players)?.reason === "out");
truck.reset(players, tick);
check("...and the round gets a truck that runs", !truck.dead);

console.log(failures === 0 ? "\nAll truck checks passed." : `\n${failures} truck check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
