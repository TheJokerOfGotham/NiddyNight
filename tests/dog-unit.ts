/**
 * The farm dog:
 *   npm run test:dog
 *
 * The server's DogSystem on the real farm, with stand-in survivors: what it notices, the chase and
 * its ends, the bites, getting round obstacles, and its idle life in the yard.
 */
import { BALANCE, DOG, DogMode, MOVEMENT, initPhysics } from "@niddynight/shared";
import { DogSystem, type DogEvent, type DogTarget } from "../server/src/systems/DogSystem.js";
import type { GroundObstacle } from "../server/src/systems/GroundAnimal.js";
import { cpuMs } from "./support/harness.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const D = BALANCE.dog;
let seed = 11;
const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

interface Walker extends DogTarget { vx: number; vz: number }
/** A dog in the open yard, its reset rest over, with whatever survivors and obstacles a test adds. */
function scene(dogAt: [number, number] = [0, 0]) {
  const dog = new DogSystem(random);
  dog.reset(0);
  dog.x = dogAt[0]; dog.z = dogAt[1];
  const targets = new Map<string, Walker>();
  const obstacles: GroundObstacle[] = [];
  const events: Array<DogEvent & { tick: number }> = [];
  let tick = 0;
  return {
    dog, targets, obstacles, events,
    get tick() { return tick; },
    add(id: string, x: number, z: number, over: Partial<Walker> = {}): Walker {
      const t: Walker = { x, y: 0, z, radius: 0.35, speed: 0, disguised: false, health: 100, vx: 0, vz: 0, ...over };
      targets.set(id, t);
      return t;
    },
    run(ticks: number, each?: () => void): void {
      for (let i = 0; i < ticks; i++) {
        tick++;
        each?.();
        for (const t of targets.values()) { t.x += t.vx / 60; t.z += t.vz / 60; t.speed = Math.hypot(t.vx, t.vz); }
        const e = dog.update(tick, targets, [...targets.values()].filter((t) => !t.disguised), () => obstacles);
        if (!e) continue;
        events.push({ ...e, tick });
        if (e.kind === "bite") { const t = targets.get(e.id)!; t.health -= Math.min(D.biteDamage, t.health - D.minHealth); }
      }
    },
    count: (kind: string, id?: string) => events.filter((e) => e.kind === kind && (!id || e.id === id)).length,
  };
}

check("it is slower than a sprint and faster than a walk", D.chaseSpeed > MOVEMENT.walkSpeed && D.chaseSpeed < MOVEMENT.sprintSpeed);

// --- Noticing.
{
  const s = scene();
  s.add("far", 0, -D.noticeRange - 1);
  s.run(60);
  check("a survivor out of range is left alone", s.events.length === 0);
  s.targets.get("far")!.z = -D.noticeRange + 1;
  s.run(5);
  check("one who comes close is picked", s.count("chase", "far") === 1 && s.dog.mode === DogMode.Alert);
  const at = s.dog.z;
  s.run(D.alertTicks - 10);
  check("it growls on the spot first", s.dog.z === at && s.dog.barks === 0);
  s.run(60);
  check("then it runs at them, barking", Math.abs(s.dog.z - at) > 2 && s.dog.barks > 0);
}
{
  const s = scene();
  const t = s.add("prop", 0, -4, { disguised: true });
  s.run(300);
  check("a disguised survivor holding still is never noticed", s.events.length === 0);
  t.vx = 1;
  s.run(5);
  check("a disguised survivor who moves is", s.count("chase", "prop") === 1);
}
{
  const s = scene([-5.5, 7.5]);
  s.add("indoors", -10, 7.5, { y: 0.5 });
  s.run(200);
  check("not through the farmhouse wall", s.events.length === 0);
}

// --- Bites.
{
  const s = scene();
  // Few enough bites above the floor that it gets there before the dog tires (maxChaseTicks).
  const t = s.add("idle", 0, -4, { health: D.minHealth + D.biteDamage * 3.5 });
  s.run(60 * 40);
  const bites = s.events.filter((e) => e.kind === "bite");
  check("it bites for a little health", bites.length > 1 && D.biteDamage < BALANCE.melee.damage / 3);
  check("bites are spaced out", bites.slice(1).every((b, i) => b.tick - bites[i]!.tick >= D.biteEveryTicks));
  check("nobody is bitten below the floor, and it loses interest there", t.health === D.minHealth && s.dog.target === null, `${t.health} health, ${bites.length} bites`);
  check("after that it lets them be", s.count("chase") === 1);
}

// --- One at a time.
{
  const s = scene();
  s.add("a", 0, -5);
  s.run(30);
  s.add("b", 1, 1);
  s.run(400);
  check("it stays on the one it picked, though another is nearer", s.count("chase") === 1 && s.count("bite", "a") > 0 && s.count("bite", "b") === 0);
}

// --- Getting away.
{
  const s = scene([-1, 4]);
  const t = s.add("runner", -1, 1);
  s.run(D.alertTicks);
  // A real sprint: 7.5 m/s until the stamina is gone, then walking.
  let sprint = BALANCE.survivor.stamina.refillTicks / 2;
  s.run(60 * 8, () => { t.vz = -(sprint-- > 0 ? MOVEMENT.sprintSpeed : MOVEMENT.walkSpeed); });
  check("a survivor who sprints gets away unbitten", s.count("bite") === 0 && s.count("lost", "runner") === 1);
  const d0 = Math.hypot(s.dog.x - DOG.bed.x, s.dog.z - DOG.bed.z);
  check("it turns back for home", s.dog.mode === DogMode.Return || d0 < 1, `${d0.toFixed(1)} m to go`);
  s.targets.clear();
  s.run(60 * 20);
  check("and walks all the way back to its kennel", s.events.length === 2 && Math.hypot(s.dog.x - DOG.bed.x, s.dog.z - DOG.bed.z) < 13 && s.dog.mode !== DogMode.Return);
}
{
  const s = scene();
  const t = s.add("walker", 0, -4);
  s.run(60 * 6, () => { t.vz = -MOVEMENT.walkSpeed * 0.8; });
  check("a survivor who only walks is caught", s.count("bite") > 0);
}
{
  const s = scene();
  const t = s.add("hider", 0, -6, { vx: 1 });
  s.run(D.alertTicks + 10);
  t.disguised = true; t.vx = 0; t.radius = 0.4;
  const before = s.count("bite");
  s.run(D.loseStillTicks + 5);
  check("hiding as a prop and holding still ends the chase, unbitten", s.count("lost") === 1 && s.count("bite") === before);
}
{
  const s = scene();
  s.add("climber", 2, -4, { y: 1.4 });
  s.run(D.unreachableTicks + 400);
  check("someone up out of reach is barked at, then left", s.count("bite") === 0 && s.count("lost") >= 1 && s.dog.barks > 2);
}
{
  const s = scene();
  s.add("gone", 0, -5);
  s.run(50);
  s.targets.delete("gone");
  s.run(1);
  check("someone downed, caged or disconnected is dropped at once", s.count("lost") === 1 && s.dog.target === null);
}

// --- Getting about.
{
  const s = scene([0, 2]);
  s.obstacles.push({ x: 0, z: 0, hx: 2.5, hz: 0.5 });
  s.add("behind", 0, -3);
  let inside = false;
  s.run(60 * 4, () => { if (Math.abs(s.dog.x) < 2.5 && Math.abs(s.dog.z) < 0.5) inside = true; });
  check("it runs round what stands in the way", s.count("bite") > 0 && !inside);
}
{
  // Ten minutes of a quiet yard, with things standing in it.
  const s = scene([DOG.bed.x, DOG.bed.z]);
  for (let i = 0; i < 12; i++) s.obstacles.push({ x: -6 + random() * 10, z: -10 + random() * 18, hx: 0.4, hz: 0.4 });
  const modes = new Map<number, number>();
  let far = 0, walked = 0, jump = 0, px = s.dog.x, pz = s.dog.z, still = 0, longest = 0;
  const t0 = cpuMs();
  s.run(60 * 600, () => {
    const d = Math.hypot(s.dog.x - px, s.dog.z - pz);
    walked += d; jump = Math.max(jump, d); px = s.dog.x; pz = s.dog.z;
    far = Math.max(far, Math.hypot(px - DOG.yard.x, pz - DOG.yard.z));
    still = d > 0 ? 0 : still + 1; longest = Math.max(longest, still);
    modes.set(s.dog.mode, (modes.get(s.dog.mode) ?? 0) + 1);
  });
  const us = ((cpuMs() - t0) * 1000) / (60 * 600);
  const idle = [DogMode.Walk, DogMode.Sniff, DogMode.Pee, DogMode.Sit, DogMode.Lie, DogMode.Stretch, DogMode.Scratch];
  check("left alone it does everything a dog does", idle.every((m) => (modes.get(m) ?? 0) > 60), [...modes].map(([m, n]) => `${m}:${Math.round(n / 60)}s`).join(" "));
  check("it wanders, and stays in its yard", walked > 150 && far < D.roamRadius + 6, `${walked.toFixed(0)} m walked, at most ${far.toFixed(1)} m out`);
  check("it never jumps or freezes", jump < 0.12 && longest < 60 * 16, `${(longest / 60).toFixed(0)} s at most in one place`);
  check("it costs the server next to nothing", us < 60, `${us.toFixed(1)} µs a tick`);
}

console.log(failures === 0 ? "\nAll dog checks passed." : `\n${failures} check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
