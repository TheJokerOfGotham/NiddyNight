/**
 * Round mechanics, unit-tested in the real farm physics (no server):  npm run test:round
 *
 * RoundSystem: machine work (range, line of sight, interruption by movement,
 * damage or letting go, two workers, progress kept), the escape doors
 * unlocking at 5 of 7 (every combination), skill checks (timing judged on the
 * input frame, success, failure, no press, interruptions, difficulty, two
 * workers), downing and capture (range, walls, interruption, one capturer),
 * four prisons (nearest free prison, simultaneous captures, rescue per prison,
 * oldest first, second capture and timeout are permanent), getting up when
 * left downed, escape through either door, disconnects and the round ending
 * mid-channel.
 */
import {
  BALANCE, DEFAULT_TIMING, FARM_MAP, FIXED_DT, HOUSE, createMoveState, formSpec, initPhysics,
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
  const c = w.add("C", "survivor", at(auger.stand, -0.4, 0.3));
  w.holding.add("C");
  w.run(30);
  check(`a third survivor can't join (at most ${BALANCE.objectives.maxWorkers})`, c.action === "" && w.round.objectives[2]!.workers === 2);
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
    w.holding.delete("S");
    w.place("S", st.stand);
    w.run(1);
    w.holding.add("S");
    w.run(T.objectiveWorkTicks + 2);
  }
  check(`both doors open when ${BALANCE.objectives.required} of ${sites.objectives.length} machines are done`, w.round.objectivesDone === BALANCE.objectives.required && w.round.escapeOpen && w.events.filter((e) => e.kind === "escape_open").length === 1);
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
  const pi = w.round.prisonOf("V");
  const area = sites.prisons[Math.max(0, pi)]!.area;
  check("the captured survivor is put in the nearest prison (the barn cage here)", pi === 0 && vb.x > area.minX && vb.x < area.maxX && vb.z > area.minZ && vb.z < area.maxZ, `prison ${pi}, at (${vb.x.toFixed(2)}, ${vb.z.toFixed(2)})`);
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
  check("doors closed: standing in the zone does nothing", s.status === "active" && s.action === "");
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
  check(`with the doors open, ${T.escapeTicks / 60} s in the zone escapes`, s.status === "escaped" && !s.alive && w.calls.includes("remove:S") && w.events.some((e) => e.kind === "escaped"));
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
  check("a new round starts with fresh stations and a closed gate", w.round.objectives.every((o) => o.work === 0 && !o.done) && !w.round.escapeOpen);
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
      const shouldBeOpen = k === 4;
      if (!w.round.objectives[i]!.done || w.round.escapeOpen !== shouldBeOpen) { wrong.push(combo.join("")); break; }
    }
    if (w.events.filter((e) => e.kind === "escape_open").length !== 1) wrong.push(`${combo.join("")} events`);
  }
  check(`all ${combos.length} five-of-seven combinations open both doors on the fifth, not before`, combos.length === 21 && wrong.length === 0, wrong.join(" "));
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
  // A capture next to each prison goes to that prison.
  const wrong: string[] = [];
  for (const [i, pr] of sites.prisons.entries()) {
    const w = world();
    const near: Vec3 = [pr.release[0] + (pr.release[0] - pr.lock.stand[0]) * 1.5, 0, pr.release[2] + (pr.release[2] - pr.lock.stand[2]) * 1.5];
    const v = w.add("V", "survivor", near);
    const vb = w.bodies.get("V")!.state;
    w.add("H", "hunter", [vb.x + 1.3, 0, vb.z]);
    w.round.down("V", v, w.tick, w.fx);
    w.holding.add("H");
    w.run(T.captureTicks + 1);
    const got = w.round.prisonOf("V");
    const b = w.bodies.get("V")!.state;
    if (got !== i || !insideRect(pr.area, b.x, b.z)) wrong.push(`${pr.id}→${got}`);
  }
  check("a capture goes to the nearest prison (each of the four)", wrong.length === 0, wrong.join(", "));
}
{
  // Simultaneous captures in one tick: distinct slots; a full prison overflows to the next nearest.
  const w = world();
  const vs = ["V1", "V2", "V3", "V4", "V5", "V6"].map((id, k) => {
    const v = w.add(id, "survivor", [-1 + k * 0.01, 0, -8]);
    w.round.down(id, v, w.tick, w.fx);
    return v;
  });
  const capture = (w.round as unknown as { capture(id: string, p: unknown, tick: number, fx: RoundEffects): void }).capture.bind(w.round);
  for (const [k, v] of vs.entries()) { v.captures = 0; capture(`V${k + 1}`, v, w.tick, w.fx); }
  const where = vs.map((_, k) => w.round.prisonOf(`V${k + 1}`));
  const slots = vs.map((_, k) => { const b = w.bodies.get(`V${k + 1}`)!.state; return `${b.x.toFixed(1)},${b.z.toFixed(1)}`; });
  const cap = sites.prisons[0]!.slots.length;
  check(`six captures in one tick: ${cap} fill the nearest prison, the next goes to the next nearest; no shared slot`,
    where.filter((p) => p === 0).length === cap && where.every((p) => p >= 0) && new Set(slots).size === 6 && where[cap] !== 0, where.join(" "));
}
{
  // Rescue frees only that prison's captive; two prisons can be opened at once; timeouts are per captive.
  const w = world();
  const v1 = caged(w, "V1"); // barn cage (nearest to the yard)
  // Put V2 in the west pen by downing them next to it.
  const west = sites.prisons[1]!;
  const v2 = w.add("V2", "survivor", [west.release[0] + 2, 0, west.release[2]]);
  const v2b = w.bodies.get("V2")!.state;
  w.add("H2", "hunter", [v2b.x + 1.3, 0, v2b.z]);
  w.round.down("V2", v2, w.tick, w.fx);
  w.holding.add("H2");
  w.run(T.captureTicks + 1);
  w.holding.delete("H2");
  w.players.delete("H2");
  check("captives in two different prisons", w.round.prisonOf("V1") === 0 && w.round.prisonOf("V2") === 1, `${w.round.prisonOf("V1")}, ${w.round.prisonOf("V2")}`);
  const r = w.add("R", "survivor", sites.prisons[1]!.lock.stand);
  w.holding.add("R");
  w.run(T.rescueTicks + 1);
  check("rescuing at one prison frees its captive only", v2.status === "active" && v1.status === "captured" && w.events.some((e) => e.kind === "rescued" && e.who === "V2" && e.prison === 1));
  void r;
  const w2 = world();
  const a1 = caged(w2, "A1");
  const westB = sites.prisons[1]!;
  const a2 = w2.add("A2", "survivor", [westB.release[0] + 2, 0, westB.release[2]]);
  const a2b = w2.bodies.get("A2")!.state;
  w2.add("H3", "hunter", [a2b.x + 1.3, 0, a2b.z]);
  w2.round.down("A2", a2, w2.tick, w2.fx);
  w2.holding.add("H3");
  w2.run(T.captureTicks + 1);
  w2.holding.delete("H3");
  w2.players.delete("H3");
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
  w3.run(T.cageTimeoutTicks - 600 - T.captureTicks);
  check("prison timeouts are per captive", t1.status === "eliminated" && t2.status === "captured");
  const w4 = world();
  const o1 = caged(w4, "O1");
  w4.run(30);
  const o2 = caged(w4, "O2");
  const freed = w4.round.releaseLongest(w4.tick, w4.players, w4.fx);
  check("releasing the longest-held captive (head-jump) frees the oldest", freed?.id === "O1" && freed.prison === 0 && o1.status === "active" && o2.status === "captured");
  check("with nobody captured, nothing is released", world().round.releaseLongest(0, new Map(), w4.fx) === null);
}

// ------------------------------------------------------------------ Milestone 8: two escape doors
section("Milestone 8: two escape doors");
{
  check("two escape doors", sites.escapes.length === 2, sites.escapes.map((e) => e.id).join(", "));
  const w = world();
  const ps = sites.escapes.map((e, i) => w.add(`S${i}`, "survivor", [(e.zone.minX + e.zone.maxX) / 2, 0, (e.zone.minZ + e.zone.maxZ) / 2]));
  w.round.escapeOpen = true;
  w.run(T.escapeTicks + 1);
  check("survivors escape through both doors at the same time", ps.every((p) => p.status === "escaped") && w.events.filter((e) => e.kind === "escaped").length === 2);
}

console.log(failures === 0 ? "\nAll round checks passed." : `\n${failures} round check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
