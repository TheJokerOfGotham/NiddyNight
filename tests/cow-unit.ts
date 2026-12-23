/**
 * The dairy barn's cows:
 *   npm run test:cow
 *
 * Where they stand (stalls, colliders, room for a milker), CowSystem (what it does, whom it warns
 * of, hay), and the milk's extra health in every kind of damage.
 */
import { BALANCE, COW, COWS, CowMode, FARM_MAP, HUMAN_FORM, PLAYER_SHAPE, cowInReach, cowStool, cowTrough, initPhysics } from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { CowSystem } from "../server/src/systems/CowSystem.js";
import { HealthRules, seenByHunter, takeDamage, type Hurtable, type HealthPlayer } from "../server/src/systems/HealthSystem.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const C = BALANCE.cow, M = BALANCE.milk;
let seed = 5;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const fresh = (i = 0) => { const c = new CowSystem(i, random); c.reset(0); return c; };

// --- The barn.
check("five cows, each with its own coat", COWS.length === 5 && new Set(COWS.map((c) => c.coat)).size === 5);
{
  const bodies = new PlayerBodies();
  let blocked = 0, off = 0, through = 0;
  COWS.forEach((c, i) => {
    const s = cowStool(c), id = `p${i}`;
    bodies.spawn(id, 0);
    // The stool has room for a person, and they stay where they are put.
    bodies.placeAt(id, [s.x, 0, s.z], s.yaw);
    for (let t = 0; t < 30; t++) bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, 1 / 60);
    const m = bodies.get(id)!.state;
    off = Math.max(off, Math.hypot(m.x - s.x, m.z - s.z), Math.abs(m.y + HUMAN_FORM.centerToBase));
    if (Math.abs(s.x - c.x) < COW.halfWidth + PLAYER_SHAPE.radius) blocked++;
    // Walking at the cow from the stool gets nobody through it.
    for (let t = 0; t < 90; t++) bodies.step(id, { buttons: 1, yaw: s.yaw, pitch: 0 }, 1 / 60);
    if (bodies.get(id)!.state.x < c.x + COW.halfWidth) through++;
  });
  check("every stool has room for a survivor, clear of the cow", blocked === 0 && off < 0.03, `${off.toFixed(3)} m moved`);
  check("a cow is solid", through === 0);
  bodies.dispose();
}
check("beside the udder E milks, at the head it feeds", COWS.every((c, i) => {
  const s = cowStool(c), t = cowTrough(c), a = cowInReach(s.x, s.z), b = cowInReach(c.x + 0.8, t.z + (c.heading === 0 ? 0.5 : -0.5));
  return a?.kind === "milk" && a.index === i && b?.kind === "feed" && b.index === i;
}));
check("nothing in reach from the aisle", cowInReach(66, -72) === null);
check("no prop's place is inside a cow", FARM_MAP.props.every((p) => p.pos[1] > 2 || COWS.every((c) => Math.abs(p.pos[0] - c.x) > 0.6 || Math.abs(p.pos[2] - c.z) > 1.3)));

// --- Half an hour with nobody about.
{
  const herd = COWS.map((_, i) => fresh(i)), modes = new Map<number, number>(), ticks = 60 * 60 * 30;
  for (let t = 1; t <= ticks; t++) for (const c of herd) { c.update(t, Infinity); modes.set(c.mode, (modes.get(c.mode) ?? 0) + 1); }
  const moos = herd.reduce((n, c) => n + c.moos, 0), each = (30 * 60 * 60 * herd.length) / ((C.mooMinTicks + C.mooMaxTicks) / 2);
  check("they stand, chew, eat and lie down", [CowMode.Stand, CowMode.Chew, CowMode.Eat, CowMode.Lie].every((m) => (modes.get(m) ?? 0) > ticks * 0.3) && !modes.has(CowMode.Restless));
  check("and moo now and then", moos > each * 0.7 && moos < each * 1.4, `${moos} in half an hour`);
}

// --- The hunter.
{
  const c = fresh();
  for (let t = 1; t <= 600; t++) c.update(t, C.warnRange + 1);
  const calm = c.mode !== CowMode.Restless, before = c.moos;
  c.update(601, C.warnRange - 1);
  check("the hunter close by: restless at once, with a moo", calm && c.mode === CowMode.Restless && c.moos === before + 1);
  for (let t = 602; t <= 601 + 30 * 60; t++) c.update(t, 3);
  check("and it goes on mooing every few seconds", c.moos - before >= 5 && c.moos - before <= 11, `${c.moos - before} in 30 s`);
  const left = 602 + 30 * 60;
  let settled = 0;
  for (let t = left; t < left + 600 && !settled; t++) { c.update(t, Infinity); if (c.mode !== CowMode.Restless) settled = t - left; }
  check("it settles after they leave", settled > C.settleTicks - 5 && settled < C.settleTicks + 5, `${settled} ticks`);
}

// --- Hay.
{
  const c = fresh();
  check("hay goes in, but not on top of hay", c.feed(100) && !c.feed(101) && c.mode === CowMode.Eat);
  const m = c.moos;
  let eating = true;
  for (let t = 101; t < 100 + C.fedTicks; t++) { c.update(t, 2); eating &&= c.mode === CowMode.Eat; }
  check("eating it, it doesn't warn of the hunter", eating && c.moos === m);
  c.update(100 + C.fedTicks, 2);
  check("when it is gone, it does", c.mode === CowMode.Restless && c.feed(101 + C.fedTicks));
}

// --- Being milked.
{
  const c = fresh();
  for (let t = 1; t < 60 * 120 && c.mode !== CowMode.Lie; t++) c.update(t, Infinity);
  c.milk("a", 10000);
  c.update(10001, Infinity);
  let still = true;
  for (let t = 10001; t < 10000 + M.milkTicks; t++) { c.update(t, Infinity); still &&= c.mode === CowMode.Stand || c.mode === CowMode.Chew; }
  check("it is on its feet and stands still for the milker", still);
  c.reset(0);
  check("a new round frees it", c.milker === null && !c.fed(1));
}

// --- Milk health.
const survivor = (health: number, milkHealth: number): HealthPlayer => ({ role: "survivor", alive: true, status: "active", sprinting: false, health, propHealth: 0, propMax: 0, propWear: 1, milkHealth, lastHurtTick: -1e9, regenCarry: 0, disguiseLockedUntil: 0, breakPending: false });
{
  const hits = (milk: number) => { const p = survivor(BALANCE.survivor.maxHealth, milk); let n = 0; while (p.health > 0) { takeDamage(p, BALANCE.melee.damage); n++; } return n; };
  check("with milk it takes the hunter a hit more", hits(M.health) === hits(0) + 1, `${hits(0)} -> ${hits(M.health)}`);
  const p = survivor(100, M.health);
  const d = takeDamage(p, M.health + 5);
  check("milk goes first, then health", d === M.health + 5 && p.milkHealth === 0 && p.health === 95);
  const q = survivor(10, 6), e = takeDamage(q, 15, 10);
  check("a blow that leaves some health still takes the milk", e === 6 && q.milkHealth === 0 && q.health === 10);
  const r = survivor(50, 3);
  for (let t = 1; t <= 60 * 60 * 2; t++) HealthRules.regen(r, t, true);
  check("health comes back by itself, milk doesn't", r.health === 100 && r.milkHealth === 3);
  const plain = { health: 100 };
  check("whoever has no milk is hurt as before", takeDamage(plain, 34) === 34 && plain.health === 66);
  const c = survivor(100, M.health);
  HealthRules.disguise(c, "small", 0);
  takeDamage(c, BALANCE.propHealth.small - 1);
  const kept = c.milkHealth === M.health && c.health === 100;
  takeDamage(c, BALANCE.melee.damage); HealthRules.hurt(c, 1);
  const P = BALANCE.propHealth.breakPenalty;
  check("a disguise spares the milk; the price of its break takes milk first", kept && c.milkHealth === Math.max(0, M.health - P) && c.health === 100 - Math.max(0, P - M.health), `${c.health} + ${c.milkHealth}`);
}

// --- What the hunter is told of someone in human form: nothing of the milk (copies and decoys: chaos-unit).
{
  const S = BALANCE.abilities.slam, swing = BALANCE.melee.damage;
  const told = (p: Hurtable, kind: string) => JSON.stringify(seenByHunter(p, kind === "slam" ? takeDamage(p, S.damage, S.minHealthLeft) : takeDamage(p, swing)));
  // Every order of swings and slams, for as long as the one without milk stands.
  let same = 0; const differ: string[] = [];
  for (let n = 0; n < 1 << 6; n++) for (const milk of [M.health, 7]) {
    const p = survivor(100, milk), d: Hurtable = { health: 100 };
    for (let k = 0; k < 6; k++) {
      const kind = (n >> k) & 1 ? "slam" : "swing", a = told(p, kind), b = told(d, kind);
      if (d.health <= 0) break;
      if (a === b) same++; else differ.push(`${n}/${k} ${a} ${b}`);
    }
  }
  check("hit for hit, the hunter is told the same of a milk drinker and of anyone else", differ.length === 0 && same > 100, differ[0] ?? `${same} hits`);
  const p = survivor(100, M.health);
  told(p, "swing"); told(p, "swing");
  const third = seenByHunter(p, takeDamage(p, swing));
  check("kept up by the milk alone, they show a last sliver", p.health > 0 && third.health === 1, `${p.health} health, shown ${third.health}`);
  const last = seenByHunter(p, takeDamage(p, swing));
  check("and nothing once they are down", p.health === 0 && last.health === 0 && last.damage > 0);
  // Healing: the same as someone hurt without milk, at every moment.
  const a = survivor(100, M.health), b = survivor(100, 0);
  takeDamage(a, swing); takeDamage(b, swing);
  let level = true;
  for (let t = 1; t <= 60 * 60; t++) {
    HealthRules.regen(a, t, true); HealthRules.regen(b, t, true);
    level &&= a.health - (a.milkSaved ?? 0) === b.health;
  }
  check("what the hunter would see heals like anyone's", level && b.health === 100 && a.health === 100 && a.milkSaved === 0);
}

console.log(failures === 0 ? "\nAll cow checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
