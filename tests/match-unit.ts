/**
 * Match and combat rules, unit-tested without a server:  npm run test:match
 *
 * MatchSystem: start conditions, countdown, exactly one hunter, fair rotation,
 * fixed roles during a match, end conditions, return to the lobby.
 * CombatSystem (real farm physics): who may swing, cooldown, range, cone,
 * walls, only disguised survivors take damage, health floor, knockback.
 */
import {
  BALANCE, FARM_MAP, FIXED_DT, HOUSE, initPhysics, propType, createMoveState, formSpec,
  type MoveInput, type Role,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { CombatSystem, type Combatant } from "../server/src/systems/CombatSystem.js";
import { MatchSystem, type MatchPlayer } from "../server/src/systems/MatchSystem.js";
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
const players = (n: number, ready = true) => new Map<string, MatchPlayer>(Array.from({ length: n }, (_, i) => [`p${i + 1}`, { role: "none" as Role, ready, alive: true, health: 100, status: "none" as SurvivorStatus, captures: 0 }]));
let seed = 1;
const rng = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
{
  const m = new MatchSystem(rng);
  const three = players(3);
  m.tick(0, three);
  check("a match can't start with 3 players", m.phase === "lobby" && m.startBlocker(three) !== null, m.startBlocker(three) ?? "");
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
  check("exactly one hunter, everyone else a survivor", roles.filter((r) => r === "hunter").length === 1 && roles.filter((r) => r === "survivor").length === 3, roles.join(", "));
  check("everyone starts alive with full health, not ready; survivors active", [...four.values()].every((p) => p.alive && p.health === BALANCE.survivor.maxHealth && !p.ready && (p.role === "hunter" ? p.status === "none" : p.status === "active")));
  check("a match in progress can't be started again", m.startBlocker(four) === "match in progress");
  const before = roles.join();
  for (let t = 0; t < 50; t++) m.tick(1000 + t, four);
  check("roles stay fixed during the match", [...four.values()].map((p) => p.role).join() === before);
  check("someone joining mid-match spectates", m.roleForNewcomer() === "spectator");
}
{
  const m = new MatchSystem(rng);
  const six = players(6);
  const hunters: string[] = [];
  let tick = 0;
  for (let round = 0; round < 12; round++) {
    m.tick(tick++, six);
    const start = m.tick((tick += BALANCE.match.countdownTicks), six).find((e) => e.kind === "start");
    if (start?.kind === "start") hunters.push(start.hunter);
    // End the round: capture everyone, wait out the result screen.
    six.forEach((p) => { if (p.role === "survivor") p.status = "captured"; });
    m.tick(tick++, six);
    m.tick((tick += BALANCE.match.endedHoldTicks), six);
    six.forEach((p) => (p.ready = true));
  }
  const counts = [...six.keys()].map((id) => hunters.filter((h) => h === id).length);
  const repeats = hunters.filter((h, i) => i > 0 && h === hunters[i - 1]).length;
  check("hunter rotates fairly over rounds (everyone hunts equally often)", hunters.length === 12 && Math.max(...counts) - Math.min(...counts) === 0, `hunts per player: ${counts.join(", ")}`);
  check("nobody is hunter twice in a row", repeats === 0, hunters.join(" "));
}
section("Round phases, timer and results");
{
  const T = BALANCE.match;
  const setup = () => {
    const m = new MatchSystem(rng);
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
  a.disguised("S", "barrel", -1, 0, -7.8);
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
  // A survivor in human form is not a valid target (spec: player-controlled props only).
  const a = arena();
  a.human("H", "hunter", -1, 0, -6);
  a.human("S", "survivor", -1, 0, -7.6);
  const r = a.combat.swing("H", a.aimAt("H", "S"), 1000, a.ps, true);
  check("survivors in human form are not damaged", r.ok && r.victim === null && a.ps.get("S")!.health === BALANCE.survivor.maxHealth, `canHitHumanSurvivors=${BALANCE.melee.canHitHumanSurvivors}`);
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

console.log(failures === 0 ? "\nAll match and combat checks passed." : `\n${failures} match/combat check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);

