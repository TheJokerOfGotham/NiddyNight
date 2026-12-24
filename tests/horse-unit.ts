/**
 * The horses in the field:
 *   npm run test:horse
 *
 * The server's HorseSystem on the real farm: their life in the field, shying from runners, the rear
 * and the bolt; then the throw itself with the shared movement step and the body push.
 */
import { BALANCE, Button, FARM_MAP, FIXED_DT, HORSES, HUMAN_FORM, HorseMode, createMoveState, formSpec, horseBody, horsePoint, initPhysics } from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import type { GroundObstacle } from "../server/src/systems/GroundAnimal.js";
import { HorseSystem, type HorsePerson } from "../server/src/systems/HorseSystem.js";
import { cpuMs } from "./support/harness.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const B = BALANCE.horse, F = HORSES.field;
let seed = 5;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const none = () => [] as GroundObstacle[];
const fresh = (i = 0) => { const h = new HorseSystem(i, random); h.reset(0); return h; };

check("there are two, one brown and one white", HORSES.home.map((h) => h.coat).join() === "brown,white");

// --- Twenty quiet minutes, both in the field.
{
  const hs = [fresh(0), fresh(1)];
  for (const h of hs) h.herd = hs;
  const modes = new Map<number, number>();
  let inside = true, jump = 0, close = Infinity, walked = 0, poops = 0, longest = 0;
  const t0 = cpuMs();
  const ticks = 60 * 60 * 20;
  const last = hs.map((h) => ({ x: h.x, z: h.z, mode: h.mode as number, since: 0 }));
  for (let t = 1; t <= ticks; t++) hs.forEach((h, i) => {
    const o = hs[1 - i]!, l = last[i]!;
    h.update(t, [], () => [{ x: o.x, z: o.z, hx: 1, hz: 1 }]);
    const d = Math.hypot(h.x - l.x, h.z - l.z);
    walked += d; jump = Math.max(jump, d); l.x = h.x; l.z = h.z;
    if (h.mode !== l.mode) { if (h.mode === HorseMode.Poop) poops++; l.mode = h.mode; l.since = t; }
    longest = Math.max(longest, t - l.since);
    if (h.x < F.minX - 0.3 || h.x > F.maxX + 0.3 || h.z < F.minZ - 0.3 || h.z > F.maxZ + 0.3) inside = false;
    close = Math.min(close, Math.hypot(h.x - o.x, h.z - o.z));
    modes.set(h.mode, (modes.get(h.mode) ?? 0) + 1);
  });
  const us = ((cpuMs() - t0) * 1000) / ticks;
  const share = (m: number) => (modes.get(m) ?? 0) / (2 * ticks);
  check("they graze most, and also stand, walk and jog", share(HorseMode.Graze) > 0.3 && [HorseMode.Stand, HorseMode.Walk, HorseMode.Trot].every((m) => share(m) > 0.02), [...modes].map(([m, n]) => `${m}:${Math.round((100 * n) / (2 * ticks))}%`).join(" "));
  check("they stay in their field and apart from each other", inside && close > 2, `${walked.toFixed(0)} m walked, ${close.toFixed(1)} m at the closest`);
  check("they never jump or freeze", jump < B.boltSpeed / 60 + 0.01 && longest < 60 * 30, `${(longest / 60).toFixed(0)} s at most in one mood`);
  check("once in a while one poops", poops >= 12 && poops <= 42, `${poops} times in 20 minutes`);
  check("both cost the server next to nothing", us < 60, `${us.toFixed(1)} µs a tick`);
}

{
  // As in a new room's lobby: no round has reset it yet.
  const h = new HorseSystem(0, random);
  let first = 0;
  for (let t = 1; t < 60 * 60 * 5 && !first; t++) { h.update(t, [], none); if (h.mode === HorseMode.Poop) first = t; }
  check("not in the first minute of a new room either", first >= B.poopMinTicks, `${(first / 60).toFixed(0)} s`);
}

// --- People.
{
  const h = fresh(0);
  const p: HorsePerson = { x: h.x + 3, z: h.z, speed: 4.5 };
  let looked = false;
  for (let t = 1; t < 120; t++) { h.update(t, [p], none); if (h.mode === HorseMode.Look) looked = true; }
  check("it looks up at someone walking by, and stays", looked && Math.hypot(h.x - HORSES.home[0].x, h.z - HORSES.home[0].z) < 0.1);
  p.speed = 7.5;
  for (let t = 120; t < 420; t++) h.update(t, [p], none);
  check("it trots off from someone sprinting close by", Math.hypot(h.x - p.x, h.z - p.z) > B.shyRange);
}

// --- Trying to ride.
{
  const h = fresh(0);
  h.mount(1);
  check("it neighs and bucks, and nobody else can get on meanwhile", h.mode === HorseMode.Buck && h.neighs === 1 && !h.approachable);
  const from = { x: h.x, z: h.z };
  let turned = 0, last = h.heading, t = 2;
  for (; t < 600 && h.mode === HorseMode.Buck; t++) {
    h.update(t, [], none);
    turned += Math.abs(Math.atan2(Math.sin(h.heading - last), Math.cos(h.heading - last)));
    last = h.heading;
  }
  check("for 2 to 3 seconds it spins about under its rider", t - 1 === B.buckTicks + 1 && t / 60 > 2 && t / 60 < 3 && turned > 2 && Math.hypot(h.x - from.x, h.z - from.z) < 2, `${((t - 2) / 60).toFixed(1)} s, turned ${turned.toFixed(1)} rad`);
  const reared = t - 1;
  check("then it rears with another neigh", (h.mode as number) === HorseMode.Rear && h.neighs === 2 && !h.flings(reared));
  const rider = { x: h.x + Math.sin(h.heading) * 2.5, z: h.z + Math.cos(h.heading) * 2.5, speed: 0 };
  let flung = 0;
  for (; (h.mode as number) === HorseMode.Rear && t < 900; t++) { if (!flung && h.flings(t)) flung = t; h.update(t, [rider], none); }
  check("the rider flies off while it is up", flung - reared === B.throwAtTicks && t - 1 - reared === B.rearTicks, `${flung - reared} ticks into the rear`);
  from.x = h.x; from.z = h.z;
  let top = 0, px = h.x, pz = h.z;
  for (; t < 1500 && (h.mode as number) !== HorseMode.Look; t++) { h.update(t, [rider], none); top = Math.max(top, Math.hypot(h.x - px, h.z - pz) * 60); px = h.x; pz = h.z; }
  const ran = Math.hypot(h.x - from.x, h.z - from.z);
  check("then it bolts a short way off and calms down", ran > 5 && ran < B.boltDistance + 2 && top > 6 && h.approachable, `${ran.toFixed(1)} m, up to ${top.toFixed(1)} m/s`);
}
{
  // Exactly what NiddyRoom.holdRider does to throw the rider, on the real ground.
  const bodies = new PlayerBodies();
  const h = fresh(0);
  const s = bodies.spawn("rider", 0);
  const seat = horsePoint(h, HORSES.seat);
  bodies.placeAt("rider", [seat.x, HORSES.saddle + 0.3, seat.z], 0);
  s.vx = Math.sin(h.heading) * B.throwHorizontal; s.vz = Math.cos(h.heading) * B.throwHorizontal; s.vy = B.throwVertical; s.stun = B.throwStunTicks;
  let landed = 0;
  for (let t = 1; t <= B.throwStunTicks; t++) { bodies.step("rider", { buttons: Button.Forward, yaw: 0, pitch: 0 }, FIXED_DT); if (!landed && s.grounded) landed = t; }
  const d = Math.hypot(s.x - h.x, s.z - h.z);
  const behind = (s.x - h.x) * Math.sin(h.heading) + (s.z - h.z) * Math.cos(h.heading);
  check("the rider lands a couple of metres behind it, on the ground", s.grounded && behind > 1.4 && d < 4.5 && Math.abs(s.y + HUMAN_FORM.centerToBase) < 0.1, `${d.toFixed(1)} m, down after ${landed} ticks`);
  check("and can act again at once after landing", s.stun === 0 && B.throwStunTicks - landed < 30);

  // Solid to walk into.
  const solid = [horseBody(h, { x: 0, z: 0, bottom: 0, top: 0, radius: 0 })];
  const along = [HORSES.body.reach, 0, -HORSES.body.reach].map((f) => horsePoint(h, f));
  bodies.placeAt("rider", [h.x + 2.5, 0, h.z], 0);
  let nearest = Infinity;
  for (let t = 0; t < 240; t++) {
    bodies.step("rider", { buttons: Button.Forward, yaw: Math.PI / 2, pitch: 0 }, FIXED_DT);
    bodies.blockByAnimals(["rider"], solid);
    nearest = Math.min(nearest, ...along.map((f) => Math.hypot(s.x - f.x, s.z - f.z)));
  }
  check("people can't walk through a horse, or into it at all", nearest > HORSES.body.radius + HUMAN_FORM.shape.radius - 0.01, `${nearest.toFixed(2)} m from its middle line at the closest`);
  // A disguise: a drum standing where the horse walks, and the same drum on the move.
  const drum = formSpec(FARM_MAP.props, FARM_MAP.props.findIndex((p) => p.type === "drum"));
  bodies.setForm("rider", drum, createMoveState(h.x + 0.2, 0.1 - drum.centerToBase, h.z), 0);
  for (let t = 0; t < 20; t++) bodies.step("rider", { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
  const x = s.x, z = s.z;
  bodies.blockByAnimals(["rider"], solid);
  check("a copy holding still isn't shoved by one", s.x === x && s.z === z);
  for (let t = 0; t < 10; t++) { bodies.step("rider", { buttons: Button.Forward, yaw: 0, pitch: 0 }, FIXED_DT); bodies.blockByAnimals(["rider"], solid); }
  check("but a moving one is put outside it", Math.min(...along.map((f) => Math.hypot(s.x - f.x, s.z - f.z))) > HORSES.body.radius + 0.25);
}

console.log(failures === 0 ? "\nAll horse checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
