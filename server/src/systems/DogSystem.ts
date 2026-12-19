import { BALANCE, DOG, DogMode } from "@niddynight/shared";
import { GroundAnimal, type AnimalSpec, type GroundObstacle } from "./GroundAnimal.js";

const D = BALANCE.dog;
/** Its ground: the yard and a little past the leash. */
const REACH = D.leash + 2;
const SPEC: AnimalSpec = {
  area: { minX: DOG.yard.x - REACH, maxX: DOG.yard.x + REACH, minZ: DOG.yard.z - REACH, maxZ: DOG.yard.z + REACH },
  radius: DOG.radius, height: 1.2, accel: D.accel, turnRate: D.turnRate,
};
/** How often obstacles are refreshed (ticks). */
const OBSTACLES_EVERY = 6;
/** Feet this far above or below the ground are out of its reach. */
const REACH_UP = 0.9;

/** A survivor the dog could go for (the room leaves out the downed, caged, protected, driving or disconnected). */
export interface DogTarget {
  /** Feet position. */
  x: number;
  y: number;
  z: number;
  /** Horizontal radius and speed. */
  radius: number;
  speed: number;
  disguised: boolean;
  health: number;
}

export type DogEvent = { kind: "chase" | "lost" | "bite"; id: string };

/**
 * The farm dog. Calm, it wanders the yard and stops to sniff, pee, sit, lie down, stretch or
 * scratch. A survivor who comes close (disguised ones only if they move) is growled at, then
 * chased and bitten: one at a time, until they get away, hide as a prop and hold still, can't be
 * reached, or are down to BALANCE.dog.minHealth. Then it trots home and rests. The hunter is never
 * passed in as a target. The room applies the damage.
 */
export class DogSystem extends GroundAnimal {
  mode: DogMode = DogMode.Lie;
  barks = 0;
  bites = 0;
  /** Who it is after (server only: never synced). */
  target: string | null = null;

  private goal: { x: number; z: number; then: DogMode; heading?: number } | null = null;
  /** When the current pause, warning or wait ends. */
  private until = 0;
  private since = 0;
  private calmUntil = 0;
  private biteAt = 0;
  private barkAt = 0;
  private lastStill = 0;
  private lastReach = 0;

  constructor(private readonly random: () => number = Math.random) {
    super(SPEC);
    this.x = DOG.bed.x; this.z = DOG.bed.z; this.heading = DOG.bed.heading;
  }

  /** New round / back to the lobby: asleep in front of its kennel. */
  reset(tick: number): void {
    this.x = DOG.bed.x; this.z = DOG.bed.z; this.heading = DOG.bed.heading;
    this.target = null; this.goal = null; this.path = []; this.speed = 0; this.stuck = 0;
    this.calmUntil = this.biteAt = 0;
    this.rest(DogMode.Lie, tick, 5);
  }

  /**
   * One tick. `targets`: survivors it could go for (empty outside an active round); `people`: upright
   * characters it steps aside for; `obstacles` is only called when the dog refreshes its grid.
   */
  update(tick: number, targets: ReadonlyMap<string, DogTarget>, people: ReadonlyArray<{ x: number; z: number }>, obstacles: (except: string | null) => Iterable<GroundObstacle>): DogEvent | null {
    if (tick % OBSTACLES_EVERY === 0) this.mark(obstacles(this.target));
    let event: DogEvent | null = null;
    if (this.target !== null) event = this.hunt(tick, this.target, targets.get(this.target));
    else if ((event = this.notice(tick, targets))) { /* turned on someone */ }
    else this.idle(tick);
    this.stepAside(people);
    return event;
  }

  // ------------------------------------------------------------------ calm

  private idle(tick: number): void {
    const g = this.goal;
    if (!g) {
      this.speed = 0;
      if (tick >= this.until) this.wander(tick);
      return;
    }
    const arrived = this.travel(tick, g.x, g.z, this.mode === DogMode.Return ? D.returnSpeed : D.walkSpeed, 0.25);
    if (!arrived && this.stuck < 90) return;
    this.goal = null;
    if (!arrived) { this.rest(DogMode.Sniff, tick, 1.5); return; }
    if (g.heading !== undefined) this.heading = g.heading;
    const seconds = { [DogMode.Pee]: 3, [DogMode.Stretch]: 2.5, [DogMode.Scratch]: 3, [DogMode.Lie]: 9, [DogMode.Sit]: 6 } as Record<number, number>;
    this.rest(g.then, tick, seconds[g.then] ?? 3.5);
  }

  private rest(mode: DogMode, tick: number, seconds: number): void {
    this.mode = mode;
    this.speed = 0;
    this.until = tick + Math.round(seconds * 60 * (0.8 + 0.5 * this.random()));
  }

  /** Off to a random spot in the yard, and what it will do there. */
  private wander(tick: number): void {
    const r = this.random();
    const then = r < 0.42 ? DogMode.Sniff : r < 0.57 ? DogMode.Pee : r < 0.7 ? DogMode.Sit : r < 0.8 ? DogMode.Lie : r < 0.9 ? DogMode.Stretch : DogMode.Scratch;
    for (let k = 0; k < 30; k++) {
      const a = this.random() * Math.PI * 2, d = Math.sqrt(this.random()) * D.roamRadius;
      const { i, j, x, z } = this.cellAt(DOG.yard.x + Math.cos(a) * d, DOG.yard.z + Math.sin(a) * d);
      if (this.blocked(i, j)) continue;
      if (Math.hypot(x - this.x, z - this.z) < 3) continue;
      let heading: number | undefined;
      if (then === DogMode.Pee) {
        // Beside something that never moves, its left side to it. (Only the map: never a prop, which might be someone.)
        const wall = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).find(([di, dj]) => this.solid(i + di, j + dj));
        if (!wall) continue;
        heading = Math.atan2(wall[1], -wall[0]);
      }
      this.path = this.search(x, z);
      if (this.path.length === 0 || Math.hypot(this.path.at(-1)!.x - x, this.path.at(-1)!.z - z) > 0.1) continue;
      this.pathAt = tick;
      this.stuck = 0;
      this.goal = heading === undefined ? { x, z, then } : { x, z, then, heading };
      this.mode = DogMode.Walk;
      return;
    }
    this.rest(DogMode.Sit, tick, 2);
  }

  // ------------------------------------------------------------------ the chase

  private notice(tick: number, targets: ReadonlyMap<string, DogTarget>): DogEvent | null {
    if (tick < this.calmUntil) return null;
    let best: string | null = null, bestD: number = D.noticeRange;
    for (const [id, t] of targets) {
      const d = Math.hypot(t.x - this.x, t.z - this.z);
      if (d > bestD || t.health <= D.minHealth || (t.disguised && t.speed < D.noticePropSpeed)) continue;
      if (Math.abs(t.y) > 2 || this.tooFar(t) || !this.clear(t.x, t.z, false, 1)) continue;
      best = id;
      bestD = d;
    }
    if (best === null) return null;
    this.target = best;
    this.goal = null;
    this.path = [];
    this.pathAt = -Infinity;
    this.mode = DogMode.Alert;
    this.since = this.lastStill = this.lastReach = tick;
    this.until = tick + D.alertTicks;
    this.barkAt = tick + D.alertTicks;
    this.stuck = 0;
    return { kind: "chase", id: best };
  }

  private hunt(tick: number, id: string, t: DogTarget | undefined): DogEvent | null {
    const d = t ? Math.hypot(t.x - this.x, t.z - this.z) : Infinity;
    if (t && (!t.disguised || t.speed >= D.noticePropSpeed)) this.lastStill = tick;
    if (!t || t.health <= D.minHealth || d > D.loseRange || this.tooFar(t) || tick - this.lastStill >= D.loseStillTicks
      || tick - this.lastReach >= D.unreachableTicks || tick - this.since >= D.maxChaseTicks) {
      this.goHome(tick);
      return { kind: "lost", id };
    }
    if (tick >= this.barkAt) {
      this.barks = (this.barks + 1) & 0xff;
      this.barkAt = tick + 35 + Math.floor(this.random() * 45);
    }
    if (tick < this.until) { // growling, or just bit: the survivor's chance to run
      this.speed = 0;
      this.turn(t.x, t.z);
      return null;
    }
    const level = Math.abs(t.y) <= REACH_UP;
    const reach = t.radius + D.biteReach;
    if (level && d <= reach && this.clear(t.x, t.z, false, t.radius)) {
      this.lastReach = tick;
      this.mode = DogMode.Chase;
      this.speed = 0;
      this.turn(t.x, t.z);
      // Never someone holding still as a prop: to the dog that is furniture again.
      if (tick < this.biteAt || (t.disguised && t.speed < D.noticePropSpeed)) return null;
      this.biteAt = tick + D.biteEveryTicks;
      this.until = tick + D.biteRecoverTicks;
      this.bites = (this.bites + 1) & 0xff;
      return { kind: "bite", id };
    }
    const there = this.travel(tick, t.x, t.z, D.chaseSpeed, t.radius + DOG.radius);
    const end = this.path.at(-1);
    // As close as it can get, and that isn't close enough: stand and bark.
    const shut = there || !level || (!!end && Math.hypot(end.x - t.x, end.z - t.z) > reach + 0.5);
    if (!shut) this.lastReach = tick;
    const waiting = shut && (there || (!!end && Math.hypot(end.x - this.x, end.z - this.z) < 0.5) || this.stuck > 20);
    if (waiting) this.turn(t.x, t.z);
    this.mode = waiting ? DogMode.Alert : DogMode.Chase;
    return null;
  }

  private goHome(tick: number): void {
    this.target = null;
    this.calmUntil = tick + D.calmTicks;
    this.path = [];
    this.pathAt = -Infinity;
    this.stuck = 0;
    this.goal = { x: DOG.bed.x, z: DOG.bed.z, then: DogMode.Lie, heading: DOG.bed.heading };
    this.mode = DogMode.Return;
  }

  private tooFar(t: { x: number; z: number }): boolean {
    return Math.hypot(t.x - DOG.yard.x, t.z - DOG.yard.z) > D.leash;
  }

  /** It gives way to people instead of standing inside them. */
  private stepAside(people: ReadonlyArray<{ x: number; z: number }>): void {
    const keep = DOG.radius + 0.35;
    for (const p of people) {
      const dx = this.x - p.x, dz = this.z - p.z, d = Math.hypot(dx, dz);
      if (d >= keep || d < 1e-4) continue;
      const s = Math.min(0.1, keep - d) / d;
      this.move(dx * s, dz * s);
    }
  }
}
