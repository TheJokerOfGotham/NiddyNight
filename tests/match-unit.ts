/**
 * Match and combat rules, unit-tested without a server:  npm run test:match
 *
 * MatchSystem: start conditions, countdown, player-picked roles (one exclusive
 * hunter slot, switching, simultaneous requests, leaving), fixed roles during
 * a match, end conditions, return to the lobby.
 * SpawnSystem: random match starts and lobby spawns, taken points, more players than points.
 * CombatSystem (real farm physics): who may swing, cooldown, range, cone,
 * walls, human-form survivors take full damage too, health floor, knockback.
 */
import {
  POSE, BALANCE, DEFAULT_TIMING, FARM_MAP, FIXED_DT, HOUSE, initPhysics, propType, createMoveState, formSpec,
  MAX_PLAYERS, PLAYER_SHAPE, dogBody, formFitsAt, type MoveInput, type Role, type RolePick, type Vec3,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { CombatSystem, type Combatant } from "../server/src/systems/CombatSystem.js";
import { PingMeter } from "../server/src/systems/PingMeter.js";
import { MatchSystem, type MatchPlayer } from "../server/src/systems/MatchSystem.js";
import { SpawnSystem, drawMatchSpawns } from "../server/src/systems/SpawnSystem.js";
import type { SurvivorStatus } from "@niddynight/shared";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);

// ------------------------------------------------------------------ match
section("Match start and roles");
/** n players; by default p1 picked Hunter and everyone else Survivor. */
const players = (n: number, ready = true, picked = true) => new Map<string, MatchPlayer>(Array.from({ length: n }, (_, i) => [`p${i + 1}`, {
  role: "none" as Role, pick: (picked ? (i === 0 ? "hunter" : "survivor") : "") as RolePick, ready, alive: true, health: 100, status: "none" as SurvivorStatus, captures: 0,
}]));
let seed = 1;
const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
{
  const m = new MatchSystem(rng);
  const one = players(BALANCE.match.minPlayers - 1);
  m.tick(0, one);
  check(`a match can't start with fewer than ${BALANCE.match.minPlayers} players`, m.phase === "lobby" && m.startBlocker(one) !== null, m.startBlocker(one) ?? "");
  const four = players(4, false);
  m.tick(1, four);
  check("a match can't start until everyone is ready", m.phase === "lobby" && /ready/.test(m.startBlocker(four) ?? ""), m.startBlocker(four) ?? "");
  four.forEach((p) => (p.ready = true));
  m.tick(2, four);
  check("4 ready players start the countdown", m.phase === "countdown" && m.phaseEndsTick === 2 + BALANCE.match.countdownTicks);
  four.get("p2")!.ready = false;
  m.tick(3, four);
  check("someone un-readying cancels the countdown", m.phase === "lobby");
  four.get("p2")!.ready = true;
  m.tick(4, four);
  const events = m.tick(4 + BALANCE.match.countdownTicks, four);
  const start = events.find((e) => e.kind === "start");
  const roles = [...four.values()].map((p) => p.role);
  check("the round starts when the countdown ends, with the survivors' head start", m.phase === "preparation" && !!start && m.round === 1 && m.phaseEndsTick === 4 + BALANCE.match.countdownTicks + BALANCE.match.preparationTicks);
  check("exactly one hunter (the player who picked it), everyone else a survivor", roles.filter((r) => r === "hunter").length === 1 && roles.filter((r) => r === "survivor").length === 3 && four.get("p1")!.role === "hunter" && start?.kind === "start" && start.hunter === "p1", roles.join(", "));
  check("everyone starts alive with full health, not ready; survivors active", [...four.values()].every((p) => p.alive && p.health === BALANCE.survivor.maxHealth && !p.ready && (p.role === "hunter" ? p.status === "none" : p.status === "active")));
  check("a match in progress can't be started again", m.startBlocker(four) === "match in progress");
  const before = roles.join();
  for (let t = 0; t < 50; t++) m.tick(1000 + t, four);
  check("roles stay fixed during the match", [...four.values()].map((p) => p.role).join() === before);
  check("someone joining mid-match spectates", m.roleForNewcomer() === "spectator");
}
section("Role selection");
{
  const m = new MatchSystem(rng);
  const ps = players(4, true, false);
  check("nobody has picked: no match even with everyone ready", m.startBlocker(ps) === "not everyone has picked a role", m.startBlocker(ps) ?? "");
  check("Survivor can be picked", m.pickRole(ps, "p2", "survivor") === "ok" && ps.get("p2")!.pick === "survivor");
  check("Hunter can be picked while the slot is free", m.pickRole(ps, "p1", "hunter") === "ok" && m.hunterPick(ps) === "p1");
  const taken = m.pickRole(ps, "p2", "hunter");
  check("a second Hunter request is refused (slot taken) and leaves that player's pick unchanged", taken === "hunter_taken" && ps.get("p2")!.pick === "survivor" && m.hunterPick(ps) === "p1", taken);
  check("re-picking Hunter while holding it is fine", m.pickRole(ps, "p1", "hunter") === "ok");
  m.pickRole(ps, "p3", "survivor");
  check("someone still undecided blocks the start", m.startBlocker(ps) === "not everyone has picked a role");
  m.pickRole(ps, "p4", "survivor");
  check("everyone picked, exactly one Hunter, all ready: can start", m.startBlocker(ps) === null, m.startBlocker(ps) ?? "");
  check("the Hunter switching to Survivor frees the slot", m.pickRole(ps, "p1", "survivor") === "ok" && m.hunterPick(ps) === "" && m.startBlocker(ps) === "nobody picked Hunter", m.startBlocker(ps) ?? "");
  // Two players ask for Hunter in the same tick: the room handles messages one at a time.
  const a = m.pickRole(ps, "p3", "hunter"), b = m.pickRole(ps, "p4", "hunter");
  check("two simultaneous Hunter requests: the first wins, the second is told it's taken", a === "ok" && b === "hunter_taken" && m.hunterPick(ps) === "p3" && ps.get("p4")!.pick === "survivor", `${a}, ${b}`);
  ps.delete("p3"); // the hunter leaves the lobby
  ps.set("p5", { role: "none", pick: "", ready: true, alive: true, health: 100, status: "none", captures: 0 });
  check("the Hunter leaving frees the slot for someone else", m.hunterPick(ps) === "" && m.pickRole(ps, "p4", "hunter") === "ok");
  check("unknown players can't pick", m.pickRole(ps, "nobody", "hunter") === "invalid");
  ps.get("p5")!.pick = "hunter"; // a state pickRole never produces
  check("two Hunters (never produced by picking) still can't start", m.startBlocker(ps) === "more than one Hunter", m.startBlocker(ps) ?? "");
}
{
  // Countdown, the round, and the next round.
  const m = new MatchSystem(rng);
  const ps = players(4);
  m.tick(0, ps);
  check("valid picks + ready: countdown", m.phase === "countdown");
  check("roles may still change in the countdown", m.pickRole(ps, "p1", "survivor") === "ok");
  m.tick(1, ps);
  check("...and the Hunter stepping down cancels it", m.phase === "lobby" && m.startBlocker(ps) === "nobody picked Hunter");
  m.pickRole(ps, "p2", "hunter");
  m.tick(2, ps);
  const ev = m.tick(2 + BALANCE.match.countdownTicks, ps).find((e) => e.kind === "start");
  check("the player holding the Hunter pick becomes the hunter", ev?.kind === "start" && ev.hunter === "p2" && ps.get("p2")!.role === "hunter" && ps.get("p1")!.role === "survivor");
  check("roles can't be picked during a match", m.pickRole(ps, "p3", "hunter") === "role_locked" && ps.get("p3")!.pick === "survivor" && m.pickRole(ps, "p2", "survivor") === "role_locked");
  ps.forEach((p) => { if (p.role === "survivor") p.status = "captured"; });
  let tick = 10_000;
  m.tick(tick++, ps);
  m.tick((tick += BALANCE.match.endedHoldTicks), ps);
  check("back in the lobby the picks are kept (ready is not)", m.phase === "lobby" && ps.get("p2")!.pick === "hunter" && [...ps.values()].every((p) => !p.ready && p.role === "none"));
  check("hunts are counted for the roster", m.huntsOf("p2") === 1 && m.huntsOf("p1") === 0);
  m.pickRole(ps, "p2", "survivor");
  m.pickRole(ps, "p4", "hunter");
  ps.forEach((p) => (p.ready = true));
  m.tick(tick++, ps);
  const ev2 = m.tick((tick += BALANCE.match.countdownTicks), ps).find((e) => e.kind === "start");
  check("next match: a different player picked Hunter and hunts", ev2?.kind === "start" && ev2.hunter === "p4" && ps.get("p4")!.role === "hunter" && ps.get("p2")!.role === "survivor");
}
section("Round phases, timer and results");
{
  // Testing branch: rooms are untimed unless the "Round time limit" switch is on (NiddyRoom sets roundTicks 0); both paths are checked explicitly.
  const T = { ...BALANCE.match, roundTicks: 9 * 60 * 60 };
  const timed = { ...DEFAULT_TIMING, roundTicks: T.roundTicks };
  const setup = (timing = timed) => {
    const m = new MatchSystem(rng, timing);
    const ps = players(4);
    m.tick(0, ps);
    m.tick(T.countdownTicks, ps);
    const survivors = [...ps.entries()].filter(([id]) => id !== m.hunter).map(([, p]) => p);
    return { m, ps, hunter: m.hunter, survivors, start: T.countdownTicks };
  };
  {
    const { m, ps, start } = setup();
    m.tick(start + T.preparationTicks - 1, ps);
    const stillPrep = m.phase === "preparation";
    const ev = m.tick(start + T.preparationTicks, ps);
    check("preparation lasts its full length, then the round goes live", stillPrep && m.phase === "active" && ev.some((e) => e.kind === "released") && m.phaseEndsTick === start + T.preparationTicks + T.roundTicks, `${T.preparationTicks / 60} s head start, ${T.roundTicks / 3600} min round`);
    m.tick(m.phaseEndsTick - 1, ps);
    const before = m.phase;
    m.tick(m.phaseEndsTick, ps);
    check("time running out with nobody escaped: the hunter wins", before === "active" && m.phase === "ended" && m.result === "time_up" && m.winner === "hunter");
    check("the round length is recorded", m.roundSeconds === (T.preparationTicks + T.roundTicks) / 60, `${m.roundSeconds} s`);
    const endTick = m.phaseEndsTick;
    m.tick(endTick, ps);
    check("after the results everyone is back in the lobby, reset", m.phase === "lobby" && [...ps.values()].every((p) => p.role === "none" && p.status === "none" && p.alive && !p.ready && p.captures === 0));
  }
  {
    const { m, ps, start } = setup({ ...DEFAULT_TIMING, roundTicks: 0 });
    const release = start + T.preparationTicks;
    m.tick(release, ps);
    check("untimed round (time limit switch off): the release tick is sent for the count-up clock", m.phase === "active" && m.phaseEndsTick === release);
    m.tick(release + 60 * 60 * 60, ps);
    check("untimed round: still live an hour later", m.phase === "active");
  }
  {
    const { m, ps, start, survivors } = setup();
    m.tick(start + T.preparationTicks, ps);
    survivors[0]!.status = "escaped";
    m.tick(m.phaseEndsTick, ps);
    check("time running out after someone escaped: survivors win", m.result === "time_up" && m.winner === "survivors");
  }
  {
    const { m, ps, start, survivors } = setup();
    m.tick(start + T.preparationTicks, ps);
    survivors[0]!.status = "escaped";
    survivors[1]!.status = "captured";
    survivors[2]!.status = "downed";
    m.tick(start + T.preparationTicks + 100, ps);
    const goesOn = m.phase === "active";
    survivors[2]!.status = "eliminated";
    m.tick(start + T.preparationTicks + 200, ps);
    check("a downed survivor is still in play; the round ends when nobody is", goesOn && m.phase === "ended");
    check("one escaped, the rest captured: survivors win, with the counts", m.result === "escaped" && m.winner === "survivors" && m.escapedCount === 1 && m.capturedCount === 2, `escaped ${m.escapedCount}, captured ${m.capturedCount}`);
  }
  {
    const { m, ps, start, survivors } = setup();
    m.tick(start + T.preparationTicks, ps);
    survivors.forEach((p, i) => (p.status = i === 0 ? "eliminated" : "captured"));
    m.tick(start + T.preparationTicks + 5, ps);
    check("every survivor captured or eliminated: the hunter wins", m.result === "all_captured" && m.winner === "hunter" && m.capturedCount === 3);
  }
  {
    const { m, ps, hunter, start } = setup();
    ps.delete(hunter);
    m.tick(start + 10, ps);
    check("the hunter leaving (even during the head start) ends the round: survivors win", m.phase === "ended" && m.result === "hunter_left" && m.winner === "survivors");
  }
  {
    const { m, ps, hunter, start } = setup();
    for (const id of [...ps.keys()]) if (id !== hunter) ps.delete(id);
    m.tick(start + T.preparationTicks + 5, ps);
    check("every survivor leaving ends the round with no winner", m.phase === "ended" && m.result === "not_enough_players" && m.winner === "none");
  }
  {
    const { m, ps, hunter, start } = setup();
    const survivor = [...ps.keys()].find((id) => id !== hunter)!;
    ps.delete(survivor);
    m.tick(start + T.preparationTicks + 5, ps);
    check("one survivor leaving doesn't end a round that can go on", m.phase === "active");
  }
}

// ------------------------------------------------------------------ spawns
section("Spawn points");
{
  const { hunter: hunters, survivor: pool } = FARM_MAP.roleSpawns, full = MAX_PLAYERS - 1;
  const usedHunter = new Set<Vec3>(), usedSurvivor = new Set<Vec3>(), draws = new Set<string>();
  let nearest = Infinity, bad = 0;
  for (let i = 0; i < 5000; i++) {
    const n = 1 + (i % full), d = drawMatchSpawns(FARM_MAP.roleSpawns, n, rng);
    if (d.survivors.length !== n || new Set(d.survivors).size !== n || !hunters.includes(d.hunter) || !d.survivors.every((s) => pool.includes(s))) bad++;
    for (const s of d.survivors) nearest = Math.min(nearest, Math.hypot(s[0] - d.hunter[0], s[2] - d.hunter[2]));
    usedHunter.add(d.hunter);
    d.survivors.forEach((s) => usedSurvivor.add(s));
    if (n === full) draws.add(JSON.stringify(d));
  }
  check("5000 match starts: everyone gets their own point from their role's pool", bad === 0, `${bad} bad`);
  check(`no survivor ever starts within ${BALANCE.spawn.hunterDistance} m of the hunter`, nearest >= BALANCE.spawn.hunterDistance, `nearest ${nearest.toFixed(1)} m`);
  check("every point of both pools is used, and starts differ", usedHunter.size === hunters.length && usedSurvivor.size === pool.length && draws.size > 900, `${draws.size} different starts of 1000 full rooms`);
  const always = () => 0.42;
  check("the same random numbers give the same start", JSON.stringify(drawMatchSpawns(FARM_MAP.roleSpawns, full, always)) === JSON.stringify(drawMatchSpawns(FARM_MAP.roleSpawns, full, always)));
}
{
  const bodies = new PlayerBodies(), spawns = new SpawnSystem(bodies, rng), ring = FARM_MAP.spawnPoints;
  const apart = () => {
    const b = [...bodies.entries()].map(([, v]) => v.state);
    return Math.min(...b.flatMap((p, i) => b.slice(i + 1).map((q) => Math.hypot(p.x - q.x, p.z - q.z))));
  };
  const orders = new Set<string>();
  let shared = 0;
  for (let r = 0; r < 200; r++) {
    const got = ring.map((_, i) => { const at = spawns.lobbySpot(); bodies.spawn(`j${i}`, at); return ring.indexOf(at); });
    if (new Set(got).size !== ring.length || got.includes(-1)) shared++;
    orders.add(got.join());
    ring.forEach((_, i) => bodies.despawn(`j${i}`));
  }
  check(`${ring.length} joining at once, 200 times: a spawn point each, in random order`, shared === 0 && orders.size > 100, `${orders.size} orders`);
  // Three times as many as there are points.
  for (let i = 0; i < ring.length * 3; i++) bodies.spawn(`m${i}`, spawns.lobbySpot());
  const level = [...bodies.entries()].every(([, b]) => Math.abs(b.state.y + b.form.centerToBase) < 0.05 && formFitsAt(bodies.phys, b.form, b.state.x, b.state.y + 0.02, b.state.z));
  check("more players than points: the rest stand on free ground nearby, touching nobody", apart() >= 2 * PLAYER_SHAPE.radius + BALANCE.spawn.clearance - 0.01 && level, `closest pair ${apart().toFixed(2)} m`);
  for (let i = 0; i < ring.length * 3; i++) bodies.despawn(`m${i}`);

  // Points taken by a player, a disguised player and an animal; a prop standing on another.
  bodies.spawn("human", ring[0]!);
  const crate = formSpec(FARM_MAP.props, FARM_MAP.props.find((p) => p.type === "crate")!.id);
  bodies.spawnForm("copy", crate, { x: ring[1]![0], y: -crate.centerToBase, z: ring[1]![2] }, 0);
  const dog = dogBody({ x: ring[2]![0], y: 0, z: ring[2]![2], heading: 1 }, { x: 0, z: 0, bottom: 0, top: 0, radius: 0 });
  bodies.props.setRest(0, { x: ring[3]![0], y: 0, z: ring[3]![2], yaw: 0 });
  bodies.props.refresh();
  const seen = new Set<number>();
  for (let i = 0; i < 300; i++) seen.add(ring.indexOf(spawns.lobbySpot([dog])));
  check("points taken by a player, a disguise, an animal or a prop are skipped", [...seen].sort().join() === "4,5", [...seen].sort().join());
  const back = new Set<number>();
  for (let i = 0; i < 300; i++) back.add(ring.indexOf(spawns.lobbySpot([dog], new Set(["human"]))));
  check("someone being moved is not in their own way", back.has(0) && !back.has(1), [...back].sort().join());
}

// ------------------------------------------------------------------ combat
section("Combat");
const F = HOUSE.floorY;
function arena() {
  const bodies = new PlayerBodies();
  const combat = new CombatSystem(bodies);
  const ps = new Map<string, Combatant>();
  /** A human at feet (x, y, z). */
  const human = (id: string, role: Role, x: number, y: number, z: number) => {
    bodies.spawn(id, 0);
    bodies.placeAt(id, [x, y, z], 0);
    for (let i = 0; i < 20; i++) bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
    ps.set(id, { role, alive: true, health: BALANCE.survivor.maxHealth, status: role === "survivor" ? "active" : "none", protectedUntil: 0 });
  };
  /** A survivor disguised as a copy of `type`, standing at (x, y, z). */
  const disguised = (id: string, type: string, x: number, y: number, z: number) => {
    human(id, "survivor", x, y, z);
    const prop = FARM_MAP.props.find((p) => p.type === type)!.id;
    const f = formSpec(FARM_MAP.props, prop);
    bodies.setForm(id, f, createMoveState(x, y - f.centerToBase, z), -1000);
    for (let i = 0; i < 20; i++) bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
  };
  /** The view from a hunter's eye to the middle of a target's body. */
  const aimAt = (from: string, to: string): MoveInput => {
    const a = bodies.get(from)!, b = bodies.get(to)!;
    const eye = { x: a.state.x, y: a.state.y + a.form.centerToEye, z: a.state.z };
    const h = b.form.type ? b.form.type.collision.height : 1.8;
    const ty = b.state.y + b.form.centerToBase + h / 2;
    const dx = b.state.x - eye.x, dy = ty - eye.y, dz = b.state.z - eye.z;
    return { buttons: 0, yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  };
  return { bodies, combat, ps, human, disguised, aimAt };
}
{
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  // A crate only rocks when struck (barrels, drums, ladders and bales are bowled over: checked below).
  a.disguised("S", "crate", -1, 0, -7.8);
  a.human("T", "survivor", 1, 0, -6); // another survivor, a bystander
  const r = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  const s = a.bodies.get("S")!.state;
  check("a valid swing hits a disguised survivor", r.ok && r.victim === "S" && r.damage === BALANCE.melee.damage, JSON.stringify(r));
  check("damage is applied by the server", a.ps.get("S")!.health === BALANCE.survivor.maxHealth - BALANCE.melee.damage, `health ${a.ps.get("S")!.health}`);
  check("knockback pushes the copy away from the hunter (with a hop and a tip)", s.vz < -3 && s.vy > 0 && Math.hypot(s.tiltVX, s.tiltVZ) > 0, `v (${s.vx.toFixed(1)}, ${s.vy.toFixed(1)}, ${s.vz.toFixed(1)}), tip rate ${Math.hypot(s.tiltVX, s.tiltVZ).toFixed(2)}`);
  for (let i = 0; i < 120; i++) a.bodies.step("S", { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
  const tip = a.bodies.get("S")!.form.params.tip!;
  check("a struck prop tips within its limits and settles upright", s.tiltX === 0 && s.tiltZ === 0 && s.grounded, `limit ${(tip.maxTilt * 57.3).toFixed(0)}°`);
  check("the bystander was not touched", a.ps.get("T")!.health === BALANCE.survivor.maxHealth);

  const again = a.combat.swing("H", a.aimAt("H", "S"), 1000 + 10, a.ps, true);
  check("a second swing inside the cooldown is refused", !again.ok && again.reason === "cooldown");
  const same = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  check("two swings in the same tick: only one counts", !same.ok && same.reason === "cooldown");
  const later = a.combat.swing("H", a.aimAt("H", "S"), 1000 + BALANCE.melee.cooldownTicks, a.ps, true);
  check("after the cooldown the hunter can swing again", later.ok);

  const bySurvivor = a.combat.swing("T", a.aimAt("T", "S"), 5000, a.ps, true);
  check("survivors cannot attack", !bySurvivor.ok && bySurvivor.reason === "not_hunter");
  const lobby = a.combat.swing("H", a.aimAt("H", "S"), 9000, a.ps, false);
  check("no attacks outside an active match", !lobby.ok && lobby.reason === "not_active");
}
// Prop variety: top-heavy and round props are knocked over by a hit; the rest only rock.
for (const type of ["barrel", "drum", "ladder", "round_bale", "crate", "rocking_chair"]) {
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("S", type, -1, 0, -7.9);
  const r = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  const s = a.bodies.get("S")!.state;
  const topples = a.bodies.get("S")!.form.params.tip!.hitTopple;
  const fellNow = s.pose === POSE.falling;
  const x0 = s.x, z0 = s.z;
  let lay = false, far = 0;
  for (let i = 0; i < 60 * 6; i++) {
    a.bodies.step("S", { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
    if (s.pose === POSE.lying) lay = true;
    far = Math.max(far, Math.hypot(s.x - x0, s.z - z0));
  }
  check(
    topples ? `hit: a ${type} is knocked over and lies down` : `hit: a ${type} only rocks (stays upright)`,
    r.ok && r.victim === "S" && (topples ? fellNow && lay : !fellNow && !lay && s.pose === POSE.upright),
    `pose ${s.pose}, tiltX ${s.tiltX.toFixed(2)}`,
  );
  // Bowled over, not launched: a struck drum must not roll away across the farm.
  check(`hit: a ${type} ends up within a few metres`, far < 4, `${far.toFixed(2)} m`);
}
{
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("S", "barrel", -1, 0, -6 - (BALANCE.melee.range + 1.0));
  const r = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  check("out of range: no damage", r.ok && r.victim === null && a.ps.get("S")!.health === BALANCE.survivor.maxHealth, `${(BALANCE.melee.range + 1).toFixed(1)} m away`);
}
{
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("S", "barrel", -1, 0, -7.8);
  const look = a.aimAt("H", "S");
  const r = a.combat.swing("H", { ...look, yaw: look.yaw + Math.PI / 2 }, 1000, a.ps, true);
  check("outside the swing cone: no damage", r.ok && r.victim === null);
}
{
  // Survivor inside the kitchen against the east wall; hunter outside, 1.4 m away through the wall.
  const a = arena();
  a.human("H", "hunter", -7.2, 0, 8.8);
  a.disguised("S", "drum", -8.6, F, 8.8);
  const r = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  check("no hits through walls", r.ok && r.victim === null && a.ps.get("S")!.health === BALANCE.survivor.maxHealth, r.ok ? `impact ${r.impact ? "on the wall" : "none"}` : "");
}
{
  // Hitting an ordinary prop: same kind of result as any miss, nothing about players.
  const a = arena();
  const drum = FARM_MAP.props.find((p) => p.type === "drum" && p.pos[0] === -6.5)!;
  a.human("H", "hunter", drum.pos[0], 0, drum.pos[2] - 1.4);
  a.disguised("S", "drum", -1, 0, -12); // a disguised survivor far away
  const eye = a.bodies.get("H")!;
  const dz = drum.pos[2] - eye.state.z, dy = 0.45 - (eye.state.y + eye.form.centerToEye);
  const r = a.combat.swing("H", { buttons: 0, yaw: Math.atan2(0, -dz), pitch: Math.atan2(dy, Math.abs(dz)) }, 1000, a.ps, true);
  check("hitting an ordinary prop damages nobody and reveals nothing", r.ok && r.victim === null && r.damage === 0 && r.impact !== null && Math.abs(r.impact.z - (drum.pos[2] - propType("drum").collision.radius)) < 0.05,
    r.ok && r.impact ? `impact on the drum at z ${r.impact.z.toFixed(2)}` : "");
}
{
  // A survivor in human form takes full damage too.
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.human("S", "survivor", -1, 0, -7.6);
  const r = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  const s = a.bodies.get("S")!.state;
  check("survivors in human form take full damage and are knocked back", r.ok && r.victim === "S" && r.damage === BALANCE.melee.damage && a.ps.get("S")!.health === BALANCE.survivor.maxHealth - BALANCE.melee.damage && s.vz < 0 && s.vy > 0,
    r.ok ? `victim ${r.victim} damage ${r.damage} v ${s.vz.toFixed(2)},${s.vy.toFixed(2)}` : "");
}
{
  // Health floor and elimination.
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("S", "crate", -1, 0, -7.6);
  const results: Array<{ victim: string | null; damage: number; downed: boolean }> = [];
  for (let i = 0; i < 4; i++) {
    const s = a.bodies.get("S")!;
    s.state.x = Math.fround(-1); s.state.z = Math.fround(-7.6); s.state.vx = s.state.vz = 0; // put it back after each knockback
    for (let k = 0; k < 30; k++) a.bodies.step("S", { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
    const r = a.combat.swing("H", a.aimAt("H", "S"), 1000 + i * BALANCE.melee.cooldownTicks, a.ps, true);
    if (r.ok) results.push({ victim: r.victim, damage: r.damage, downed: r.downed });
    if (r.ok && r.downed) a.ps.get("S")!.status = "downed"; // (the room's RoundSystem does this)
  }
  const hp = a.ps.get("S")!.health;
  const hitsToKill = Math.ceil(BALANCE.survivor.maxHealth / BALANCE.melee.damage);
  check(`${hitsToKill} hits down a survivor`, results[hitsToKill - 1]?.downed === true && results.slice(0, hitsToKill - 1).every((r) => !r.downed), results.map((r) => `${r.damage}${r.downed ? " (downed)" : ""}`).join(", "));
  check("health never goes below zero; downed survivors can't be hit again", hp === 0 && results[hitsToKill]?.victim === null, `health ${hp}`);
}
{
  // A rescued survivor is protected for a moment.
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("S", "barrel", -1, 0, -7.8);
  a.ps.get("S")!.protectedUntil = 1000 + BALANCE.rescue.protectionTicks;
  const r = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  check("a just-rescued survivor can't be hurt during the recovery period", r.ok && r.victim === null && a.ps.get("S")!.health === BALANCE.survivor.maxHealth);
}

// ---------------------------------------------------------- melee feel: sweep, padding, assist
section("Melee: swept hits, forgiveness and aim assist");
const MEL = BALANCE.melee;
/** Puts a body at feet (x, y, z), standing still, and lets it settle. */
function moveTo(a: ReturnType<typeof arena>, id: string, x: number, y: number, z: number) {
  const b = a.bodies.get(id)!;
  a.bodies.placeAt(id, [x, y, z], 0);
  b.state.vx = b.state.vy = b.state.vz = 0;
  for (let k = 0; k < 10; k++) a.bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
}
/** Remembers `id` where it is now for the ticks [from, to] (what the room does every tick). */
function remember(a: ReturnType<typeof arena>, id: string, from: number, to: number) {
  for (let t = from; t <= to; t++) a.combat.record(t, [id]);
}
{
  // A survivor dashes out of reach: within the sweep window the swing still lands where the hunter saw them.
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("S", "barrel", -1, 0, -7.8);
  const look = a.aimAt("H", "S");
  remember(a, "S", 1000 - MEL.sweepTicks, 999);
  moveTo(a, "S", -1, 0, -6 - (MEL.range + 0.9)); // now out of reach, in plain sight
  const r = a.combat.swing("H", look, 1000, a.ps, true);
  check(`swept: a survivor who was in reach within the last ${MEL.sweepTicks} ticks is hit (no slipping between ticks)`, r.ok && r.victim === "S", r.ok ? `victim ${r.victim}` : "");
}
{
  // The same dash, but longer ago than the window: a clean dodge.
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("S", "barrel", -1, 0, -7.8);
  const look = a.aimAt("H", "S");
  remember(a, "S", 1000 - MEL.sweepTicks - 12, 1000 - MEL.sweepTicks - 1);
  moveTo(a, "S", -1, 0, -6 - (MEL.range + 0.9));
  remember(a, "S", 1000 - MEL.sweepTicks, 999);
  const r = a.combat.swing("H", look, 1000, a.ps, true);
  check("a survivor who got out of reach before the window is not hit (dodging works)", r.ok && r.victim === null && a.ps.get("S")!.health === BALANCE.survivor.maxHealth);
}
{
  // Was in sight a moment ago, now behind the farmhouse wall: no hit through the wall.
  const c = arena();
  c.human("H", "hunter", -5.6, 0, 8.8);
  c.disguised("S", "drum", -7.1, 0, 8.0);
  const control = c.combat.swing("H", c.aimAt("H", "S"), 1000, c.ps, true);
  check("(control) out by the wall, the survivor is hit", control.ok && control.victim === "S");
  const a = arena();
  a.human("H", "hunter", -5.6, 0, 8.8);
  a.disguised("S", "drum", -7.1, 0, 8.0);
  const look = a.aimAt("H", "S");
  remember(a, "S", 1000 - MEL.sweepTicks, 999);
  moveTo(a, "S", -8.6, F, 8.8); // inside the kitchen, the wall in between
  const r = a.combat.swing("H", look, 1000, a.ps, true);
  check("swept hits need the survivor in sight now: ducking behind a wall saves them", r.ok && r.victim === null && a.ps.get("S")!.health === BALANCE.survivor.maxHealth);
}
{
  // A teleport (respawn, release) is never swept across.
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("S", "barrel", -1, 0, -7.8);
  const look = a.aimAt("H", "S");
  remember(a, "S", 1000 - MEL.sweepTicks, 999);
  moveTo(a, "S", -1, 0, -14);
  const r = a.combat.swing("H", look, 1000, a.ps, true);
  check("no sweep across a teleport", r.ok && r.victim === null);
}
{
  // The hunter's ping moves the window back, without making it longer.
  const LAG = MEL.maxPingTicks, W = MEL.sweepTicks;
  /** A survivor in reach during the ticks [from, to] before the swing and well out of it otherwise. */
  const swingWith = (from: number, to: number, ping: number) => {
    const a = arena();
    a.human("H", "hunter", -1, 0, -6);
    a.disguised("S", "barrel", -1, 0, -7.8);
    const look = a.aimAt("H", "S"), out = -6 - (MEL.range + 0.9);
    const near = () => moveTo(a, "S", -1, 0, -7.8), away = () => moveTo(a, "S", -1, 0, out);
    for (let ago = LAG + W + 6; ago >= 1; ago--) {
      if (ago <= from && ago >= to) near(); else away();
      a.combat.record(1000 - ago, ["S"]);
    }
    away();
    const r = a.combat.swing("H", look, 1000, a.ps, true, ping);
    return r.ok && r.victim === "S";
  };
  check("ping: where the hunter saw them counts, however late the swing arrives", swingWith(LAG + W, LAG + W - 1, LAG) && swingWith(6 + W, 5 + W, 6));
  check("...and wouldn't without the ping", !swingWith(LAG + W, LAG + W - 1, 0) && !swingWith(6 + W, 5 + W, 0));
  check("the window is no longer for it: what the hunter hadn't seen yet doesn't count", !swingWith(LAG - 2, 1, LAG) && swingWith(LAG - 2, 1, 0));
  check(`no more than ${LAG} ticks, whatever the ping`, !swingWith(LAG + W + 3, LAG + W + 2, 60) && swingWith(LAG + W, LAG + W - 1, 60));
  check("a nonsense ping is none", swingWith(W, W - 1, -50) && !swingWith(LAG + W, LAG + W - 1, -50));
}
{
  // With ping: cover still saves, a teleport is never followed, and someone who isn't remembered is judged where they are.
  const behind = arena();
  behind.human("H", "hunter", -5.6, 0, 8.8);
  behind.disguised("S", "drum", -7.1, 0, 8.0);
  const look = behind.aimAt("H", "S");
  remember(behind, "S", 1000 - MEL.sweepTicks - MEL.maxPingTicks, 999);
  moveTo(behind, "S", -8.6, F, 8.8);
  const r = behind.combat.swing("H", look, 1000, behind.ps, true, MEL.maxPingTicks);
  check("ping: ducking behind a wall still saves them", r.ok && r.victim === null);
  const t = arena();
  t.human("H", "hunter", -1, 0, -6);
  t.disguised("S", "barrel", -1, 0, -14);
  remember(t, "S", 1000 - MEL.sweepTicks - MEL.maxPingTicks, 999);
  moveTo(t, "S", -1, 0, -7.8);
  const u = t.combat.swing("H", t.aimAt("H", "S"), 1000, t.ps, true, MEL.maxPingTicks);
  check("ping: after a teleport they are judged where they are now", u.ok && u.victim === "S");
  const n = arena();
  n.human("H", "hunter", -1, 0, -6);
  n.disguised("S", "barrel", -1, 0, -7.8);
  const v = n.combat.swing("H", n.aimAt("H", "S"), 1000, n.ps, true, MEL.maxPingTicks);
  check("ping: with nothing remembered, too", v.ok && v.victim === "S");
}
{
  const m = new PingMeter();
  const go = (at: number, back: number) => { const id = m.probe(at); if (id !== null) m.answer(id, at + back); return id; };
  check("ping meter: nothing measured is no ping", m.ms === 0);
  go(0, 80); go(1000, 300); go(2000, 85);
  check("the best of the last few round trips: one slow answer doesn't count", m.ms === 80 && m.probe(2001) === null);
  for (let k = 3; k < 12; k++) go(k * 1000, 140);
  check("it follows a connection that got slower", m.ms === 140);
  const id = m.probe(20000)!;
  for (const bad of [id + 1, "x", null, NaN, -1, {}, undefined]) m.answer(bad, 20001);
  m.answer(id - 1, 20001);
  check("answers to nothing are ignored", m.ms === 140);
  const read = () => m.ms;
  m.answer(id, 20100);
  const once = read();
  m.answer(id, 20001);
  check("a late second answer changes nothing", once === 100 && read() === 100);
  for (let k = 0; k < 50; k++) m.probe(30000 + k * 1000);
  m.reset();
  check("a new connection is measured afresh", m.ms === 0);
}
{
  // Aim assist: a survivor close by, a little outside the normal cone, is hit; the same angle further away is not.
  const offAt = (d: number) => {
    const a = arena();
    a.human("H", "hunter", -1, 0, -6);
    a.disguised("S", "barrel", -1, 0, -6 - d);
    const look = a.aimAt("H", "S");
    // Turn away from the body until it is between the normal cone and the assist cone.
    const edge = (MEL.coneHalfAngleDeg + MEL.assistConeHalfAngleDeg) / 2;
    return a.combat.swing("H", { ...look, yaw: look.yaw + (edge * Math.PI) / 180 }, 1000, a.ps, true);
  };
  const near = offAt(1.4), far = offAt(MEL.assistRange + 0.9); // (assist range is measured to the near side of the body)
  check(`aim assist: within ${MEL.assistRange} m a survivor just outside the ${MEL.coneHalfAngleDeg}° cone is hit`, near.ok && near.victim === "S", near.ok ? `victim ${near.victim}` : "");
  check("no assist further away: the same miss stays a miss", far.ok && far.victim === null, far.ok ? `victim ${far.victim}` : "");
}
{
  // Two survivors in reach: one swing, one victim, the one nearest the crosshair (not simply the nearest).
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.disguised("A", "barrel", -0.2, 0, -7.2); // close, off to the side
  a.disguised("B", "barrel", -1, 0, -8.1); // further, dead ahead
  const r = a.combat.swing("H", a.aimAt("H", "B"), 1000, a.ps, true);
  const hurt = ["A", "B"].filter((id) => a.ps.get(id)!.health < BALANCE.survivor.maxHealth);
  check("one swing hurts one survivor: the one nearest the aim", r.ok && r.victim === "B" && hurt.length === 1, `victim ${r.ok ? r.victim : "-"}, hurt ${hurt.join(",")}`);
}
{
  // Padding: a body whose surface is just past the reach still counts, by no more than the padding.
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  const r0 = propType("barrel").collision.radius;
  a.disguised("S", "barrel", -1, 0, -6 - (MEL.range + r0 + MEL.reachPadding * 0.5));
  const near = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  const b = arena();
  b.human("H", "hunter", -1, 0, -6);
  b.disguised("S", "barrel", -1, 0, -6 - (MEL.range + r0 + MEL.reachPadding + 0.25));
  const far = b.combat.swing("H", b.aimAt("H", "S"), 1000, b.ps, true);
  check(`reach padding: ${MEL.reachPadding * 100} cm of grace past the body, no more`, near.ok && near.victim === "S" && far.ok && far.victim === null, `near ${near.ok ? near.victim : "-"}, far ${far.ok ? far.victim : "-"}`);
}

console.log(failures === 0 ? "\nAll match and combat checks passed." : `\n${failures} match/combat check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);

