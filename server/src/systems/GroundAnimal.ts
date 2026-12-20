import RAPIER from "@dimforge/rapier3d-compat";
import { FARM_MAP, createPhysicsWorld } from "@niddynight/shared";

const DT = 1 / 60;
/** Ground grid cell (m). */
const CELL = 0.5;
/** A path may be searched again this often (ticks). */
const REPATH_EVERY = 20;
/** A search stops after this many cells and takes the nearest it found. */
const MAX_EXPANDED = 3500;

/** The patch of ground an animal lives on, and how it moves there. */
export interface AnimalSpec {
  area: { minX: number; maxX: number; minZ: number; maxZ: number };
  /** Body radius on the ground and the height it needs (m). */
  radius: number;
  height: number;
  /** m/s², rad/s. */
  accel: number;
  turnRate: number;
}

/** Something standing on the ground: an original prop, a copy or a decoy (animals can't tell), a door leaf, a vehicle, another animal. */
export interface GroundObstacle {
  x: number;
  z: number;
  hx: number;
  hz: number;
}

/**
 * Which cells of its ground an animal can stand in, from the static map alone: nothing solid at
 * its height and ground level under it, so raised floors are out of bounds. Built once per
 * process for each spec, on first use.
 */
const grounds = new Map<AnimalSpec, Uint8Array>();
function groundCells(spec: AnimalSpec, nx: number, nz: number): Uint8Array {
  const known = grounds.get(spec);
  if (known) return known;
  const phys = createPhysicsWorld(FARM_MAP);
  phys.world.step();
  // From just off the ground up to its height.
  const half = Math.max(0.05, (spec.height - 0.1) / 2 - spec.radius), mid = (spec.height + 0.1) / 2;
  const body = new RAPIER.Cylinder(half + spec.radius, spec.radius);
  const free = new Uint8Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) {
    const x = spec.area.minX + i * CELL, z = spec.area.minZ + j * CELL;
    if (phys.world.intersectionWithShape({ x, y: mid, z }, { x: 0, y: 0, z: 0, w: 1 }, body)) continue;
    const hit = phys.world.castRay(new RAPIER.Ray({ x, y: 0.65, z }, { x: 0, y: -1, z: 0 }), 0.8, true);
    if (hit) free[j * nx + i] = 1;
  }
  phys.dispose();
  grounds.set(spec, free);
  return free;
}

/** A step to (x, z) brings the animal within `keep` of someone and closer to them than it is. */
export function nearsAnyone(from: { x: number; z: number }, x: number, z: number, people: ReadonlyArray<{ x: number; z: number }>, keep: number): boolean {
  return people.some((p) => {
    const d = Math.hypot(x - p.x, z - p.z);
    return d < keep && d < Math.hypot(from.x - p.x, from.z - p.z);
  });
}

/**
 * An animal walking the farm's ground (the dog, the horses): a position and heading moved over a
 * grid, with a path round whatever is in the way. Movable things are stamped onto the grid by
 * `mark()`; originals, copies and decoys alike, so an animal's path never gives a disguise away.
 */
export class GroundAnimal {
  x = 0;
  readonly y = 0;
  z = 0;
  /** 0 faces -z, as for the vehicles. */
  heading = 0;
  protected speed = 0;
  protected path: Array<{ x: number; z: number }> = [];
  protected pathAt = -Infinity;
  /** Ticks in a row it has hardly moved though it wanted to. */
  protected stuck = 0;

  private readonly nx: number;
  private readonly nz: number;
  private readonly free: Uint8Array;
  /** Cells blocked by movable things: stamped with the current generation. */
  private readonly stamp: Uint32Array;
  private gen = 1;

  constructor(private readonly spec: AnimalSpec) {
    this.nx = Math.round((spec.area.maxX - spec.area.minX) / CELL) + 1;
    this.nz = Math.round((spec.area.maxZ - spec.area.minZ) / CELL) + 1;
    this.free = groundCells(spec, this.nx, this.nz);
    const n = this.nx * this.nz;
    this.stamp = new Uint32Array(n);
    this.cost = new Float32Array(n);
    this.from = new Int32Array(n);
    this.seen = new Uint32Array(n);
  }

  // ------------------------------------------------------------------ getting about

  /** Runs toward a point, round whatever is in the way. True once within `stop` of it. */
  protected travel(tick: number, x: number, z: number, speed: number, stop: number): boolean {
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
    this.speed += Math.max(-this.spec.accel * 2 * DT, Math.min(this.spec.accel * DT, want - this.speed));
    const step = Math.min(near, this.speed * DT);
    const moved = this.move(-Math.sin(this.heading) * step, -Math.cos(this.heading) * step);
    if (moved < speed * DT * 0.2) this.stuck++;
    else this.stuck = 0;
    if (moved < step * 0.5) this.speed *= 0.8;
    return false;
  }

  /** Turns toward a point; returns how far off it still is (rad). */
  protected turn(x: number, z: number): number {
    const want = Math.atan2(-(x - this.x), -(z - this.z));
    const d = Math.atan2(Math.sin(want - this.heading), Math.cos(want - this.heading));
    const step = Math.max(-this.spec.turnRate * DT, Math.min(this.spec.turnRate * DT, d));
    this.heading = Math.atan2(Math.sin(this.heading + step), Math.cos(this.heading + step));
    return d - step;
  }

  /** Moves if the ground there is free, else slides along one axis. Returns the distance covered. */
  protected move(dx: number, dz: number): number {
    const inside = this.blockedAt(this.x, this.z);
    for (const [mx, mz] of [[dx, dz], [dx, 0], [0, dz]] as const) {
      if (mx === 0 && mz === 0) continue;
      const x = this.x + mx, z = this.z + mz;
      if (this.refuses(x, z)) continue;
      // Something was put down on top of it: it may walk out, but never into the map.
      if (inside ? !this.freeAt(x, z) && this.freeAt(this.x, this.z) : this.blockedAt(x, z)) continue;
      this.x = x;
      this.z = z;
      return Math.hypot(mx, mz);
    }
    return 0;
  }

  /** A step the animal itself won't take, whatever the grid says. */
  protected refuses(_x: number, _z: number): boolean {
    return false;
  }

  // ------------------------------------------------------------------ the grid

  protected mark(list: Iterable<GroundObstacle>): void {
    this.gen++;
    const pad = this.spec.radius * 0.8;
    for (const o of list) {
      const i0 = Math.max(0, Math.ceil((o.x - o.hx - pad - this.spec.area.minX) / CELL)), i1 = Math.min(this.nx - 1, Math.floor((o.x + o.hx + pad - this.spec.area.minX) / CELL));
      const j0 = Math.max(0, Math.ceil((o.z - o.hz - pad - this.spec.area.minZ) / CELL)), j1 = Math.min(this.nz - 1, Math.floor((o.z + o.hz + pad - this.spec.area.minZ) / CELL));
      for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) this.stamp[j * this.nx + i] = this.gen;
    }
  }

  /** A cell's centre, and the cell of a point. */
  protected cellAt(x: number, z: number): { i: number; j: number; x: number; z: number } {
    const i = Math.round((x - this.spec.area.minX) / CELL), j = Math.round((z - this.spec.area.minZ) / CELL);
    return { i, j, x: this.spec.area.minX + i * CELL, z: this.spec.area.minZ + j * CELL };
  }

  /** Part of the map (never a prop) stands in this cell, or it is off its ground. */
  protected solid(i: number, j: number): boolean {
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz || !this.free[j * this.nx + i];
  }

  protected blocked(i: number, j: number): boolean {
    return i < 0 || j < 0 || i >= this.nx || j >= this.nz || !this.free[j * this.nx + i] || this.stamp[j * this.nx + i] === this.gen;
  }

  protected blockedAt(x: number, z: number): boolean {
    return this.blocked(Math.round((x - this.spec.area.minX) / CELL), Math.round((z - this.spec.area.minZ) / CELL));
  }

  protected freeAt(x: number, z: number): boolean {
    const i = Math.round((x - this.spec.area.minX) / CELL), j = Math.round((z - this.spec.area.minZ) / CELL);
    return i >= 0 && j >= 0 && i < this.nx && j < this.nz && this.free[j * this.nx + i] === 1;
  }

  /** Nothing between here and a point, up to `short` metres before it (`movable`: props and doors count too). */
  protected clear(x: number, z: number, movable: boolean, short: number): boolean {
    const dx = x - this.x, dz = z - this.z, d = Math.hypot(dx, dz);
    for (let s = CELL / 2; s < d - short; s += CELL / 2) {
      const px = this.x + (dx * s) / d, pz = this.z + (dz * s) / d;
      if (movable ? this.blockedAt(px, pz) : !this.freeAt(px, pz)) return false;
    }
    return true;
  }

  // A* scratch, reused between searches.
  private readonly cost: Float32Array;
  private readonly from: Int32Array;
  private readonly seen: Uint32Array;
  private searchId = 0;

  /** Way to a point, or to the nearest place to it it can get to. */
  protected search(x: number, z: number): Array<{ x: number; z: number }> {
    const N = this.nx;
    const clampCell = (v: number, n: number) => Math.max(0, Math.min(n - 1, Math.round(v / CELL)));
    const start = clampCell(this.z - this.spec.area.minZ, this.nz) * N + clampCell(this.x - this.spec.area.minX, N);
    const gi = clampCell(x - this.spec.area.minX, N), gj = clampCell(z - this.spec.area.minZ, this.nz);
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
        const m = (j + dj) * this.nx + i + di, cost = g + (di !== 0 && dj !== 0 ? Math.SQRT2 : 1);
        if (this.seen[m] === id && cost >= this.cost[m]! - 1e-4) continue;
        this.seen[m] = id; this.cost[m] = cost; this.from[m] = c;
        push(heap, [cost + left(m), m]);
      }
    }
    const out: Array<{ x: number; z: number }> = [];
    for (let c = best; c !== -1; c = this.from[c]!) out.push({ x: this.spec.area.minX + (c % N) * CELL, z: this.spec.area.minZ + Math.floor(c / N) * CELL });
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
