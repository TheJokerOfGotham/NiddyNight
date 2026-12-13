/**
 * Round mechanics, unit-tested in the real farm physics (no server):  npm run test:round
 *
 * RoundSystem: objective work (range, line of sight, interruption by movement,
 * damage or letting go, simultaneous workers, progress kept), the escape gate
 * unlocking at 3 of 4, downing and capture (range, walls, interruption, one
 * capturer), the cage (rescue, interruption, one rescuer, oldest first,
 * second capture and cage timeout are permanent), getting up when left
 * downed, escape (gate closed, zone, leaving early, downed/hunter can't),
 * disconnects and the round ending mid-channel.
 */
import {
  BALANCE, DEFAULT_TIMING, FARM_MAP, FIXED_DT, HOUSE, createMoveState, formSpec, initPhysics,
  type RoundEventMessage, type SurvivorStatus, type Vec3,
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

function world() {
  const bodies = new PlayerBodies();
  const round = new RoundSystem(bodies, sites, T);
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
    decoyFound: (id) => calls.push(`decoy:${id}`),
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
    for (let i = 0; i < ticks; i++) round.update(tick++, players, (id) => holding.has(id), active, fx);
  };
  return { bodies, round, players, holding, events, calls, add, place, run, fx, get tick() { return tick; } };
}
const at = (v: Vec3, dx = 0, dz = 0): Vec3 => [v[0] + dx, v[1], v[2] + dz];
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
  check("two survivors on one station: only one works it at a time", working === 1 && w.round.objectives[2]!.work === 120, `work ${w.round.objectives[2]!.work} ticks after 120`);
}
{
  // Disguised survivors can work too (no need to reveal yourself).
  const w = world();
  const s = w.add("S", "survivor", pump.stand);
  const sack = FARM_MAP.props.find((p) => p.type === "sack")!.id;
  const f = formSpec(FARM_MAP.props, sack);
  w.bodies.setForm("S", f, createMoveState(pump.stand[0], pump.stand[1] - f.centerToBase + 0.02, pump.stand[2]), 0);
  w.run(10);
  w.holding.add("S");
  w.run(60);
  check("a survivor disguised as a prop can work on an objective", s.action === "objective" && w.round.objectives[3]!.work === 60);
}
{
  // Escape unlocks at the required count.
  const w = world();
  w.add("S", "survivor", fuse.stand);
  w.holding.add("S");
  for (const [i, st] of sites.objectives.entries()) {
    if (i === BALANCE.objectives.required) break;
    w.place("S", st.stand);
    w.run(T.objectiveWorkTicks + 2);
  }
  check(`the gate opens when ${BALANCE.objectives.required} of ${sites.objectives.length} objectives are done`, w.round.objectivesDone === BALANCE.objectives.required && w.round.escapeOpen && w.events.filter((e) => e.kind === "escape_open").length === 1);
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
  w.run(T.captureTicks - 1);
  const mid = h.action === "capture" && v.status === "downed";
  w.run(1);
  check(`the hunter captures with a ${T.captureTicks / 60} s channel`, mid && v.status === "captured" && v.captures === 1 && w.calls.includes("capture:V") && w.events.some((e) => e.kind === "captured"));
  const vb = w.bodies.get("V")!.state;
  const area = sites.holding.area;
  check("the captured survivor is put in the barn cage", vb.x > area.minX && vb.x < area.maxX && vb.z > area.minZ && vb.z < area.maxZ, `at (${vb.x.toFixed(2)}, ${vb.z.toFixed(2)})`);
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
  w.holding.add("H");
  w.run(T.captureTicks - 20);
  w.place("H", [-1.5, 0, -6.2]); // the hunter moves
  w.run(1);
  const interrupted = h.action === "" && v.status === "downed";
  w.holding.delete("H");
  w.run(1);
  w.holding.add("H");
  w.run(T.captureTicks - 10);
  check("moving interrupts the capture, which then starts over", interrupted && v.status === "downed" && h.action === "capture");
  w.run(20);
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
function caged(w: ReturnType<typeof world>, id: string) {
  const v = w.add(id, "survivor", [-1, 0, -8]);
  w.add(`H-${id}`, "hunter", [-1, 0, -6.6]);
  w.round.down(id, v, w.tick, w.fx);
  w.holding.add(`H-${id}`);
  w.run(T.captureTicks + 1);
  w.holding.delete(`H-${id}`);
  w.players.delete(`H-${id}`);
  return v;
}
{
  const w = world();
  const v = caged(w, "V");
  const r = w.add("R", "survivor", sites.holding.lock.stand);
  w.holding.add("R");
  w.run(T.rescueTicks - 1);
  const mid = r.action === "rescue" && v.status === "captured";
  w.run(1);
  check(`a teammate rescues at the cage lock in ${T.rescueTicks / 60} s`, mid && v.status === "active" && w.calls.includes("release:V") && w.events.some((e) => e.kind === "rescued"));
  check("the rescued survivor returns hurt and briefly protected", v.health === BALANCE.rescue.health && v.protectedUntil > w.tick, `health ${v.health}, protected ${BALANCE.rescue.protectionTicks / 60} s`);
  const vb = w.bodies.get("V")!.state;
  check("and is placed outside the cage", !(vb.x > sites.holding.area.minX - 0.2 && vb.x < sites.holding.area.maxX + 0.2 && vb.z > sites.holding.area.minZ - 0.2 && vb.z < sites.holding.area.maxZ + 0.2), `at (${vb.x.toFixed(2)}, ${vb.z.toFixed(2)})`);
  w.run(60);
  check("nothing more to rescue: the channel stops", r.action === "");
}
{
  const w = world();
  const v = caged(w, "V");
  const r = w.add("R", "survivor", sites.holding.lock.stand);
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
  w.place("R", at(sites.holding.lock.stand, -0.6));
  w.run(1);
  const byMove = r.action === "" && v.status === "captured";
  check("damage or movement interrupts a rescue, which starts over", byDamage && byMove);
}
{
  const w = world();
  const v1 = caged(w, "V1");
  w.run(30);
  const v2 = caged(w, "V2");
  const a = w.add("A", "survivor", sites.holding.lock.stand);
  const b = w.add("B", "survivor", at(sites.holding.lock.stand, 0, 0.5));
  w.holding.add("A");
  w.holding.add("B");
  w.run(T.rescueTicks);
  const one = [a, b].filter((p) => p.action === "rescue").length <= 1 && v1.status === "active" && v2.status === "captured";
  check("two rescuers at once: one channel; the longest-caged survivor goes first", one);
  w.run(T.rescueTicks + 1);
  check("the same cage rescues the next captured survivor", v2.status === "active");
}
{
  const w = world();
  const v = caged(w, "V");
  w.add("R", "survivor", sites.holding.lock.stand);
  w.holding.add("R");
  w.run(T.rescueTicks + 1);
  w.holding.delete("R");
  w.place("V", [-1, 0, -8]);
  w.add("H2", "hunter", [-1, 0, -6.6]);
  w.round.down("V", v, w.tick, w.fx);
  w.holding.add("H2");
  w.run(T.captureTicks + 1);
  check(`the ${BALANCE.capture.maxCaptures}nd capture is permanent`, v.status === "eliminated" && !v.alive && w.calls.includes("remove:V") && w.events.some((e) => e.kind === "eliminated"));
}
{
  const w = world();
  const v = caged(w, "V");
  w.run(T.cageTimeoutTicks);
  check(`left in the cage for ${T.cageTimeoutTicks / 60} s, a capture becomes permanent`, v.status === "eliminated" && !v.alive);
}

// ------------------------------------------------------------------ escape
section("Escape");
{
  const zone = sites.escape.zone;
  const inZone: Vec3 = [(zone.minX + zone.maxX) / 2, 0, (zone.minZ + zone.maxZ) / 2];
  const w = world();
  const s = w.add("S", "survivor", inZone);
  w.run(T.escapeTicks + 10);
  check("the gate closed: standing in the zone does nothing", s.status === "active" && s.action === "");
  w.round.escapeOpen = true;
  w.run(T.escapeTicks - 20);
  w.place("S", [zone.minX - 3, 0, inZone[2]]);
  w.run(1);
  const reset = s.action === "" && s.status === "active";
  w.place("S", inZone);
  w.run(T.escapeTicks - 1);
  const notYet = s.status === "active";
  w.run(1);
  check("leaving the zone early restarts the escape", reset && notYet);
  check(`with the gate open, ${T.escapeTicks / 60} s in the zone escapes`, s.status === "escaped" && !s.alive && w.calls.includes("remove:S") && w.events.some((e) => e.kind === "escaped"));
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
  check("a dropped connection stops the work (progress kept)", s.action === "" && w.round.objectives[0]!.work === 60 && !w.round.objectives[0]!.busyBy);
  const o = w.add("O", "survivor", at(fuse.stand, 0.3));
  w.holding.add("O");
  w.run(30);
  check("someone else can carry on the station", o.action === "objective" && w.round.objectives[0]!.work === 90);
  w.round.forget("O");
  w.players.delete("O");
  w.run(1);
  check("a player leaving releases the station", w.round.objectives[0]!.busyBy === null);
}
{
  const w = world();
  const s = w.add("S", "survivor", fuse.stand);
  w.holding.add("S");
  w.run(60);
  w.run(1, false);
  check("the round ending mid-channel cancels it", s.action === "" && s.actionProgress === 0);
  w.round.reset();
  check("a new round starts with fresh stations and a closed gate", w.round.objectives.every((o) => o.work === 0 && !o.done) && !w.round.escapeOpen);
}

console.log(failures === 0 ? "\nAll round checks passed." : `\n${failures} round check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
