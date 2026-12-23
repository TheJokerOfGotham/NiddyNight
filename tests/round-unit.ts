/**
 * Round mechanics, unit-tested in the real farm physics (no server):  npm run test:round
 *
 * RoundSystem: machine work (range, line of sight, interruption by movement,
 * damage or letting go, two workers, progress kept), the escape doors
 * unlocking at 5 of 7 (every combination), skill checks (timing judged on the
 * input frame, success, failure, no press, interruptions, difficulty, two
 * workers), downing and pick-up (range, walls, interruption, one capturer),
 * carrying (locking up at any prison with room, struggling free, the hunter
 * dropping them, no second pick-up), four prisons (rescue per prison, oldest
 * first, second capture and timeout are permanent, full prisons), getting up
 * when left downed, the escape gates (powered at five machines, each opened at
 * its switch in 30 s, progress kept), escape through an open gate only,
 * disconnects and the round ending mid-channel.
 */
import {
  BALANCE, Button, DEFAULT_TIMING, FARM_MAP, FIXED_DT, HOUSE, HUNTER_FORM, createMoveState, formSpec, initPhysics, moveParams,
  insideRect, type RoundEventMessage, type SkillCheckMessage, type SurvivorStatus, type Vec3,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { RoundSystem, type RoundEffects, type RoundPlayer } from "../server/src/systems/RoundSystem.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
const T = DEFAULT_TIMING;
const sites = FARM_MAP.round;

function world(opts: { skillChecks?: boolean } = {}) {
  const bodies = new PlayerBodies();
  const round = new RoundSystem(bodies, sites, T);
  round.skillChecksEnabled = opts.skillChecks ?? false;
  /** Input frame sequence per player (one frame per tick, like a steady client). */
  const seqs = new Map<string, number>();
  /** Frames that press E (rising edge), per player. */
  const presses = new Map<string, Set<number>>();
  /** Skill checks received, per player; `answer` makes the harness press like a player would. */
  const checks = new Map<string, SkillCheckMessage[]>();
  const privates: Array<{ id: string; e: RoundEventMessage }> = [];
  let answer: "auto" | "none" = "auto";
  const players = new Map<string, RoundPlayer>();
  const holding = new Set<string>();
  const events: RoundEventMessage[] = [];
  const calls: string[] = [];
  let tick = 1000;
  const fx: RoundEffects = {
    capture: (id, slot) => { calls.push(`capture:${id}`); bodies.setForm(id, formSpec(FARM_MAP.props, -1), createMoveState(), 0); place(id, slot); },
    release: (id, near) => { calls.push(`release:${id}`); place(id, [near[0], near[1], near[2]]); },
    remove: (id) => calls.push(`remove:${id}`),
    event: (e) => events.push(e),
    private: (id, e) => { privates.push({ id, e }); events.push(e); },
    skillCheck: (id, msg) => { if (!checks.has(id)) checks.set(id, []); checks.get(id)!.push(msg); },
    decoyFound: (id) => calls.push(`decoy:${id}`),
    pickUp: (id) => calls.push(`pickup:${id}`),
  };
  const input = (id: string) => {
    const seq = seqs.get(id) ?? 0;
    let pressed: number | null = presses.get(id)?.has(seq) ? seq : null;
    const c = checks.get(id)?.at(-1);
    if (pressed === null && answer === "auto" && c && round.checkOf(id)?.id === c.id) {
      const mid = c.windowStart + c.windowSize / 2;
      if (RoundSystem.needle(c, seq) >= mid) pressed = seq;
    }
    return { holding: holding.has(id), pressedSeq: pressed, seq };
  };
  const place = (id: string, feet: Vec3) => {
    bodies.placeAt(id, feet, 0);
    for (let i = 0; i < 10; i++) bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
  };
  const add = (id: string, role: "hunter" | "survivor", feet: Vec3, status: SurvivorStatus = role === "survivor" ? "active" : "none") => {
    bodies.spawn(id, 0);
    place(id, feet);
    players.set(id, { role, status, alive: true, connected: true, health: BALANCE.survivor.maxHealth, captures: 0, action: "", actionProgress: 0, protectedUntil: 0 });
    return players.get(id)!;
  };
  const run = (ticks: number, active = true) => {
    for (let i = 0; i < ticks; i++) {
      for (const id of players.keys()) seqs.set(id, (seqs.get(id) ?? 0) + 1);
      round.update(tick++, players, input, active, fx);
    }
  };
  const press = (id: string, seq: number) => { if (!presses.has(id)) presses.set(id, new Set()); presses.get(id)!.add(seq); };
  return {
    bodies, round, players, holding, events, calls, add, place, run, fx, checks, privates, press,
    seq: (id: string) => seqs.get(id) ?? 0,
    set answer(a: "auto" | "none") { answer = a; },
    get tick() { return tick; },
  };
}
const at = (v: Vec3, dx = 0, dz = 0): Vec3 => [v[0] + dx, v[1], v[2] + dz];
/** The hunter, carrying someone, lets go of E, walks to a prison's lock and holds E there until they're locked in. */
function jail(w: ReturnType<typeof world>, hid: string, prison: number) {
  w.holding.delete(hid);
  w.run(1);
  w.place(hid, sites.prisons[prison]!.lock.stand);
  w.holding.add(hid);
  w.run(T.imprisonTicks + 1);
  w.holding.delete(hid);
}
/** Down a survivor next to a fresh hunter, pick them up and lock them in `prison`; the hunter leaves. */
function downAndJail(w: ReturnType<typeof world>, id: string, prison: number, from: Vec3 = [-1, 0, -8]) {
  const v = w.players.get(id) ?? w.add(id, "survivor", from);
  w.place(id, from);
  const hid = `H-${id}-${w.tick}`;
  w.add(hid, "hunter", [from[0], 0, from[2] + 1.4]);
  w.round.down(id, v, w.tick, w.fx);
  w.holding.add(hid);
  w.run(T.captureTicks + 1);
  jail(w, hid, prison);
  w.players.delete(hid);
  return v;
}
const fuse = sites.objectives[0]!, generator = sites.objectives[1]!, auger = sites.objectives[2]!, pump = sites.objectives[3]!;

// ------------------------------------------------------------------ objectives
section("Objectives");
{
  const w = world();
  const s = w.add("S", "survivor", fuse.stand);
  w.run(60);
  check("standing at a station without holding E does nothing", w.round.objectives[0]!.work === 0 && s.action === "");
  w.holding.add("S");
  w.run(T.objectiveWorkTicks - 1);
  const almost = w.round.objectives[0]!.done;
  check("holding E works on the station, with progress shown", !almost && s.action === "objective" && s.actionProgress > 0.99, `progress ${(s.actionProgress * 100).toFixed(0)}% after ${((T.objectiveWorkTicks - 1) / 60).toFixed(1)} s`);
  w.run(1);
  check(`the station completes after ${T.objectiveWorkTicks / 60} s`, w.round.objectives[0]!.done && w.events.some((e) => e.kind === "objective_done" && e.objective === 0) && s.action === "");
  w.run(60);
  check("a finished station can't be worked again", s.action === "" && w.round.objectives[0]!.work === T.objectiveWorkTicks);
}
{
  const w = world();
  const s = w.add("S", "survivor", at(fuse.stand, 0, 2.6)); // in the kitchen, 2.6 m away
  w.holding.add("S");
  w.run(60);
  check("out of range: no progress", w.round.objectives[0]!.work === 0 && s.action === "", `${BALANCE.objectives.range} m range`);
  const o = w.add("O", "survivor", [-7.4, 0, 9.2]); // outside, behind the kitchen's east wall, 1.5 m from the stand
  w.holding.add("O");
  w.run(60);
  check("through a wall: no progress (line of sight)", w.round.objectives[0]!.work === 0 && o.action === "");
}
{
  const w = world();
  const s = w.add("S", "survivor", generator.stand);
  w.holding.add("S");
  w.run(120);
  const work1 = w.round.objectives[1]!.work;
  w.place("S", at(generator.stand, -0.6)); // step away 0.6 m
  w.run(1);
  check("moving interrupts the work; progress is kept", s.action === "" && w.round.objectives[1]!.work === work1, `kept ${(work1 / 60).toFixed(1)} s of work`);
  w.place("S", generator.stand);
  w.run(30);
  const stillHeld = s.action === "";
  w.holding.delete("S");
  w.run(1);
  w.holding.add("S");
  w.run(60);
  check("after an interruption E must be pressed again; then work resumes where it stopped", stillHeld && w.round.objectives[1]!.work === work1 + 60);
  s.health -= 34;
  w.run(1);
  check("taking damage interrupts the work", s.action === "" && w.round.objectives[1]!.work === work1 + 60);
  w.run(10);
  w.holding.delete("S");
  w.run(1);
  check("letting go of E stops it", s.action === "");
}
{
  // Two survivors at one station at the same time.
  const w = world();
  const a = w.add("A", "survivor", auger.stand);
  const b = w.add("B", "survivor", at(auger.stand, 0.5, 0.2));
  w.holding.add("A");
  w.holding.add("B");
  w.run(120);
  const working = [a, b].filter((p) => p.action === "objective").length;
  const expect = 120 * 2 * BALANCE.objectives.pairRate;
  check(`two survivors on one machine: both work it, ${BALANCE.objectives.pairRate} each (faster, not twice as fast)`, working === 2 && Math.abs(w.round.objectives[2]!.work - expect) < 1e-6 && w.round.objectives[2]!.workers === 2, `work ${w.round.objectives[2]!.work.toFixed(1)} ticks after 120`);
  // More hands: up to maxWorkers, each at pairRate.
  const extra = [at(auger.stand, -0.4, 0.3), at(auger.stand, 0.3, -0.5), at(auger.stand, -0.5, -0.4), at(auger.stand, 0.6, -0.1)];
  const more: ReturnType<typeof w.add>[] = [];
  for (let i = 0; i < extra.length; i++) { const p = w.add(`C${i}`, "survivor", extra[i]!); w.holding.add(`C${i}`); more.push(p); }
  const before = w.round.objectives[2]!.work;
  w.run(30);
  const max = BALANCE.objectives.maxWorkers;
  const group = [a, b, ...more].filter((p) => p.action === "objective").length;
  const gained = w.round.objectives[2]!.work - before;
  check(`more survivors join up to ${max}, each ${BALANCE.objectives.pairRate}; the next can't join`, group === max && w.round.objectives[2]!.workers === max && Math.abs(gained - 30 * max * BALANCE.objectives.pairRate) < 1e-6 && more[more.length - 1]!.action === "",
    `${group} working, +${gained.toFixed(1)} work in 30 ticks`);
  const solo = BALANCE.objectives.workTicks / 60;
  check("repair time: 90 s alone, shorter with every extra worker", solo === 90 && [2, 3, 4].every((n, k, a) => solo / (n * BALANCE.objectives.pairRate) < (k === 0 ? solo : solo / (a[k - 1]! * BALANCE.objectives.pairRate))),
    [1, 2, 3, 4].map((n) => `${n}: ${(n === 1 ? solo : solo / (n * BALANCE.objectives.pairRate)).toFixed(1)} s`).join(", "));
}
{
  // Machines are repaired by hand: only in human form.
  const w = world();
  const s = w.add("S", "survivor", pump.stand);
  const sack = FARM_MAP.props.find((p) => p.type === "sack")!.id;
  const f = formSpec(FARM_MAP.props, sack);
  const human = formSpec(FARM_MAP.props, -1);
  const standAs = (form: typeof f) => w.bodies.setForm("S", form, createMoveState(pump.stand[0], pump.stand[1] - form.centerToBase + 0.02, pump.stand[2]), 0);
  standAs(f);
  w.run(10);
  w.holding.add("S");
  w.run(60);
  check("a survivor disguised as a prop can't work on a machine", s.action === "" && w.round.objectives[3]!.work === 0);
  w.holding.delete("S");
  standAs(human);
  w.run(10);
  w.holding.add("S");
  w.run(60);
  check("back in human form, the same survivor can", s.action === "objective" && w.round.objectives[3]!.work === 60);
  standAs(f);
  w.run(30);
  check("disguising mid-repair stops the work; progress is kept", s.action === "" && w.round.objectives[3]!.work === 60, `work ${w.round.objectives[3]!.work}`);
}
{
  // Escape unlocks at the required count.
  const w = world();
  w.add("S", "survivor", fuse.stand);
  w.holding.add("S");
  for (const [i, st] of sites.objectives.entries()) {
    if (i === BALANCE.objectives.required) break;
    w.holding.delete("S");
    w.place("S", st.stand);
    w.run(1);
    w.holding.add("S");
    w.run(T.objectiveWorkTicks + 2);
  }
  check(`the gate switches get power when ${BALANCE.objectives.required} of ${sites.objectives.length} machines are done; the gates stay shut`, w.round.objectivesDone === BALANCE.objectives.required && w.round.gatesPowered && !w.round.escapeOpen && w.events.filter((e) => e.kind === "gates_powered").length === 1 && !w.events.some((e) => e.kind === "escape_open"));
}

// ------------------------------------------------------------------ downed and capture
section("Downed and capture");
{
  const w = world();
  const v = w.add("V", "survivor", [-1, 0, -8]);
  const h = w.add("H", "hunter", [-1, 0, -6.6]);
  w.round.down("V", v, w.tick, w.fx);
  check("zero health: downed, and teammates are told", v.status === "downed" && v.health === 0 && w.events.some((e) => e.kind === "downed" && e.who === "V"));
  w.holding.add("H");
  w.run(T.captureTicks);
  check("a single E press picks a downed survivor up at once: carried, not yet captured", T.captureTicks <= 1 && v.status === "carried" && v.captures === 0 && w.round.carriedBy("H") === "V" && w.calls.includes("pickup:V") && !w.calls.includes("capture:V") && w.events.some((e) => e.kind === "picked_up" && e.who === "V"));
  w.run(600);
  check("still carried 10 s later (keeping E held does nothing more)", v.status === "carried" && h.action === "");
  const d2 = w.add("D2", "survivor", [-1.4, 0, -7.4]);
  w.round.down("D2", d2, w.tick, w.fx);
  w.holding.delete("H");
  w.run(1);
  w.holding.add("H");
  w.run(T.captureTicks + 5);
  check("while carrying, the hunter can't pick up a second survivor", d2.status === "downed" && h.action === "");
  w.place("H", at(sites.prisons[0]!.lock.stand, 0, 0));
  w.holding.delete("H");
  w.run(1);
  w.holding.add("H");
  w.run(T.imprisonTicks - 1);
  const mid2 = h.action === "imprison" && v.status === "carried";
  w.run(1);
  const vb = w.bodies.get("V")!.state;
  const area = sites.prisons[0]!.area;
  check(`holding E at a prison lock for ${T.imprisonTicks / 60} s locks them in: captured`, mid2 && v.status === "captured" && v.captures === 1 && w.round.prisonOf("V") === 0 && w.round.carriedBy("H") === null && w.calls.includes("capture:V") && w.events.some((e) => e.kind === "captured" && e.prison === 0) && insideRect(area, vb.x, vb.z), `at (${vb.x.toFixed(2)}, ${vb.z.toFixed(2)})`);
}
{
  // Carrying, the hunter can walk past a prison and pick another one; the survivor can't be locked up from afar.
  const w = world();
  const v = w.add("V", "survivor", [-1, 0, -8]);
  const h = w.add("H", "hunter", [-1, 0, -6.6]);
  w.round.down("V", v, w.tick, w.fx);
  w.holding.add("H");
  w.run(T.captureTicks + 1);
  w.holding.delete("H");
  w.run(1);
  w.holding.add("H");
  w.run(T.imprisonTicks + 5);
  check("away from every prison lock, holding E doesn't lock them up", v.status === "carried" && h.action === "");
  jail(w, "H", 2);
  check("the hunter can take them to any prison (the orchard pen here)", v.status === "captured" && w.round.prisonOf("V") === 2);
}
{
  // Carrying, a fresh E press away from a prison puts the survivor down: still downed, get-up time from zero.
  const w = world();
  const v = w.add("V", "survivor", [-1, 0, -8]);
  const h = w.add("H", "hunter", [-1, 0, -6.6]);
  w.round.down("V", v, w.tick, w.fx);
  w.run(120);
  w.holding.add("H");
  w.run(T.captureTicks + 1);
  w.holding.delete("H");
  w.run(1);
  w.holding.add("H");
  w.press("H", w.seq("H") + 1);
  const tPut = w.tick;
  w.run(1);
  const vb = w.bodies.get("V")!.state, hb = w.bodies.get("H")!.state;
  check("carrying, pressing E away from a prison puts the survivor down: still downed, their get-up time restarted", v.status === "downed" && v.health === 0 && w.round.carriedBy("H") === null && w.round.downedTickOf("V") === tPut && w.round.recoverTickOf("V") === tPut + T.downedRecoverTicks && w.round.grabbedOn("H", tPut) && h.action === "" && w.events.some((e) => e.kind === "put_down" && e.who === "V") && Math.hypot(vb.x - hb.x, vb.z - hb.z) < 3);
  w.run(30);
  check("keeping E held after putting them down doesn't pick them up again", v.status === "downed");
  w.holding.delete("H");
  w.run(1);
  w.holding.add("H");
  w.run(T.captureTicks);
  check("the next press picks them up again", v.status === "carried" && w.round.carriedBy("H") === "V");
  w.place("H", sites.prisons[0]!.lock.stand);
  w.holding.delete("H");
  w.run(1);
  w.holding.add("H");
  w.press("H", w.seq("H") + 1);
  w.run(1);
  check("at a prison lock, the press starts locking them up instead of putting them down", v.status === "carried" && h.action === "imprison");
}
{
  // Put down, then left alone: they get up a full downed time after being put down.
  const w = world();
  const v = w.add("V", "survivor", [-1, 0, -8]);
  w.add("H", "hunter", [-1, 0, -6.6]);
  w.round.down("V", v, w.tick, w.fx);
  w.holding.add("H");
  w.run(T.captureTicks + 1);
  w.holding.delete("H");
  w.run(1);
  w.holding.add("H");
  w.press("H", w.seq("H") + 1);
  w.run(1);
  w.holding.delete("H");
  w.place("H", [-1, 0, 6]);
  w.run(T.downedRecoverTicks - 2);
  const stillDown = v.status === "downed";
  w.run(2);
  check(`put down, a survivor gets up ${T.downedRecoverTicks / 60} s later, not sooner`, stillDown && v.status === "active" && v.health === BALANCE.downed.recoverHealth);
}
{
  // Carried too long: they struggle free beside the hunter.
  const w = world();
  const v = w.add("V", "survivor", [-1, 0, -8]);
  w.add("H", "hunter", [-1, 0, -6.6]);
  w.round.down("V", v, w.tick, w.fx);
  w.holding.add("H");
  w.run(T.captureTicks + 1);
  w.holding.delete("H");
  w.run(T.carryMaxTicks - 2);
  const still = v.status === "carried";
  w.run(2);
  const vb = w.bodies.get("V")!.state, hb = w.bodies.get("H")!.state;
  check(`carried for ${T.carryMaxTicks / 60} s without being locked up, a survivor struggles free beside the hunter`, still && v.status === "active" && v.health === BALANCE.carry.freedHealth && v.protectedUntil > w.tick && w.round.carriedBy("H") === null && w.events.some((e) => e.kind === "wriggled_free" && e.who === "V") && Math.hypot(vb.x - hb.x, vb.z - hb.z) < 3, `${Math.hypot(vb.x - hb.x, vb.z - hb.z).toFixed(2)} m from the hunter`);
}
{
  // The hunter is slower while carrying, and back to normal on the very next step however it ends.
  // Steps as the room does (NiddyRoom.stepBody): the slowdown is decided afresh each step.
  const W = Button.Forward, S = Button.Forward | Button.Sprint;
  /** Speed (m/s) the hunter settles at in the open yard. */
  const pace = (w: ReturnType<typeof world>, buttons: number) => {
    w.bodies.placeAt("H", [0, 0, -13], Math.PI);
    const step = () => w.bodies.step("H", { buttons, yaw: Math.PI, pitch: 0 }, FIXED_DT, false, w.round.carriedBy("H") !== null)!;
    for (let i = 0; i < 40; i++) step();
    const z0 = w.bodies.get("H")!.state.z;
    for (let i = 0; i < 30; i++) step();
    return (w.bodies.get("H")!.state.z - z0) * 2;
  };
  const grab = () => {
    const w = world();
    const v = w.add("V", "survivor", [-1, 0, -8]);
    w.add("H", "hunter", [-1, 0, -6.6]);
    w.bodies.setForm("H", HUNTER_FORM, { ...w.bodies.get("H")!.state }, 0);
    w.round.down("V", v, w.tick, w.fx);
    w.holding.add("H");
    w.run(T.captureTicks + 1);
    w.holding.delete("H");
    w.run(1);
    return { w, v };
  };
  const put = (w: ReturnType<typeof world>) => { w.holding.add("H"); w.press("H", w.seq("H") + 1); w.run(1); w.holding.delete("H"); w.run(1); };
  const H = BALANCE.hunter, near = (a: number, b: number) => Math.abs(a - b) < 0.02;
  const { w } = grab();
  const slow = pace(w, W), slowSprint = pace(w, S);
  check("carrying, the hunter moves at BALANCE.carry.speedFactor of either speed", w.round.carriedBy("H") === "V" && near(slow, H.walkSpeed * BALANCE.carry.speedFactor) && near(slowSprint, H.sprintSpeed * BALANCE.carry.speedFactor),
    `walk ${slow.toFixed(2)} of ${H.walkSpeed}, sprint speed (masked in play) ${slowSprint.toFixed(2)} of ${H.sprintSpeed} m/s`);
  const ends: Array<[string, (g: ReturnType<typeof grab>) => void]> = [
    ["put down", ({ w }) => put(w)],
    ["locked up", ({ w }) => jail(w, "H", 0)],
    ["head-jump", ({ w }) => { w.round.dropCarried("H", w.tick, w.players, w.fx, "jump_rescue"); }],
    ["struggled free", ({ w }) => w.run(T.carryMaxTicks)],
    ["survivor left", ({ w }) => { w.players.delete("V"); w.round.forget("V"); }],
    ["round over", ({ w }) => w.round.reset()],
  ];
  const after = ends.map(([name, end]) => {
    const g = grab();
    pace(g.w, W);
    end(g);
    const same = moveParams(HUNTER_FORM, false, g.w.round.carriedBy("H") !== null) === HUNTER_FORM.params;
    return { name, same, walk: pace(g.w, W), sprint: pace(g.w, S) };
  });
  check("normal speed again from the next step after every way of letting go", after.every((r) => r.same && near(r.walk, H.walkSpeed) && near(r.sprint, H.sprintSpeed)), after.map((r) => `${r.name} ${r.walk.toFixed(2)}/${r.sprint.toFixed(2)}`).join(", "));
  // Picked up and put down again and again: never slower, never faster.
  const { w: r } = grab();
  const speeds: number[] = [];
  for (let i = 0; i < 4; i++) {
    speeds.push(pace(r, W));
    r.place("H", [-1, 0, -6.6]);
    put(r);
    speeds.push(pace(r, W));
    const vb = r.bodies.get("V")!.state;
    r.place("H", [vb.x, 0, vb.z + 1.2]);
    r.holding.add("H"); r.run(T.captureTicks + 1); r.holding.delete("H"); r.run(1);
  }
  check("repeated pick-ups never stack", speeds.every((x, i) => near(x, H.walkSpeed * (i % 2 ? 1 : BALANCE.carry.speedFactor))), speeds.map((x) => x.toFixed(2)).join(", "));
}
{
  // A head-jump makes the hunter drop the survivor they carry; prisoners stay put. The hunter disconnecting drops them too.
  const w = world();
  const p = downAndJail(w, "P", 0);
  const v = w.add("V", "survivor", [-1, 0, -8]);
  w.add("H", "hunter", [-1, 0, -6.6]);
  w.round.down("V", v, w.tick, w.fx);
  w.holding.add("H");
  w.run(T.captureTicks + 1);
  const dropped = w.round.dropCarried("H", w.tick, w.players, w.fx, "jump_rescue");
  check("a head-jump drop frees the carried survivor (hurt, briefly protected) and never a prisoner", dropped === "V" && v.status === "active" && v.health === BALANCE.carry.freedHealth && p.status === "captured" && w.events.some((e) => e.kind === "jump_rescue" && e.who === "V") && w.round.carriedBy("H") === null);
  check("with nobody carried, a drop does nothing", w.round.dropCarried("H", w.tick, w.players, w.fx, "jump_rescue") === null && p.status === "captured");
  const w2 = world();
  const v2 = w2.add("V", "survivor", [-1, 0, -8]);
  const h2 = w2.add("H", "hunter", [-1, 0, -6.6]);
  w2.round.down("V", v2, w2.tick, w2.fx);
  w2.holding.add("H");
  w2.run(T.captureTicks + 1);
  h2.connected = false;
  w2.run(1);
  check("the hunter disconnecting drops the survivor they carry", v2.status === "active" && w2.round.carriedBy("H") === null);
}
{
  const w = world();
  const v = w.add("V", "survivor", [-1, 0, -8]);
  const h = w.add("H", "hunter", [-1, 0, -4.5]); // 3.5 m away
  w.round.down("V", v, w.tick, w.fx);
  w.holding.add("H");
  w.run(T.captureTicks + 10);
  check("capture out of range is refused", h.action === "" && v.status === "downed", `${BALANCE.capture.range} m reach`);
  // Downed survivor in the kitchen, hunter outside behind the wall.
  const w2 = world();
  const v2 = w2.add("V", "survivor", [-8.6, HOUSE.floorY, 9.0]);
  const h2 = w2.add("H", "hunter", [-7.2, 0, 9.0]);
  w2.round.down("V", v2, w2.tick, w2.fx);
  w2.holding.add("H");
  w2.run(T.captureTicks + 10);
  check("capture through a wall is refused", h2.action === "" && v2.status === "downed");
}
{
  const w = world();
  const v = w.add("V", "survivor", [-1, 0, -8]);
  const h = w.add("H", "hunter", [-1, 0, -6.6]);
  const s = w.add("S", "survivor", [-1.5, 0, -7.2]);
  w.round.down("V", v, w.tick, w.fx);
  w.place("H", [-1, 0, -3.5]); // out of reach
  w.holding.add("H");
  w.run(3);
  const missed = h.action === "" && v.status === "downed";
  w.holding.delete("H");
  w.run(1);
  w.place("H", [-1, 0, -6.6]); // in reach
  w.holding.add("H");
  w.run(1);
  check("pressing E out of reach does nothing; in reach, the next press picks them up", missed && v.status === "carried");
  w.holding.delete("H");
  w.run(1);
  check("survivors can't capture, and a downed survivor can't act", s.action === "" && v.action === "");
}
{
  const w = world();
  const v = w.add("V", "survivor", [-1, 0, -8]);
  w.round.down("V", v, w.tick, w.fx);
  w.run(T.downedRecoverTicks + 1);
  check(`left alone, a downed survivor gets up after ${T.downedRecoverTicks / 60} s with ${BALANCE.downed.recoverHealth} health`, v.status === "active" && v.health === BALANCE.downed.recoverHealth && w.events.some((e) => e.kind === "got_up"));
}

// ------------------------------------------------------------------ rescue
section("Rescue");
function caged(w: ReturnType<typeof world>, id: string, prison = 0) {
  return downAndJail(w, id, prison);
}
{
  const w = world();
  const v = caged(w, "V");
  const r = w.add("R", "survivor", sites.prisons[0]!.lock.stand);
  w.holding.add("R");
  w.run(T.rescueTicks - 1);
  const mid = r.action === "rescue" && v.status === "captured";
  w.run(1);
  check(`a teammate rescues at the prison lock in ${T.rescueTicks / 60} s`, mid && v.status === "active" && w.calls.includes("release:V") && w.events.some((e) => e.kind === "rescued"));
  check("the rescued survivor returns hurt and briefly protected", v.health === BALANCE.rescue.health && v.protectedUntil > w.tick, `health ${v.health}, protected ${BALANCE.rescue.protectionTicks / 60} s`);
  const vb = w.bodies.get("V")!.state;
  check("and is placed outside the cage", !(vb.x > sites.prisons[0]!.area.minX - 0.2 && vb.x < sites.prisons[0]!.area.maxX + 0.2 && vb.z > sites.prisons[0]!.area.minZ - 0.2 && vb.z < sites.prisons[0]!.area.maxZ + 0.2), `at (${vb.x.toFixed(2)}, ${vb.z.toFixed(2)})`);
  w.run(60);
  check("nothing more to rescue: the channel stops", r.action === "");
}
{
  const w = world();
  const v = caged(w, "V");
  const r = w.add("R", "survivor", sites.prisons[0]!.lock.stand);
  w.holding.add("R");
  w.run(T.rescueTicks - 30);
  w.round.interrupt("R", r); // the room calls this when a survivor is hit
  r.health -= 34;
  w.run(1);
  const byDamage = r.action === "" && v.status === "captured";
  w.holding.delete("R");
  w.run(1);
  w.holding.add("R");
  w.run(T.rescueTicks - 30);
  w.place("R", at(sites.prisons[0]!.lock.stand, -0.6));
  w.run(1);
  const byMove = r.action === "" && v.status === "captured";
  check("damage or movement interrupts a rescue, which starts over", byDamage && byMove);
}
{
  const w = world();
  const v1 = caged(w, "V1");
  w.run(30);
  const v2 = caged(w, "V2");
  const a = w.add("A", "survivor", sites.prisons[0]!.lock.stand);
  const b = w.add("B", "survivor", at(sites.prisons[0]!.lock.stand, 0, 0.5));
  w.holding.add("A");
  w.holding.add("B");
  w.run(T.rescueTicks);
  const one = [a, b].filter((p) => p.action === "rescue").length <= 1 && v1.status === "active" && v2.status === "captured";
  check("two rescuers at one lock: one channel; the longest-held survivor goes first", one);
  w.run(T.rescueTicks + 1);
  check("the same prison rescues the next captured survivor", v2.status === "active");
}
{
  const w = world();
  const v = caged(w, "V");
  w.add("R", "survivor", sites.prisons[0]!.lock.stand);
  w.holding.add("R");
  w.run(T.rescueTicks + 1);
  w.holding.delete("R");
  w.players.delete("R");
  downAndJail(w, "V", 0);
  check(`the ${BALANCE.capture.maxCaptures}nd capture (when locked up) is permanent`, v.status === "eliminated" && !v.alive && w.calls.includes("remove:V") && w.events.some((e) => e.kind === "eliminated"));
}
{
  const w = world();
  const v = caged(w, "V");
  w.run(T.cageTimeoutTicks);
  check(`left in a prison for ${T.cageTimeoutTicks / 60} s, a capture becomes permanent`, v.status === "eliminated" && !v.alive);
}

// ------------------------------------------------------------------ escape
section("Escape");
{
  const zone = sites.escapes[0]!.zone;
  const inZone: Vec3 = [(zone.minX + zone.maxX) / 2, 0, (zone.minZ + zone.maxZ) / 2];
  const w = world();
  const s = w.add("S", "survivor", inZone);
  w.run(T.escapeTicks + 10);
  check("gate shut: standing in its zone does nothing", s.status === "active" && s.action === "");
  w.round.gatesPowered = true;
  w.run(T.escapeTicks + 10);
  check("powered but not opened: still nothing", s.status === "active" && s.action === "");
  w.round.gates[0]!.done = true;
  w.run(T.escapeTicks - 20);
  w.place("S", [zone.minX - 3, 0, inZone[2]]);
  w.run(1);
  const reset = s.action === "" && s.status === "active";
  w.place("S", inZone);
  w.run(T.escapeTicks - 1);
  const notYet = s.status === "active";
  w.run(1);
  check("leaving the zone early restarts the escape", reset && notYet);
  check(`with the gate open, ${T.escapeTicks / 60} s in its zone escapes`, s.status === "escaped" && !s.alive && w.calls.includes("remove:S") && w.events.some((e) => e.kind === "escaped"));
  const d = w.add("D", "survivor", inZone, "downed");
  const h = w.add("H", "hunter", at(inZone, -0.8));
  w.run(T.escapeTicks + 5);
  check("a downed survivor or the hunter can't escape", d.status === "downed" && h.status === "none" && h.alive);
}

// ------------------------------------------------------------------ disconnects and round end
section("Disconnects and round end");
{
  const w = world();
  const s = w.add("S", "survivor", fuse.stand);
  w.holding.add("S");
  w.run(60);
  s.connected = false;
  w.run(1);
  check("a dropped connection stops the work (progress kept)", s.action === "" && w.round.objectives[0]!.work === 60 && w.round.objectives[0]!.workers === 0);
  const o = w.add("O", "survivor", at(fuse.stand, 0.3));
  w.holding.add("O");
  w.run(30);
  check("someone else can carry on the station", o.action === "objective" && w.round.objectives[0]!.work === 90);
  w.round.forget("O");
  w.players.delete("O");
  w.run(1);
  check("a player leaving releases the machine", w.round.objectives[0]!.workers === 0);
}
{
  const w = world();
  const s = w.add("S", "survivor", fuse.stand);
  w.holding.add("S");
  w.run(60);
  w.run(1, false);
  check("the round ending mid-channel cancels it", s.action === "" && s.actionProgress === 0);
  w.round.reset();
  w.round.gatesPowered = true;
  w.round.gates[1]!.work = 99;
  w.round.gates[1]!.done = true;
  w.round.reset();
  check("a new round starts with fresh stations and shut, unpowered gates", w.round.objectives.every((o) => o.work === 0 && !o.done) && w.round.gates.every((g) => g.work === 0 && !g.done) && !w.round.escapeOpen && !w.round.gatesPowered);
}

// ------------------------------------------------------------------ Milestone 8: seven machines
section("Milestone 8: seven machines, five required");
{
  check("seven machines, five required", sites.objectives.length === 7 && BALANCE.objectives.required === 5);
  // Every machine can be repaired on its own.
  const bad: string[] = [];
  for (const [i, m] of sites.objectives.entries()) {
    const w = world();
    w.add("S", "survivor", m.stand);
    w.holding.add("S");
    w.run(T.objectiveWorkTicks + 1);
    if (!w.round.objectives[i]!.done) bad.push(m.id);
  }
  check("each of the seven machines can be repaired", bad.length === 0, bad.join(", ") || sites.objectives.map((o) => o.id).join(", "));
  // Every combination of five: the doors open exactly when the fifth finishes, never before.
  const combos: number[][] = [];
  const pick = (start: number, acc: number[]) => {
    if (acc.length === 5) { combos.push(acc); return; }
    for (let i = start; i < 7; i++) pick(i + 1, [...acc, i]);
  };
  pick(0, []);
  const wrong: string[] = [];
  for (const combo of combos) {
    const w = world();
    w.add("S", "survivor", sites.objectives[combo[0]!]!.stand);
    for (const [k, i] of combo.entries()) {
      w.holding.delete("S");
      w.place("S", sites.objectives[i]!.stand);
      w.run(1);
      w.holding.add("S");
      w.run(T.objectiveWorkTicks + 1);
      const shouldBePowered = k === 4;
      if (!w.round.objectives[i]!.done || w.round.gatesPowered !== shouldBePowered || w.round.escapeOpen) { wrong.push(combo.join("")); break; }
    }
    if (w.events.filter((e) => e.kind === "gates_powered").length !== 1) wrong.push(`${combo.join("")} events`);
  }
  check(`all ${combos.length} five-of-seven combinations power the gates on the fifth, not before`, combos.length === 21 && wrong.length === 0, wrong.join(" "));
}

// ------------------------------------------------------------------ Milestone 8: skill checks
section("Milestone 8: skill checks");
const SC = BALANCE.skillCheck;
const W = T.objectiveWorkTicks;
{
  const w = world({ skillChecks: true });
  w.round.random = () => 0.5;
  w.answer = "none";
  const s = w.add("S", "survivor", fuse.stand);
  w.holding.add("S");
  w.run(SC.intervalTicks - 1);
  check("no skill check before the interval", (w.checks.get("S") ?? []).length === 0);
  w.run(1);
  const c = w.checks.get("S")?.[0];
  check("a skill check starts after the interval, sent only to the survivor doing it", !!c && c.objective === 0 && c.startSeq === w.seq("S") && c.windowStart >= SC.windowMin && c.windowStart + c.windowSize <= SC.windowMax + 1e-9 && Math.abs(c.windowSize - SC.windowSize) < 1e-9,
    c ? `window ${c.windowStart.toFixed(2)}..${(c.windowStart + c.windowSize).toFixed(2)}, travel ${c.travelFrames} frames` : "none");
  const before = w.round.objectives[0]!.work;
  w.run(20);
  check("repair pauses during the check (and E may be released)", w.round.objectives[0]!.work === before && s.action === "objective");
  w.holding.delete("S");
  w.run(5);
  check("letting go of E during a check doesn't end the repair", s.action === "objective");
  // Press with the needle in the middle of the window: judged on that frame's sequence number.
  const mid = c!.startSeq + c!.leadFrames + Math.round((c!.windowStart + c!.windowSize / 2) * c!.travelFrames);
  w.press("S", mid);
  w.run(mid - w.seq("S"));
  const okEv = w.privates.find((p) => p.e.kind === "skill_ok");
  check("a press with the needle in the window succeeds (only the survivor is told)", !!okEv && okEv.id === "S" && okEv.e.check === c!.id && !w.events.some((e) => e.kind === "machine_fail"));
  check(`success adds ${SC.successBonus * 100}% of the machine`, Math.abs(w.round.objectives[0]!.work - (before + SC.successBonus * W)) < 1e-6, `${before} → ${w.round.objectives[0]!.work.toFixed(1)}`);
  w.holding.add("S");
  w.run(10);
  check("holding E again carries on the repair", w.round.objectives[0]!.work > before + SC.successBonus * W);
}
{
  // Pressing outside the window, too early (during the lead-in), or not at all: all failures.
  for (const how of ["late", "early", "lead-in", "never", "held"] as const) {
    const w = world({ skillChecks: true });
    w.round.random = () => 0.5;
    w.answer = "none";
    w.add("S", "survivor", generator.stand);
    w.add("H", "hunter", [-1, 0, -6]);
    w.holding.add("S");
    w.run(SC.intervalTicks);
    const c = w.checks.get("S")![0]!;
    const work0 = w.round.objectives[1]!.work;
    const frameAt = (pos: number) => c.startSeq + c.leadFrames + Math.round(pos * c.travelFrames);
    if (how !== "held") w.holding.delete("S");
    if (how === "late") w.press("S", frameAt(Math.min(0.98, c.windowStart + c.windowSize + 0.05)));
    if (how === "early") w.press("S", frameAt(Math.max(0.02, c.windowStart - 0.05)));
    if (how === "lead-in") w.press("S", c.startSeq + 5);
    w.run(c.leadFrames + c.travelFrames + 5);
    const miss = w.privates.find((p) => p.e.kind === "skill_miss");
    const fail = w.events.find((e) => e.kind === "machine_fail");
    const penalty = Math.min(work0, SC.failPenalty * W);
    check(`skill check ${how === "never" ? "with no press" : how === "held" ? "with E held throughout" : `pressed ${how}`}: a failure, ${SC.failPenalty * 100}% lost, the machine bangs`,
      !!miss && !!fail && fail.objective === 1 && fail.who === undefined && Math.abs(w.round.objectives[1]!.work - (work0 - penalty)) < (how === "held" ? 6 : 1e-6),
      `work ${work0.toFixed(0)} → ${w.round.objectives[1]!.work.toFixed(0)}`);
  }
}
{
  // Only the frame's sequence number counts; the server never takes a claim.
  const w = world({ skillChecks: true });
  w.round.random = () => 0.5;
  w.answer = "none";
  w.add("S", "survivor", pump.stand);
  w.holding.add("S");
  w.run(SC.intervalTicks);
  const c = w.checks.get("S")![0]!;
  // A press one frame before the window opens is a miss even if the window opens on the next frame.
  const firstIn = c.startSeq + c.leadFrames + Math.ceil(c.windowStart * c.travelFrames);
  w.holding.delete("S");
  w.press("S", firstIn - 1);
  w.run(firstIn - w.seq("S") + 2);
  const r1 = w.privates.at(-1)?.e.kind;
  // Next check: pressed on the first frame inside the window: a success.
  w.holding.add("S");
  w.run(SC.intervalTicks + 2);
  const c2 = w.checks.get("S")![1]!;
  const firstIn2 = c2.startSeq + c2.leadFrames + Math.ceil(c2.windowStart * c2.travelFrames);
  w.holding.delete("S");
  w.press("S", firstIn2);
  w.run(firstIn2 - w.seq("S") + 2);
  const r2 = w.privates.at(-1)?.e.kind;
  check("timing is judged per input frame: one frame early misses, the first frame inside succeeds", r1 === "skill_miss" && r2 === "skill_ok", `${r1}, ${r2}`);
}
{
  // Interruptions: moving away or being hurt cancels the check without a penalty; reconnect gets no stale check.
  const w = world({ skillChecks: true });
  w.round.random = () => 0.5;
  w.answer = "none";
  const s = w.add("S", "survivor", generator.stand);
  w.holding.add("S");
  w.run(SC.intervalTicks);
  const work0 = w.round.objectives[1]!.work;
  w.place("S", at(generator.stand, -0.8));
  w.run(100);
  check("walking away during a check cancels it: no penalty, no bang", w.round.checkOf("S") === null && w.round.objectives[1]!.work === work0 && !w.events.some((e) => e.kind === "machine_fail") && s.action === "");
  w.place("S", generator.stand);
  w.holding.delete("S");
  w.run(1);
  w.holding.add("S");
  w.run(SC.intervalTicks);
  s.health -= 34;
  w.run(1);
  check("damage during a check cancels it without a penalty", w.round.checkOf("S") === null && !w.events.some((e) => e.kind === "machine_fail"));
  w.holding.delete("S");
  w.run(1);
  w.holding.add("S");
  w.run(SC.intervalTicks);
  s.connected = false;
  w.run(1);
  s.connected = true;
  w.run(1);
  check("a disconnect cancels the check; back again, nothing is pending", w.round.checkOf("S") === null && !w.events.some((e) => e.kind === "machine_fail"));
}
{
  // Two workers: each gets their own checks; one failing doesn't affect the other's check.
  const w = world({ skillChecks: true });
  let r = 0.1;
  w.round.random = () => (r = (r + 0.37) % 1);
  w.answer = "auto";
  w.add("A", "survivor", auger.stand);
  w.add("B", "survivor", at(auger.stand, 0.5, 0.2));
  w.holding.add("A");
  w.holding.add("B");
  w.run(SC.intervalTicks + SC.jitterTicks + SC.leadFrames + SC.travelFrames + 5);
  const ca = w.checks.get("A") ?? [], cb = w.checks.get("B") ?? [];
  const oks = w.privates.filter((p) => p.e.kind === "skill_ok");
  check("two survivors on one machine each get their own skill checks", ca.length >= 1 && cb.length >= 1 && ca[0]!.id !== cb[0]!.id && oks.some((p) => p.id === "A") && oks.some((p) => p.id === "B"), `${ca.length} + ${cb.length} checks`);
  const w2 = world({ skillChecks: true });
  w2.round.random = () => 0.3;
  w2.answer = "auto";
  w2.add("A", "survivor", auger.stand);
  const done = w2.round.objectives;
  w2.holding.add("A");
  const t0 = w2.tick;
  w2.run(W * 2);
  const took = done[2]!.done ? w2.tick - t0 : -1;
  check("a good player still finishes a machine (checks interleaved with the work)", done[2]!.done, `done in about ${(took / 60).toFixed(0)} s or less`);
}
{
  // Difficulty rises with machines done: smaller window, faster needle.
  const w = world({ skillChecks: true });
  w.round.random = () => 0.5;
  w.answer = "none";
  for (let i = 3; i < 7; i++) { w.round.objectives[i]!.done = true; w.round.objectives[i]!.work = W; }
  w.add("S", "survivor", fuse.stand);
  w.holding.add("S");
  w.run(SC.intervalTicks);
  const c = w.checks.get("S")![0]!;
  check("with 4 machines done the window is smaller and the needle faster", c.windowSize < SC.windowSize - 1e-9 && c.travelFrames < SC.travelFrames, `window ${c.windowSize.toFixed(3)}, travel ${c.travelFrames}`);
}

// ------------------------------------------------------------------ Milestone 8: four prisons
section("Milestone 8: four prisons");
{
  check("four prisons", sites.prisons.length === 4, sites.prisons.map((p) => p.id).join(", "));
  // The hunter can lock someone up at each of the four prisons.
  const wrong: string[] = [];
  for (const [i, pr] of sites.prisons.entries()) {
    const w = world();
    downAndJail(w, "V", i);
    const b = w.bodies.get("V")!.state;
    if (w.round.prisonOf("V") !== i || !insideRect(pr.area, b.x, b.z)) wrong.push(`${pr.id}→${w.round.prisonOf("V")}`);
  }
  check("a carried survivor can be locked in each of the four prisons", wrong.length === 0, wrong.join(", "));
}
{
  // A full prison takes nobody else: its lock offers nothing, another prison does.
  const w = world();
  const cap = sites.prisons[0]!.slots.length;
  for (let k = 0; k < cap; k++) downAndJail(w, `V${k}`, 0, [-1 + k * 0.6, 0, -8]);
  const full = w.round.prisonCounts()[0] === cap;
  const x = w.add("X", "survivor", [-1, 0, -8]);
  const h = w.add("H", "hunter", [-1, 0, -6.6]);
  w.round.down("X", x, w.tick, w.fx);
  w.holding.add("H");
  w.run(T.captureTicks + 1);
  w.holding.delete("H");
  w.run(1);
  w.place("H", sites.prisons[0]!.lock.stand);
  w.holding.add("H");
  w.run(T.imprisonTicks + 5);
  const refused = x.status === "carried" && h.action === "";
  jail(w, "H", 1);
  const slots = [...Array(cap).keys()].map((k) => { const b = w.bodies.get(`V${k}`)!.state; return `${b.x.toFixed(1)},${b.z.toFixed(1)}`; });
  check(`a full prison (${cap}) takes nobody else; the next prison does; no shared slot`, full && refused && w.round.prisonOf("X") === 1 && new Set(slots).size === cap);
}
{
  // Rescue frees only that prison's captive; two prisons can be opened at once; timeouts are per captive.
  const w = world();
  const v1 = caged(w, "V1"); // barn cage (nearest to the yard)
  const v2 = caged(w, "V2", 1); // west pen
  check("captives in two different prisons", w.round.prisonOf("V1") === 0 && w.round.prisonOf("V2") === 1, `${w.round.prisonOf("V1")}, ${w.round.prisonOf("V2")}`);
  const r = w.add("R", "survivor", sites.prisons[1]!.lock.stand);
  w.holding.add("R");
  w.run(T.rescueTicks + 1);
  check("rescuing at one prison frees its captive only", v2.status === "active" && v1.status === "captured" && w.events.some((e) => e.kind === "rescued" && e.who === "V2" && e.prison === 1));
  void r;
  const w2 = world();
  const a1 = caged(w2, "A1");
  const a2 = caged(w2, "A2", 1);
  w2.add("R1", "survivor", sites.prisons[0]!.lock.stand);
  w2.add("R2", "survivor", sites.prisons[1]!.lock.stand);
  w2.holding.add("R1");
  w2.holding.add("R2");
  w2.run(T.rescueTicks + 1);
  check("two prisons rescued at the same time", a1.status === "active" && a2.status === "active");
  const w3 = world();
  const t1 = caged(w3, "T1");
  w3.run(600);
  const t2 = caged(w3, "T2");
  w3.run(T.cageTimeoutTicks - 600 - T.captureTicks - T.imprisonTicks - 2);
  check("prison timeouts are per captive", t1.status === "eliminated" && t2.status === "captured");
}

// ------------------------------------------------------------------ Milestone 8: two escape doors
section("Milestone 8: two escape doors");
{
  check("two escape doors", sites.escapes.length === 2, sites.escapes.map((e) => e.id).join(", "));
  const w = world();
  const ps = sites.escapes.map((e, i) => w.add(`S${i}`, "survivor", [(e.zone.minX + e.zone.maxX) / 2, 0, (e.zone.minZ + e.zone.maxZ) / 2]));
  w.round.gatesPowered = true;
  for (const g of w.round.gates) g.done = true;
  w.run(T.escapeTicks + 1);
  check("survivors escape through both open gates at the same time", ps.every((p) => p.status === "escaped") && w.events.filter((e) => e.kind === "escaped").length === 2);
}

// ------------------------------------------------------------------ escape gates
section("Escape gates: opened at their switches");
{
  const W = T.gateWorkTicks;
  const g0 = sites.escapes[0]!, g1 = sites.escapes[1]!;
  const w = world();
  const s = w.add("S", "survivor", g0.lever.stand);
  w.holding.add("S");
  w.run(120);
  check("before the machines are done, the switch does nothing", s.action === "" && w.round.gates[0]!.work === 0);
  w.round.gatesPowered = true;
  w.holding.delete("S");
  w.run(1);
  w.holding.add("S");
  w.run(10 * 60);
  const work10 = w.round.gates[0]!.work;
  check("powered: holding E at the switch opens the gate, with progress shown", s.action === "gate" && Math.abs(s.actionProgress - work10 / W) < 1e-6 && work10 === 600 && !w.round.gates[0]!.done);
  w.place("S", at(g0.lever.stand, 3, 3));
  w.run(60);
  check("walking away interrupts it; the progress is kept", s.action === "" && w.round.gates[0]!.work === work10);
  w.place("S", g0.lever.stand);
  w.holding.delete("S");
  w.run(1);
  w.holding.add("S");
  w.run(W - work10 - 1);
  const almost = !w.round.gates[0]!.done;
  w.run(1);
  check(`back at the switch it carries on; ${W / 60} s of work in total opens that gate only`, almost && w.round.gates[0]!.done && !w.round.gates[1]!.done && w.round.escapeOpen && s.action === "" && w.events.some((e) => e.kind === "escape_open" && e.gate === 0));
  // Escape now works through gate 0 only.
  const z0 = g0.zone, z1 = g1.zone;
  const a = w.add("A", "survivor", [(z0.minX + z0.maxX) / 2, 0, (z0.minZ + z0.maxZ) / 2]);
  const b = w.add("B", "survivor", [(z1.minX + z1.maxX) / 2, 0, (z1.minZ + z1.maxZ) / 2]);
  w.run(T.escapeTicks + 2);
  check("survivors escape through the open gate, not the shut one", a.status === "escaped" && b.status === "active");
}
{
  const W = T.gateWorkTicks;
  const g1 = sites.escapes[1]!;
  const w = world();
  w.round.gatesPowered = true;
  const a = w.add("A", "survivor", g1.lever.stand);
  const b = w.add("B", "survivor", at(g1.lever.stand, 0.3, 0.3));
  const c = w.add("C", "survivor", at(g1.lever.stand, -0.3, -0.3));
  const h = w.add("H", "hunter", at(g1.lever.stand, 0.5, -0.4));
  for (const id of ["A", "B", "C", "H"]) w.holding.add(id);
  w.run(60);
  const expect = 60 * 2 * BALANCE.gate.pairRate;
  const working = [a, b, c].filter((p) => p.action === "gate").length;
  check(`two survivors at one switch: faster (${BALANCE.gate.pairRate} each), a third can't join, the hunter can't open it`, working === 2 && Math.abs(w.round.gates[1]!.work - expect) < 1e-6 && h.action === "", `${w.round.gates[1]!.work.toFixed(1)} work`);
  void W;
  // Both switches are reachable.
  const bad: string[] = [];
  for (const [i, e] of sites.escapes.entries()) {
    const w2 = world();
    w2.round.gatesPowered = true;
    w2.add("S", "survivor", e.lever.stand);
    w2.holding.add("S");
    w2.run(T.gateWorkTicks + 1);
    if (!w2.round.gates[i]!.done) bad.push(e.id);
  }
  check(`each gate opens from its own switch in ${T.gateWorkTicks / 60} s`, bad.length === 0, bad.join(", "));
}

console.log(failures === 0 ? "\nAll round checks passed." : `\n${failures} round check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
