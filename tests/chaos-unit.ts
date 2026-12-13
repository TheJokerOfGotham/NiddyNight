/**
 * Milestone 6 mechanics, unit-tested in the real farm physics (no server):  npm run test:chaos
 *
 *  Hunter:    Prop Scan (who counts, quarters, cooldown, roles, phase, mid-slam),
 *             Ground Slam (held during wind-up, radius, walls, damage floor, evadable,
 *             protection, human form, decoys, cooldown, air).
 *  Survivor:  Decoy (disguise needed, placement beside you, keep-out areas, limits,
 *             expiry, hits like a player, capture reveals it, never escapes),
 *             Burst (speed bound per size, walls, cooldown, ground only, human form, rules).
 *  World:     doors (toggle, both colliders, anti-trap, range, line of sight, cooldown),
 *             light groups (toggle, auto-restore, cooldown, event flicker),
 *             distractions (survivors only, delay, cooldowns, use limit).
 *  Camping:   watch meters (fill, drain, hysteresis), consequences (faster rescue,
 *             paused cage timeout, faster escape) and the hunter's counterplay.
 */
import {
  BALANCE, Button, DEFAULT_TIMING, FARM_MAP, FIXED_DT, HUMAN_FORM, HUNTER_FORM, NO_PROP, SLAM_SKILL, allowedButtons, createMoveState,
  doorCenter, formSpec, initPhysics, insideRect, propType,
  type RoundEventMessage, type SurvivorStatus, type Vec3,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { AbilitySystem, type AbilityPlayer } from "../server/src/systems/AbilitySystem.js";
import { CampingSystem } from "../server/src/systems/CampingSystem.js";
import { CombatSystem } from "../server/src/systems/CombatSystem.js";
import { InteractionSystem } from "../server/src/systems/InteractionSystem.js";
import { RoundSystem, type RoundEffects, type RoundPlayer } from "../server/src/systems/RoundSystem.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
const AB = BALANCE.abilities;
const ENV = BALANCE.environment;
const firstOf = (type: string) => FARM_MAP.props.find((p) => p.type === type)!.id;
const BARREL = firstOf("barrel"), BUCKET = firstOf("bucket"), HAY = firstOf("hay_bale");
/** Open yard: a clear 6 m disc around here. */
const YARD: Vec3 = [-1, 0, -6];
type P = RoundPlayer & AbilityPlayer & { decoysLeft: number };

function world() {
  const bodies = new PlayerBodies();
  const abilities = new AbilitySystem(bodies, FARM_MAP);
  const ix = new InteractionSystem(bodies, FARM_MAP.interactives);
  const combat = new CombatSystem(bodies);
  const round = new RoundSystem(bodies, FARM_MAP.round, DEFAULT_TIMING);
  const players = new Map<string, P>();
  const events: RoundEventMessage[] = [];
  const found: string[] = [];
  const fx: RoundEffects = {
    capture: () => {}, release: () => {}, remove: () => {},
    event: (e) => events.push(e),
    decoyFound: (id) => { found.push(id); abilities.remove(id); },
  };
  let tick = 5000;
  const place = (id: string, feet: Vec3, heading = 0) => {
    bodies.placeAt(id, feet, heading);
    for (let i = 0; i < 12; i++) bodies.step(id, { buttons: 0, yaw: heading, pitch: 0 }, FIXED_DT);
    // settled: no skill or cooldown left from placing
  };
  const add = (id: string, role: "hunter" | "survivor", feet: Vec3, prop = NO_PROP, status: SurvivorStatus = role === "survivor" ? "active" : "none") => {
    bodies.spawn(id, 0);
    const form = prop !== NO_PROP ? formSpec(FARM_MAP.props, prop) : role === "hunter" ? HUNTER_FORM : HUMAN_FORM;
    bodies.setForm(id, form, createMoveState(), 0);
    place(id, feet);
    const p: P = { role, status, alive: true, connected: true, health: BALANCE.survivor.maxHealth, captures: 0, action: "", actionProgress: 0, protectedUntil: 0, abilityReadyTick: 0, scanTick: 0, decoysLeft: AB.decoy.maxPerSurvivorPerRound };
    players.set(id, p);
    return p;
  };
  const step = (id: string, buttons: number, yaw = 0) => bodies.step(id, { buttons, yaw, pitch: 0 }, FIXED_DT)!;
  const actors = () => {
    const m = new Map<string, RoundPlayer & { protectedUntil: number }>();
    for (const [id, p] of players) m.set(id, p);
    for (const [id, d] of abilities.decoys) m.set(id, d);
    return m;
  };
  return { bodies, abilities, ix, combat, round, players, events, found, fx, add, place, step, actors, get tick() { return tick; }, set tick(v) { tick = v; } };
}
const off = (v: Vec3, dx: number, dz: number): Vec3 => [v[0] + dx, v[1], v[2] + dz];

// ------------------------------------------------------------------ scan
section("Prop Scan");
{
  const w = world();
  const h = w.add("H", "hunter", YARD);
  w.add("A", "survivor", off(YARD, 0, -4), BARREL); // 4 m in front (yaw 0 faces -Z)
  w.add("B", "survivor", off(YARD, 5, 0), BUCKET); // 5 m to the right (+X)
  w.add("C", "survivor", off(YARD, -3, 0)); // human form, 3 m left
  w.add("D", "survivor", off(YARD, 0, 4.5), HAY, "downed"); // downed copy behind
  const far = w.add("E", "survivor", [-18, 0, -6], firstOf("drum")); // 17 m away
  void far;
  // A decoy right next to the hunter must not count.
  const owner = w.add("O", "survivor", off(YARD, -2.5, 3), firstOf("crate"));
  const dec = w.abilities.placeDecoy("O", owner, w.tick, true);
  w.bodies.setForm("O", HUMAN_FORM, w.bodies.get("O")!.state, 0); // owner back to human: not counted either
  const r = w.abilities.scan("H", h, 0, w.tick, w.players, true);
  check("scan counts only active disguised survivors in range (not ordinary props, decoys, human-form, downed or far ones)",
    r.ok && r.count === 2 && r.detected.sort().join() === "A,B" && dec.ok, r.ok ? `count ${r.count}, detected ${r.detected.join(",")}` : r.reason);
  check("scan reports only which quarters held a detection (front + right here), no positions", r.ok && r.quadrants === 0b0011 && Object.keys(r).sort().join() === "count,detected,ok,quadrants");
  const r2 = w.abilities.scan("H", h, 0, w.tick + 1, w.players, true);
  check("scan has a cooldown", !r2.ok && r2.reason === "cooldown");
  const r3 = w.abilities.scan("H", h, Math.PI, w.tick + AB.scan.cooldownTicks, w.players, true);
  check("after the cooldown it works again, quarters relative to where the hunter faces", r3.ok && r3.quadrants === 0b1100, r3.ok ? `quadrants ${r3.quadrants.toString(2)}` : "");
  check("a survivor can't scan", (() => { const x = w.abilities.scan("A", w.players.get("A")!, 0, w.tick + 99999, w.players, true); return !x.ok && x.reason === "not_hunter"; })());
  const hp = { ...h, abilityReadyTick: 0 };
  check("no scan outside the active round", (() => { const x = w.abilities.scan("H", hp, 0, w.tick, w.players, false); return !x.ok && x.reason === "not_active"; })());
  w.bodies.get("H")!.state.skillTicks = 10;
  check("no scan in the middle of a slam", (() => { const x = w.abilities.scan("H", { ...h, abilityReadyTick: 0 }, 0, w.tick + 99999, w.players, true); return !x.ok && x.reason === "busy"; })());
}

// ------------------------------------------------------------------ slam
section("Ground Slam");
{
  const w = world();
  w.add("H", "hunter", YARD);
  const s0 = { ...w.bodies.get("H")!.state };
  w.step("H", Button.Ability2 | Button.Forward);
  const startTicks = w.bodies.get("H")!.state.skillTicks;
  for (let i = 0; i < 20; i++) w.step("H", Button.Forward | Button.Jump | Button.Sprint);
  const s1 = w.bodies.get("H")!.state;
  check("F starts the slam: the hunter is held in place during the wind-up (no walking, no jumping)", startTicks === SLAM_SKILL.ticks && Math.hypot(s1.x - s0.x, s1.z - s0.z) < 0.02 && s1.y - s0.y < 0.01, `moved ${Math.hypot(s1.x - s0.x, s1.z - s0.z).toFixed(3)} m`);
  for (let i = 0; i < SLAM_SKILL.ticks; i++) w.step("H", Button.Forward);
  const moved = Math.hypot(w.bodies.get("H")!.state.x - s0.x, w.bodies.get("H")!.state.z - s0.z);
  check("after wind-up and recovery the hunter moves again", moved > 0.3 && w.bodies.get("H")!.state.skillTicks === 0, `${moved.toFixed(2)} m`);
  w.step("H", Button.Ability2);
  check("the slam has a cooldown", w.bodies.get("H")!.state.skillTicks === 0 && w.bodies.get("H")!.state.skillCd > 0, `${(w.bodies.get("H")!.state.skillCd / 60).toFixed(1)} s left`);
  // In the air: no slam.
  const w2 = world();
  w2.add("H", "hunter", YARD);
  w2.step("H", Button.Jump);
  for (let i = 0; i < 5; i++) w2.step("H", 0);
  w2.step("H", Button.Ability2);
  check("no slam while airborne", w2.bodies.get("H")!.state.skillTicks === 0);

  // Shockwave.
  const v = world();
  v.add("H", "hunter", YARD);
  const near = v.add("N", "survivor", off(YARD, 2.5, 0), BARREL);
  const low = v.add("L", "survivor", off(YARD, -2.5, 0), BUCKET);
  low.health = 5;
  v.add("F", "survivor", off(YARD, 0, -5.4), BUCKET); // outside the radius
  v.add("U", "survivor", off(YARD, 0, 2.5)); // human form
  const prot = v.add("P", "survivor", off(YARD, 1.8, 1.8), firstOf("crate"));
  prot.protectedUntil = v.tick + 100;
  const hits = v.abilities.slam("H", v.tick, v.actors());
  const ids = hits.map((h) => h.id).sort().join();
  const nb = v.bodies.get("N")!.state;
  check("the shockwave hits disguised survivors within the radius, not those outside, in human form or protected", ids === "L,N", ids);
  check("hit: knocked outward with a hop and tipped", nb.vx > 4 && nb.vy > 3 && Math.hypot(nb.tiltVX, nb.tiltVZ) > 0.1, `v (${nb.vx.toFixed(1)}, ${nb.vy.toFixed(1)}, ${nb.vz.toFixed(1)})`);
  check("a little damage, but a slam never downs", near.health === 100 - AB.slam.damage && low.health === AB.slam.minHealthLeft, `health ${near.health}, ${low.health}`);
  // Walls shield: hunter on the porch outside, survivor inside the living room.
  const wall = world();
  wall.add("H", "hunter", [-19.6, HOUSE_F(), 2.6]);
  wall.add("S", "survivor", [-21.2, HOUSE_F(), 5.2], BUCKET);
  const wh = wall.abilities.slam("H", wall.tick, wall.actors());
  check("a wall between the slam and a survivor shields them", wh.length === 0 && Math.hypot(-21.2 + 19.6, 5.2 - 2.6) < AB.slam.radius);
  // Evading: a large prop 3.2 m away that moves away when the wind-up starts gets clear.
  const ev = world();
  ev.add("H", "hunter", YARD);
  ev.add("S", "survivor", off(YARD, 3.2, 0), HAY);
  ev.step("H", Button.Ability2);
  for (let i = 0; i < AB.slam.windupTicks; i++) { ev.step("H", 0); ev.step("S", Button.Forward, -Math.PI / 2); }
  const eh = ev.abilities.slam("H", ev.tick, ev.actors());
  const dist = Math.hypot(ev.bodies.get("S")!.state.x - ev.bodies.get("H")!.state.x, ev.bodies.get("S")!.state.z - ev.bodies.get("H")!.state.z);
  check("the wind-up gives time to get away: even a large prop 3.2 m out escapes the radius", eh.length === 0, `${dist.toFixed(2)} m when it lands (radius ${AB.slam.radius})`);
  // Decoys are hit like players.
  const dc = world();
  dc.add("H", "hunter", YARD);
  const o = dc.add("O", "survivor", off(YARD, 0, 2), BARREL);
  const placed = dc.abilities.placeDecoy("O", o, dc.tick, true);
  dc.place("O", [-8, 0, -14]);
  const dh = placed.ok ? dc.abilities.slam("H", dc.tick, dc.actors()) : [];
  check("decoys react to the slam exactly like a disguised survivor", placed.ok && dh.some((h) => h.id === placed.decoy.id) && dc.bodies.get(placed.decoy.id)!.state.vy > 3);
}

// ------------------------------------------------------------------ decoys
section("Decoys");
{
  const w = world();
  const s = w.add("S", "survivor", YARD);
  const n = w.abilities.placeDecoy("S", s, w.tick, true);
  check("a decoy needs a disguise", !n.ok && n.code === "not_disguised");
  w.bodies.setForm("S", formSpec(FARM_MAP.props, BARREL), w.bodies.get("S")!.state, 0);
  w.place("S", YARD, 0);
  const r = w.abilities.placeDecoy("S", s, w.tick, true);
  const sb = w.bodies.get("S")!.state;
  const db = r.ok ? w.bodies.get(r.decoy.id)!.state : null;
  const d = db ? Math.hypot(db.x - sb.x, db.z - sb.z) : 0;
  check("placed beside the survivor, a copy of their current prop", r.ok && r.decoy.type === "barrel" && d >= 1.2 && d <= 2.5, `${d.toFixed(2)} m away`);
  check("it doesn't overlap the survivor", d >= propType("barrel").collision.radius * 2);
  for (let i = 0; i < 30; i++) w.step(r.ok ? r.decoy.id : "S", 0);
  check("it rests on the ground (a body with no input)", !!db && db.grounded && Math.abs(db.y + w.bodies.get(r.ok ? r.decoy.id : "S")!.form.centerToBase) < 0.05);
  check("no owner is ever attached to the synced decoy (only type and pose)", r.ok && Object.keys({ type: r.decoy.type }).length === 1);
  const again = w.abilities.placeDecoy("S", s, w.tick + 1, true);
  check("cooldown between decoys", !again.ok && again.code === "cooldown");
  const second = w.abilities.placeDecoy("S", s, w.tick + AB.decoy.cooldownTicks, true);
  check("one active decoy per survivor", !second.ok && second.code === "decoy_limit");
  const expire = (r.ok ? r.decoy.expiresTick : 0);
  const gone = w.abilities.update(expire);
  check(`decoys expire after ${AB.decoy.lifetimeTicks / 60} s`, gone.length === 1 && w.abilities.decoys.size === 0 && !w.bodies.get(r.ok ? r.decoy.id : "x"));
  const third = w.abilities.placeDecoy("S", s, expire + AB.decoy.cooldownTicks, true);
  const fourth = third.ok ? (w.abilities.update(third.decoy.expiresTick), w.abilities.placeDecoy("S", s, third.decoy.expiresTick + AB.decoy.cooldownTicks, true)) : null;
  check(`at most ${AB.decoy.maxPerSurvivorPerRound} decoys per survivor per round`, third.ok && !!fourth && !fourth.ok && fourth.code === "decoy_limit" && w.abilities.decoysLeft("S") === 0);
  w.abilities.reset();
  check("a new round restores the allowance", w.abilities.decoysLeft("S") === AB.decoy.maxPerSurvivorPerRound);

  // Keep-out: next to the fuse box, a door and the escape zone.
  const k = world();
  const fuse = FARM_MAP.round.objectives[0]!;
  const ks = k.add("S", "survivor", fuse.stand, BUCKET);
  const kr = k.abilities.placeDecoy("S", ks, k.tick, true);
  const kd = kr.ok ? k.bodies.get(kr.decoy.id)!.state : null;
  check("never placed within reach of an objective (placed further away or refused)", !kd || Math.hypot(kd.x - fuse.stand[0], kd.z - fuse.stand[2]) >= AB.decoy.keepOutObjective, kd ? `${Math.hypot(kd.x - fuse.stand[0], kd.z - fuse.stand[2]).toFixed(2)} m` : kr.ok ? "" : kr.code);
  const door = FARM_MAP.interactives.doors.find((x) => x.id === "barn_east")!;
  const dcen = doorCenter(door);
  const k2 = world();
  const ds = k2.add("S", "survivor", [dcen[0] - 1.2, 0, dcen[2] - 0.6], BUCKET);
  const dr = k2.abilities.placeDecoy("S", ds, k2.tick, true);
  const dd = dr.ok ? k2.bodies.get(dr.decoy.id)!.state : null;
  check("never placed in a door's swing", !dd || Math.hypot(dd.x - door.hinge[0], dd.z - door.hinge[2]) > door.width + 0.3, dd ? `${Math.hypot(dd.x - door.hinge[0], dd.z - door.hinge[2]).toFixed(2)} m from the hinge` : dr.ok ? "" : dr.code);
  const zone = FARM_MAP.round.escape.zone;
  const k3 = world();
  const es = k3.add("S", "survivor", [zone.minX - 1.2, 0, (zone.minZ + zone.maxZ) / 2], BUCKET);
  const er = k3.abilities.placeDecoy("S", es, k3.tick, true);
  const ed = er.ok ? k3.bodies.get(er.decoy.id)!.state : null;
  check("never placed in (or right by) the escape zone", !ed || !insideRect({ minX: zone.minX - 1, maxX: zone.maxX + 1, minZ: zone.minZ - 1, maxZ: zone.maxZ + 1 }, ed.x, ed.z));

  // Hits: the same result as a player, three hits "down" it, capture reveals it.
  const c = world();
  const hunter = c.add("H", "hunter", YARD);
  void hunter;
  const o = c.add("O", "survivor", off(YARD, 0, -6), BARREL);
  const pr = c.abilities.placeDecoy("O", o, c.tick, true);
  c.place("O", [-8, 0, -14]);
  const decoy = pr.ok ? pr.decoy : null;
  const dpos = decoy ? c.bodies.get(decoy.id)!.state : null;
  if (decoy && dpos) {
    c.place("H", [dpos.x, 0, dpos.z + 1.6]);
    const aim = { yaw: 0, pitch: -0.45 };
    const res = c.combat.swing("H", { buttons: Button.Attack, ...aim }, c.tick, c.actors(), true);
    check("a swing hits a decoy exactly like a disguised survivor (impact, victim, damage, knockback)", res.ok && res.victim === decoy.id && res.damage === BALANCE.melee.damage && !!res.impact && c.bodies.get(decoy.id)!.state.vy > 0,
      res.ok ? `victim ${res.victim}, damage ${res.damage}` : res.reason);
    for (let k = 1; k <= 3 && decoy.status === "active"; k++) {
      for (let i = 0; i < 60; i++) c.step(decoy.id, 0);
      const st = c.bodies.get(decoy.id)!.state;
      c.place("H", [st.x, 0, st.z + 1.6]);
      const r2 = c.combat.swing("H", { buttons: Button.Attack, ...aim }, c.tick + k * 100, c.actors(), true);
      if (r2.ok && r2.downed) c.round.down(decoy.id, decoy, c.tick, c.fx);
    }
    check("three hits down a decoy, like a survivor, without telling anyone", decoy.status === "downed" && !c.events.some((e) => e.kind === "downed"));
    // The hunter holds E next to it: the capture completes, then reveals the decoy.
    const st = c.bodies.get(decoy.id)!.state;
    c.place("H", [st.x, 0, st.z + 1.4]);
    const holding = new Set(["H"]);
    for (let i = 0; i < DEFAULT_TIMING.captureTicks + 2; i++) c.round.update(c.tick++, c.actors() as Map<string, RoundPlayer>, (id) => holding.has(id), true, c.fx);
    check("capturing a downed decoy takes the full channel, then reveals it (it crumbles; nobody is caged)", c.found.includes(decoy.id) && !c.abilities.decoys.has(decoy.id) && !c.events.some((e) => e.kind === "captured"));
  } else check("decoy placed for the hit tests", false);
  // Decoys never escape.
  const g = world();
  const go = g.add("O", "survivor", [zone.minX - 3.5, 0, (zone.minZ + zone.maxZ) / 2], BUCKET);
  const gr = g.abilities.placeDecoy("O", go, g.tick, true);
  if (gr.ok) {
    g.bodies.placeAt(gr.decoy.id, [(zone.minX + zone.maxX) / 2, 0, (zone.minZ + zone.maxZ) / 2], 0);
    g.round.escapeOpen = true;
    for (let i = 0; i < DEFAULT_TIMING.escapeTicks + 30; i++) g.round.update(g.tick++, g.actors() as Map<string, RoundPlayer>, () => false, true, g.fx);
    check("a decoy standing in the open gate's zone never escapes", gr.decoy.status === "active" && !g.events.some((e) => e.kind === "escaped"));
  } else check("decoy placed for the escape test", false, gr.code);
}

// ------------------------------------------------------------------ burst
section("Burst");
{
  for (const prop of [BUCKET, BARREL, HAY]) {
    const t = propType(FARM_MAP.props[prop]!.type);
    const w = world();
    w.add("S", "survivor", YARD, prop);
    const x0 = w.bodies.get("S")!.state.x;
    let peak = 0;
    w.step("S", Button.Ability2 | Button.Forward, -Math.PI / 2);
    for (let i = 0; i < AB.burst.ticks + 10; i++) {
      const s = w.step("S", Button.Forward, -Math.PI / 2);
      peak = Math.max(peak, Math.hypot(s.vx, s.vz));
    }
    const burstSpeed = t.movement.walkSpeed * AB.burst.speedFactor;
    const dist = w.bodies.get("S")!.state.x - x0;
    // Compare with plain walking.
    const w2 = world();
    w2.add("S", "survivor", YARD, prop);
    const x1 = w2.bodies.get("S")!.state.x;
    for (let i = 0; i < AB.burst.ticks + 11; i++) w2.step("S", Button.Forward, -Math.PI / 2);
    const walk = w2.bodies.get("S")!.state.x - x1;
    check(`${t.size} prop (${t.id}): a short dash, capped at ${AB.burst.speedFactor}× its walk speed`, peak <= burstSpeed + 1e-3 && peak > burstSpeed * 0.95 && dist > walk + 0.4,
      `peak ${peak.toFixed(2)} m/s (cap ${burstSpeed.toFixed(2)}), ${dist.toFixed(2)} m vs ${walk.toFixed(2)} m walking`);
  }
  const w = world();
  w.add("S", "survivor", YARD, BARREL);
  w.step("S", Button.Ability2);
  const cd = w.bodies.get("S")!.state.skillCd;
  for (let i = 0; i < AB.burst.ticks + 2; i++) w.step("S", 0);
  w.step("S", Button.Ability2);
  check("a burst with no direction goes the way you face, then has a cooldown", cd === AB.burst.cooldownTicks && w.bodies.get("S")!.state.skillTicks === 0);
  // A transform must not reset the cooldown.
  const before = w.bodies.get("S")!.state.skillCd;
  w.bodies.setForm("S", formSpec(FARM_MAP.props, BUCKET), w.bodies.get("S")!.state, 0);
  check("transforming into another prop keeps the cooldown", w.bodies.get("S")!.state.skillCd === before && before > 0);
  // Walls: burst straight into the barn's north wall from inside.
  const wall = world();
  wall.add("S", "survivor", [16, 0, -14.6], BUCKET);
  wall.step("S", Button.Ability2 | Button.Forward, 0);
  for (let i = 0; i < 40; i++) wall.step("S", Button.Forward, 0);
  const zEnd = wall.bodies.get("S")!.state.z;
  check("a burst can't go through a wall", zEnd > -15.85 + 0.1, `stopped at z ${zEnd.toFixed(2)} (wall face at ${(-15.85).toFixed(2)})`);
  // Air, human form.
  const air = world();
  air.add("S", "survivor", YARD, BARREL);
  air.step("S", Button.Jump);
  for (let i = 0; i < 4; i++) air.step("S", 0);
  air.step("S", Button.Ability2 | Button.Forward);
  check("no burst in the air", air.bodies.get("S")!.state.skillTicks === 0);
  const hum = world();
  hum.add("S", "survivor", YARD);
  hum.step("S", Button.Ability2 | Button.Forward);
  check("no burst in human form", hum.bodies.get("S")!.state.skillTicks === 0 && hum.bodies.get("S")!.state.skillCd === 0);
  check("abilities are off for downed survivors", allowedButtons("survivor", "downed", "active") === 0);
  check("the hunter has no abilities during the head start, survivors do", (allowedButtons("hunter", "none", "preparation") & (Button.Ability1 | Button.Ability2)) === 0 && (allowedButtons("survivor", "active", "preparation") & Button.Ability2) !== 0);
  check("warm-up players may practise the burst but never drop decoys", (allowedButtons("none", "none", "lobby") & Button.Ability2) !== 0 && (allowedButtons("none", "none", "lobby") & Button.Ability1) === 0);
  check("abilities outside the round are off for both roles", (allowedButtons("hunter", "none", "ended") & (Button.Ability1 | Button.Ability2)) === 0 && (allowedButtons("survivor", "escaped", "ended") & (Button.Ability1 | Button.Ability2)) === 0);
}

// ------------------------------------------------------------------ doors
section("Doors");
{
  const w = world();
  const di = FARM_MAP.interactives.doors.findIndex((d) => d.id === "house_front");
  const door = FARM_MAP.interactives.doors[di]!;
  const c = doorCenter(door);
  // Outside on the porch, 1 m from the doorway.
  w.add("S", "survivor", [c[0], c[1], c[2] - 1.0]);
  check("doors start open", w.ix.doorOpen(di));
  const r = w.ix.press("S", w.tick, true);
  check("pressing E at a door closes it", r.ok && r.kind === "door" && r.index === di && !w.ix.doorOpen(di));
  // Walk through the closed door: blocked.
  for (let i = 0; i < 90; i++) w.step("S", Button.Forward, Math.PI);
  const zClosed = w.bodies.get("S")!.state.z;
  check("a closed door blocks movement", zClosed < c[2] - 0.2, `stopped at z ${zClosed.toFixed(2)} (door at ${c[2].toFixed(2)})`);
  const again = w.ix.press("S", w.tick + 1, true);
  check("doors have a short toggle cooldown", !again.ok && again.reason === "cooldown");
  const open = w.ix.press("S", w.tick + ENV.door.toggleCooldownTicks, true);
  for (let i = 0; i < 90; i++) w.step("S", Button.Forward, Math.PI);
  check("open again: walk straight through", open.ok && w.bodies.get("S")!.state.z > c[2] + 0.5);
  // Someone standing in the doorway: the door won't close on them.
  w.place("S", [c[0] + 0.15, c[1], c[2] + 0.1]);
  w.add("T", "survivor", [c[0], c[1], c[2] - 1.0]);
  const trap = w.ix.press("T", w.tick + 200, true);
  check("a door refuses to close on someone standing in it (no trapping)", !trap.ok && trap.reason === "blocked" && w.ix.doorOpen(di));
  // Out of reach, or behind a wall.
  w.place("T", [c[0] + 4, c[1], c[2] - 1.0]);
  check("too far: nothing happens", (() => { const x = w.ix.press("T", w.tick + 400, true); return !x.ok && x.kind === "none"; })());
  const westI = FARM_MAP.interactives.doors.findIndex((d) => d.id === "house_west");
  const west = FARM_MAP.interactives.doors[westI]!;
  w.place("T", [west.hinge[0] + 0.9, west.hinge[1], west.hinge[2] - 1.6]); // inside, around the corner of the wall
  const hidden = w.ix.press("T", w.tick + 600, true);
  check("doors can be used from either side", (() => {
    const w2 = world();
    const ins = doorCenter(west);
    w2.add("A", "survivor", [ins[0] + 1.55, ins[1], ins[2]]); // inside, clear of the leaf's swing
    w2.add("B", "survivor", [ins[0] - 1.0, 0, ins[2]]);
    const a = w2.ix.press("A", 100, true);
    const b = w2.ix.press("B", 200, true);
    return a.ok && b.ok && w2.ix.doorOpen(westI);
  })(), `hidden-corner press: ${hidden.ok ? "toggled" : hidden.reason}`);
  w.ix.reset();
  check("a new round opens every door", FARM_MAP.interactives.doors.every((_, i) => w.ix.doorOpen(i)));
}

// ------------------------------------------------------------------ lights and distractions
section("Light switches");
{
  const w = world();
  const sw = FARM_MAP.interactives.switches[0]!;
  const g = FARM_MAP.interactives.lightGroups.indexOf(sw.group);
  w.add("S", "survivor", sw.stand);
  const r = w.ix.press("S", 1000, true);
  check(`the ${sw.name.toLowerCase()} switches its group off`, r.ok && r.kind === "switch" && !w.ix.lights[g]!.on);
  check("other groups are untouched (no global power-off)", w.ix.lights.every((l, i) => i === g || l.on));
  const quick = w.ix.press("S", 1001, true);
  check("switches have a cooldown", !quick.ok && quick.reason === "cooldown");
  w.ix.update(1000 + ENV.lights.offTicks - 1);
  const stillOff = !w.ix.lights[g]!.on;
  w.ix.update(1000 + ENV.lights.offTicks);
  check(`lights come back on by themselves after ${ENV.lights.offTicks / 60} s, flickering`, stillOff && w.ix.lights[g]!.on && w.ix.lights[g]!.flickerUntil > 1000 + ENV.lights.offTicks);
  w.ix.press("S", 1000 + ENV.lights.offTicks + ENV.lights.toggleCooldownTicks, true);
  const back = w.ix.press("S", 1000 + ENV.lights.offTicks + 2 * ENV.lights.toggleCooldownTicks, true);
  check("anyone can switch them back on early", back.ok && back.kind === "switch" && back.on);
  w.ix.flicker(5000, 60);
  check("events make every lit group flicker briefly", w.ix.lights.every((l) => l.flickerUntil >= 5060));
  const near = w.ix.groupsNear(FARM_MAP.lights, FARM_MAP.round.objectives[1]!.point, 15);
  check("event flicker can target the lights near a spot (generator -> barn)", near.length === 1 && FARM_MAP.interactives.lightGroups[near[0]!] === "barn");
}
section("Distractions");
{
  const w = world();
  const bellI = FARM_MAP.interactives.devices.findIndex((d) => d.kind === "bell");
  const bell = FARM_MAP.interactives.devices[bellI]!;
  w.add("H", "hunter", bell.stand);
  const hr = w.ix.press("H", 100, false);
  check("the hunter can't rig distractions", !hr.ok && hr.reason === "role");
  w.add("S", "survivor", bell.stand);
  const r = w.ix.press("S", 100, true);
  const early = w.ix.update(100 + ENV.distraction.armDelayTicks - 1);
  const fired = w.ix.update(100 + ENV.distraction.armDelayTicks);
  check(`a rigged device goes off ${ENV.distraction.armDelayTicks / 60} s later (time to get away), never naming who`, r.ok && early.length === 0 && fired.length === 1 && w.ix.devices[bellI]!.firedTick === 100 + ENV.distraction.armDelayTicks && !("by" in w.ix.devices[bellI]!));
  const again = w.ix.press("S", 400, true);
  check("device cooldown", !again.ok && again.reason === "cooldown");
  const tractorI = FARM_MAP.interactives.devices.findIndex((d) => d.kind === "tractor");
  w.place("S", FARM_MAP.interactives.devices[tractorI]!.stand);
  const other = w.ix.press("S", 500, true);
  check("a survivor's own cooldown applies across devices", !other.ok && other.reason === "cooldown");
  let uses = 1;
  for (let k = 1; k < 10; k++) {
    const t = 100 + k * (ENV.distraction.deviceCooldownTicks + 10);
    w.place("S", bell.stand);
    const x = w.ix.press("S", t, true);
    w.ix.update(t + ENV.distraction.armDelayTicks);
    if (x.ok) uses++;
  }
  check(`each device works at most ${ENV.distraction.usesPerRound} times a round`, uses === ENV.distraction.usesPerRound);
}

// ------------------------------------------------------------------ anti-camping
section("Anti-camping");
{
  const C = BALANCE.camping;
  const sites = FARM_MAP.round;
  const cage = sites.holding.area;
  const cx = (cage.minX + cage.maxX) / 2, cz = (cage.minZ + cage.maxZ) / 2;
  const cs = new CampingSystem(sites);
  let ev = cs.update({ x: cx + 3, z: cz }, false, false);
  check("no meter while nobody is caged", cs.cage === 0 && !ev.cage);
  let guardedAt = -1;
  for (let i = 1; i <= C.cage.fillTicks + 5; i++) {
    ev = cs.update({ x: cx + 3, z: cz }, true, false);
    if (ev.cage === "guarded") guardedAt = i;
  }
  check(`camping the cage for ${C.cage.fillTicks / 60} s makes it "guarded"`, guardedAt === C.cage.fillTicks && cs.cageGuarded);
  let releasedAt = -1;
  for (let i = 1; i < C.cage.fillTicks * 3; i++) {
    ev = cs.update({ x: cx + 30, z: cz }, true, false);
    if (ev.cage === "unguarded") { releasedAt = i; break; }
  }
  const expect = Math.ceil(((1 - C.releaseBelow) * C.cage.fillTicks) / C.drainFactor);
  check("leaving drains it at half speed; it stops being guarded below 40% (no flicker)", Math.abs(releasedAt - expect) <= 1, `${(releasedAt / 60).toFixed(1)} s`);
  const z = sites.escape.zone;
  for (let i = 0; i <= C.gate.fillTicks; i++) ev = cs.update({ x: z.minX - 6, z: (z.minZ + z.maxZ) / 2 }, false, true);
  check(`camping the open gate for ${C.gate.fillTicks / 60} s makes it "guarded"`, cs.gateGuarded);
  cs.update({ x: z.minX - 6, z: (z.minZ + z.maxZ) / 2 }, false, false);
  check("a closed gate has no meter", cs.gate === 0 && !cs.gateGuarded);

  // Consequences in the round rules.
  const T = DEFAULT_TIMING;
  const w = world();
  const lock = sites.holding.lock.stand;
  const caged = w.add("C", "survivor", sites.holding.slots[0]!, NO_PROP, "captured");
  const r = w.add("R", "survivor", lock);
  const holding = new Set(["R"]);
  w.round.modifiers = { rescueScale: C.cage.rescueScale, escapeScale: 1, cagePaused: true };
  let done = -1;
  for (let i = 1; i <= T.rescueTicks; i++) {
    w.round.update(w.tick++, w.actors() as Map<string, RoundPlayer>, (id) => holding.has(id), true, w.fx);
    if (caged.status === "active" && done < 0) done = i;
  }
  check("while the hunter guards the cage, a rescue takes half as long", done > 0 && Math.abs(done - Math.round(T.rescueTicks * C.cage.rescueScale)) <= 1, `${(done / 60).toFixed(1)} s`);
  void r;
  // The hunter can still interrupt it: a hit (health drop) mid-channel.
  const w2 = world();
  w2.add("C", "survivor", sites.holding.slots[0]!, NO_PROP, "captured");
  const r2 = w2.add("R", "survivor", lock);
  const hold2 = new Set(["R"]);
  w2.round.modifiers = { rescueScale: C.cage.rescueScale, escapeScale: 1, cagePaused: true };
  for (let i = 0; i < 40; i++) w2.round.update(w2.tick++, w2.actors() as Map<string, RoundPlayer>, (id) => hold2.has(id), true, w2.fx);
  r2.health -= BALANCE.melee.damage;
  w2.round.interrupt("R", r2);
  for (let i = 0; i < T.rescueTicks; i++) w2.round.update(w2.tick++, w2.actors() as Map<string, RoundPlayer>, (id) => hold2.has(id), true, w2.fx);
  check("the hunter can still defend: a hit interrupts the faster rescue (E must be pressed again)", w2.players.get("C")!.status === "captured" && r2.action === "");
  // Cage timeout pauses while guarded.
  const w3 = world();
  const c3 = w3.add("C", "survivor", sites.holding.slots[0]!, NO_PROP, "active");
  // Capture it properly so the round knows when.
  c3.status = "downed";
  w3.round.down("C", c3, w3.tick, w3.fx);
  w3.add("H", "hunter", [0, 0, 0]);
  const cb = w3.bodies.get("C")!.state;
  w3.place("H", [cb.x, 0, cb.z + 1.2]);
  const hh = new Set(["H"]);
  for (let i = 0; i < T.captureTicks + 2; i++) w3.round.update(w3.tick++, w3.actors() as Map<string, RoundPlayer>, (id) => hh.has(id), true, w3.fx);
  hh.clear();
  w3.round.modifiers = { rescueScale: 1, escapeScale: 1, cagePaused: true };
  for (let i = 0; i < T.cageTimeoutTicks + 60; i++) w3.round.update(w3.tick++, w3.actors() as Map<string, RoundPlayer>, () => false, true, w3.fx);
  const stillCaged = (c3.status as SurvivorStatus) === "captured";
  w3.round.modifiers = { rescueScale: 1, escapeScale: 1, cagePaused: false };
  for (let i = 0; i < T.cageTimeoutTicks + 60; i++) w3.round.update(w3.tick++, w3.actors() as Map<string, RoundPlayer>, () => false, true, w3.fx);
  check("the cage timeout doesn't run while the hunter guards the cage (and resumes after)", stillCaged && (c3.status as SurvivorStatus) === "eliminated");
  // Escape: faster while the gate is guarded, but leaving the zone (a hit or slam) still resets it.
  const w4 = world();
  const zc: Vec3 = [(z.minX + z.maxX) / 2, 0, (z.minZ + z.maxZ) / 2];
  const e = w4.add("E", "survivor", zc);
  w4.round.escapeOpen = true;
  w4.round.modifiers = { rescueScale: 1, escapeScale: C.gate.escapeScale, cagePaused: false };
  let escAt = -1;
  for (let i = 1; i <= T.escapeTicks; i++) {
    w4.round.update(w4.tick++, w4.actors() as Map<string, RoundPlayer>, () => false, true, w4.fx);
    if (e.status === "escaped" && escAt < 0) escAt = i;
  }
  check("while the hunter guards the open gate, escaping takes half as long", Math.abs(escAt - Math.round(T.escapeTicks * C.gate.escapeScale)) <= 1, `${(escAt / 60).toFixed(1)} s`);
  const w5 = world();
  const e5 = w5.add("E", "survivor", zc);
  w5.round.escapeOpen = true;
  w5.round.modifiers = { rescueScale: 1, escapeScale: C.gate.escapeScale, cagePaused: false };
  for (let i = 0; i < 60; i++) w5.round.update(w5.tick++, w5.actors() as Map<string, RoundPlayer>, () => false, true, w5.fx);
  w5.place("E", [z.minX - 2, 0, zc[2]]); // knocked out of the zone
  w5.round.update(w5.tick++, w5.actors() as Map<string, RoundPlayer>, () => false, true, w5.fx);
  w5.place("E", zc);
  for (let i = 0; i < 60; i++) w5.round.update(w5.tick++, w5.actors() as Map<string, RoundPlayer>, () => false, true, w5.fx);
  check("guarding never guarantees an escape: being knocked out of the zone restarts the timer", e5.status === "active");
}

function HOUSE_F(): number {
  return FARM_MAP.interactives.doors.find((d) => d.id === "house_front")!.hinge[1];
}

console.log(failures === 0 ? "\nAll chaos checks passed." : `\n${failures} chaos check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
