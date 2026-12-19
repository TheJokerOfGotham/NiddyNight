import RAPIER from "@dimforge/rapier3d-compat";
import { BALANCE, DOG, DogMode, FARM_MAP, createPhysicsWorld } from "@niddynight/shared";

const D = BALANCE.dog;
const DT = 1 / 60;
/** Ground grid: cell size and how far it reaches from the yard's middle (a little past the leash). */
const CELL = 0.5;
const N = 2 * Math.ceil((D.leash + 2) / CELL) + 1;
const X0 = DOG.yard.x - ((N - 1) / 2) * CELL;
const Z0 = DOG.yard.z - ((N - 1) / 2) * CELL;
/** How often obstacles are refreshed and a path may be searched again (ticks). */
const OBSTACLES_EVERY = 6;
const REPATH_EVERY = 20;
/** A search stops after this many cells and takes the nearest it found. */
const MAX_EXPANDED = 3500;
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

/** Something standing on the ground: an original prop, a copy or a decoy (the dog can't tell), a door leaf, a vehicle. */
export interface DogObstacle {
  x: number;
  z: number;
  hx: number;
  hz: number;
}

export type DogEvent = { kind: "chase" | "lost" | "bite"; id: string };

/**
 * Which ground cells of the yard a dog can stand in, from the static map alone: nothing solid at
 * its height and ground level under it, so raised floors (the farmhouse) are out of bounds.
 * Built once per process, on first use.
 */
let ground: Uint8Array | null = null;
function groundCells(): Uint8Array {
  if (ground) return ground;
  const phys = createPhysicsWorld(FARM_MAP);
  phys.world.step();
  const body = new RAPIER.Capsule(0.2, DOG.radius);
  const free = new Uint8Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
    const x = X0 + i * CELL, z = Z0 + j * CELL;
    if (phys.world.intersectionWithShape({ x, y: 0.65, z }, { x: 0, y: 0, z: 0, w: 1 }, body)) continue;
    const hit = phys.world.castRay(new RAPIER.Ray({ x, y: 0.65, z }, { x: 0, y: -1, z: 0 }), 0.8, true);
    if (hit) free[j * N + i] = 1;
  }
  phys.dispose();
  return (ground = free);
}

/**
 * The farm dog. Calm, it wanders the yard and stops to sniff, pee, sit, lie down, stretch or
 * scratch. A survivor who comes close (disguised ones only if they move) is growled at, then
 * chased and bitten: one at a time, until they get away, hide as a prop and hold still, can't be
 * reached, or are down to BALANCE.dog.minHealth. Then it trots home and rests. The hunter is never
 * passed in as a target. The room applies the damage.
 */
export class DogSystem {
  x: number = DOG.bed.x;
  readonly y = 0;
  z: number = DOG.bed.z;
  heading: number = DOG.bed.heading;
  mode: DogMode = DogMode.Lie;
  barks = 0;
  bites = 0;
  /** Who it is after (server only: never synced). */
  target: string | null = null;

  private readonly free = groundCells();
  /** Cells blocked by movable things: stamped with the current generation. */
  private readonly stamp = new Uint32Array(N * N);
  private gen = 1;
  private speed = 0;
  private path: Array<{ x: number; z: number }> = [];
  private pathAt = -Infinity;
  private goal: { x: number; z: number; then: DogMode; heading?: number } | null = null;
  /** When the current pause, warning or wait ends. */
  private until = 0;
  private since = 0;
  private calmUntil = 0;
  private biteAt = 0;
  private barkAt = 0;
  private lastStill = 0;
  private lastReach = 0;
  private stuck = 0;

  constructor(private readonly random: () => number = Math.random) {}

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
  update(tick: number, targets: ReadonlyMap<string, DogTarget>, people: ReadonlyArray<{ x: number; z: number }>, obstacles: (except: string | null) => Iterable<DogObstacle>): DogEvent | null {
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
      const i = Math.round((DOG.yard.x + Math.cos(a) * d - X0) / CELL), j = Math.round((DOG.yard.z + Math.sin(a) * d - Z0) / CELL);
      if (this.blocked(i, j)) continue;
      const x = X0 + i * CELL, z = Z0 + j * CELL;
      if (Math.hypot(x - this.x, z - this.z) < 3) continue;
      let heading: number | undefined;
      if (then === DogMode.Pee) {
        // Beside something that never moves, its left side to it. (Only the map: never a prop, which might be someone.)
        const wall = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as const).find(([di, dj]) => !this.free[(j + dj) * N + i + di]);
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
    const shut = there || !level || (!!end && Math.hypot(end.x - t.x, end.z - t.z) > reach + CELL);
    if (!shut) this.lastReach = tick;
    const waiting = shut && (there || (!!end && Math.hypot(end.x - this.x, end.z - this.z) < CELL) || this.stuck > 20);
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

  // ------------------------------------------------------------------ getting about

  /** Runs toward a point, round whatever is in the way. True once within `stop` of it. */
  private travel(tick: number, x: number, z: number, speed: number, stop: number): boolean {
    if (Math.hypot(x - this.x, z - this.z) <= stop) return true;
    let to = { x, z };
    if (this.clear(x, z, true, stop)) this.path = [];
    else {
      if (tick - this.pathAt >= REPATH_EVERY) {
        this.pathAt = tick;
        this.path = this.search(x, z);
      }
      // Cut corners: head for the furthest of the next few points it can run straight to.
      while (this.path.length > 1 && Math.hypot(this.path[0]!.x - this.x, this.path[0]!.z - this.z) < 0.35) this.path.shift();
      let k = Math.min(6, this.path.length - 1);
      while (k > 0 && !this.clear(this.path[k]!.x, this.path[k]!.z, true, 0)) k--;
      if (k > 0) this.path.splice(0, k);
      if (this.path.length > 0) to = this.path[0]!;
    }
    const off = this.turn(to.x, to.z);
    const near = Math.hypot(to.x - this.x, to.z - this.z);
    const want = near < 0.06 ? 0 : speed * Math.max(0.1, Math.cos(off));
    this.speed += Math.max(-D.accel * 2 * DT, Math.min(D.accel * DT, want - this.speed));
    const step = Math.min(near, this.speed * DT);
    const moved = this.move(-Math.sin(this.heading) * step, -Math.cos(this.heading) * step);
    if (moved < speed * DT * 0.2) this.stuck++;
    else this.stuck = 0;
    if (moved < step * 0.5) this.speed *= 0.8;
    return false;
  }

  /** Turns toward a point; returns how far off it still is (rad). */
  private turn(x: number, z: number): number {
    const want = Math.atan2(-(x - this.x), -(z - this.z));
    const d = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
    const step = Math.max(-D.turnRate * DT, Math.min(D.turnRate * DT, d));
    this.heading = Math.atan2(Math.sin(this.heading + step), Math.cos(this.heading + step));
    return d - step;
  }

  /** Moves if the ground there is free, else slides along one axis. Returns the distance covered. */
  private move(dx: number, dz: number): number {
    const inside = this.blockedAt(this.x, this.z);
    for (const [mx, mz] of [[dx, dz], [dx, 0], [0, dz]] as const) {
      if (mx === 0 && mz === 0) continue;
      const x = this.x + mx, z = this.z + mz;
      // Something was put down on top of it: it may walk out, but never into the map.
      if (inside ? !this.freeAt(x, z) && this.freeAt(this.x, this.z) : this.blockedAt(x, z)) continue;
      this.x = x;
      this.z = z;
      return Math.hypot(mx, mz);
    }
    return 0;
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

  // ------------------------------------------------------------------ the grid

  private mark(list: Iterable<DogObstacle>): void {
    this.gen++;
    const pad = DOG.radius * 0.8;
    for (const o of list) {
      const i0 = Math.max(0, Math.ceil((o.x - o.hx - pad - X0) / CELL)), i1 = Math.min(N - 1, Math.floor((o.x + o.hx + pad - X0) / CELL));
      const j0 = Math.max(0, Math.ceil((o.z - o.hz - pad - Z0) / CELL)), j1 = Math.min(N - 1, Math.floor((o.z + o.hz + pad - Z0) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.stamp[j * N + i] = this.gen;
    }
  }

  private blocked(i: number, j: number): boolean {
    return i < 0 || j < 0 || i >= N || j >= N || !this.free[j * N + i] || this.stamp[j * N + i] === this.gen;
  }

  private blockedAt(x: number, z: number): boolean {
    return this.blocked(Math.round((x - X0) / CELL), Math.round((z - Z0) / CELL));
  }

  private freeAt(x: number, z: number): boolean {
    const i = Math.round((x - X0) / CELL), j = Math.round((z - Z0) / CELL);
    return i >= 0 && j >= 0 && i < N && j < N && this.free[j * N + i] === 1;
  }

  /** Nothing between here and a point, up to `short` metres before it (`movable`: props and doors count too). */
  private clear(x: number, z: number, movable: boolean, short: number): boolean {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz);
    for (let s = CELL / 2; s < d - short; s += CELL / 2) {
      const px = this.x + (dx * s) / d, pz = this.z + (dz * s) / d;
      if (movable ? this.blockedAt(px, pz) : !this.freeAt(px, pz)) return false;
    }
    return true;
  }

  // A* scratch, reused between searches.
  private readonly cost = new Float32Array(N * N);
  private readonly from = new Int32Array(N * N);
  private readonly seen = new Uint32Array(N * N);
  private searchId = 0;

  /** Way to a point, or to the nearest place to it the dog can get to. */
  private search(x: number, z: number): Array<{ x: number; z: number }> {
    const clampCell = (v: number) => Math.max(0, Math.min(N - 1, Math.round(v / CELL)));
    const start = clampCell(this.z - Z0) * N + clampCell(this.x - X0);
    const gi = clampCell(x - X0), gj = clampCell(z - Z0);
    const left = (c: number) => Math.hypot((c % N) - gi, Math.floor(c / N) - gj);
    const id = ++this.searchId;
    const heap: Array<[number, number]> = [[left(start), start]];
    this.cost[start] = 0; this.from[start] = -1; this.seen[start] = id;
    let best = start, bestLeft = left(start);
    for (let n = 0; heap.length > 0 && n < MAX_EXPANDED; n++) {
      const [f, c] = pop(heap);
      const h = left(c), g = this.cost[c]!;
      if (f > g + h + 1e-3) continue; // an older, longer way to this cell
      if (h < bestLeft) { best = c; bestLeft = h; }
      if (h === 0) break;
      const i = c % N, j = Math.floor(c / N);
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if ((di === 0 && dj === 0) || this.blocked(i + di, j + dj)) continue;
        if (di !== 0 && dj !== 0 && (this.blocked(i + di, j) || this.blocked(i, j + dj))) continue;
        const m = (j + dj) * N + i + di, cost = g + (di !== 0 && dj !== 0 ? Math.SQRT2 : 1);
        if (this.seen[m] === id && cost >= this.cost[m]! - 1e-4) continue;
        this.seen[m] = id; this.cost[m] = cost; this.from[m] = c;
        push(heap, [cost + left(m), m]);
      }
    }
    const out: Array<{ x: number; z: number }> = [];
    for (let c = best; c !== -1; c = this.from[c]!) out.push({ x: X0 + (c % N) * CELL, z: Z0 + Math.floor(c / N) * CELL });
    return out.reverse();
  }
}

/** A binary min-heap on the first number. */
function push(h: Array<[number, number]>, v: [number, number]): void {
  let i = h.push(v) - 1;
  while (i > 0) {
    const p = (i - 1) >> 1;
    if (h[p]![0] <= v[0]) break;
    h[i] = h[p]!;
    i = p;
  }
  h[i] = v;
}

function pop(h: Array<[number, number]>): [number, number] {
  const top = h[0]!, v = h.pop()!;
  if (h.length === 0) return top;
  let i = 0;
  for (;;) {
    let c = 2 * i + 1;
    if (c >= h.length) break;
    if (c + 1 < h.length && h[c + 1]![0] < h[c]![0]) c++;
    if (h[c]![0] >= v[0]) break;
    h[i] = h[c]!;
    i = c;
  }
  h[i] = v;
  return top;
}
