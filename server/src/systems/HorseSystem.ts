import { BALANCE, HORSES, HorseMode, PLAYER_SHAPE } from "@niddynight/shared";
import { GroundAnimal, nearsAnyone, type AnimalSpec, type GroundObstacle } from "./GroundAnimal.js";

const H = BALANCE.horse;
const SPEC: AnimalSpec = { area: HORSES.field, radius: HORSES.radius, height: 2.2, accel: H.accel, turnRate: H.turnRate };
const OBSTACLES_EVERY = 6;
/** Two horses never step closer to each other than this (m, middle to middle). */
const APART = 2.1;

/** Someone in human form near the field. Disguised players are never passed in: a horse must not give them away. */
export interface HorsePerson {
  x: number;
  z: number;
  speed: number;
}

/**
 * One horse. Left alone it grazes, stands, walks and now and then jogs about its field. It looks up
 * at people who come near and trots off from anyone running close by. Nobody rides it for long:
 * whoever gets on (`mount`) makes it buck and spin, then rear, and then it bolts a little way.
 * The room holds the rider on its back and throws them when `flings` says so.
 */
export class HorseSystem extends GroundAnimal {
  mode: HorseMode = HorseMode.Graze;
  neighs = 0;
  /** All the horses in the field, this one too. */
  herd: readonly HorseSystem[] = [];
  private goal: { x: number; z: number; speed: number } | null = null;
  private until = 0;
  private lookAgainAt = 0;
  private spin = 1;
  private poopAt = 0;
  private people: readonly HorsePerson[] = [];

  constructor(private readonly index: number, private readonly random: () => number = Math.random) {
    super(SPEC);
    this.reset(0); // the lobby has no match start to do it
  }

  reset(tick: number): void {
    this.place();
    this.goal = null;
    this.path = [];
    this.speed = this.stuck = this.lookAgainAt = 0;
    this.rest(HorseMode.Graze, tick, 4);
    this.schedulePoop(tick);
  }

  private schedulePoop(tick: number): void {
    this.poopAt = tick + H.poopMinTicks + Math.floor(this.random() * (H.poopMaxTicks - H.poopMinTicks));
  }

  private place(): void {
    const home = HORSES.home[this.index]!;
    this.x = home.x; this.z = home.z; this.heading = home.heading;
  }

  /** Whether someone could try to get on now. */
  get approachable(): boolean {
    return this.mode !== HorseMode.Buck && this.mode !== HorseMode.Rear && this.mode !== HorseMode.Bolt;
  }

  /** Someone climbed on: it neighs and starts to buck. */
  mount(tick: number): void {
    this.mode = HorseMode.Buck;
    this.goal = null;
    this.speed = 0;
    this.spin = this.random() < 0.5 ? -1 : 1;
    this.until = tick + H.buckTicks;
    this.neighs = (this.neighs + 1) & 0xff;
  }

  /** The moment in its rear that a rider can't hold on any longer. */
  flings(tick: number): boolean {
    return this.mode === HorseMode.Rear && tick >= this.until - H.rearTicks + H.throwAtTicks;
  }

  private buck(tick: number): void {
    const t = tick - (this.until - H.buckTicks);
    if (t < H.mountTicks) return;
    // One way round, then the other.
    const way = t < (H.mountTicks + H.buckTicks) / 2 ? this.spin : -this.spin;
    const h = this.heading + (way * H.buckSpin) / 60;
    this.heading = Math.atan2(Math.sin(h), Math.cos(h));
    this.move((-Math.sin(this.heading) * H.buckSpeed) / 60, (-Math.cos(this.heading) * H.buckSpeed) / 60);
  }

  update(tick: number, people: readonly HorsePerson[], obstacles: () => Iterable<GroundObstacle>): void {
    this.people = people;
    if (tick % OBSTACLES_EVERY === this.index % OBSTACLES_EVERY) this.mark(obstacles());
    if (this.mode === HorseMode.Buck) {
      if (tick < this.until) { this.buck(tick); return; }
      this.mode = HorseMode.Rear;
      this.until = tick + H.rearTicks;
      this.neighs = (this.neighs + 1) & 0xff;
    }
    if (this.mode === HorseMode.Rear) {
      if (tick < this.until) return;
      this.run(tick, people, HorseMode.Bolt, H.boltSpeed, H.boltDistance);
    }
    if (this.mode !== HorseMode.Bolt) this.react(tick, people);
    const g = this.goal;
    if (!g) {
      this.speed = 0;
      if (tick >= this.until) this.wander(tick);
      return;
    }
    const arrived = this.travel(tick, g.x, g.z, g.speed, 0.4);
    if (!arrived && this.stuck < 60) return;
    this.goal = null;
    if (this.mode === HorseMode.Bolt) this.rest(HorseMode.Look, tick, 2.5);
    else if (tick >= this.poopAt) {
      this.schedulePoop(tick);
      this.mode = HorseMode.Poop;
      this.until = tick + H.poopTicks;
    } else if (this.random() < 0.7) this.rest(HorseMode.Graze, tick, 11);
    else this.rest(HorseMode.Stand, tick, 5);
  }

  /**
   * Paths are laid round where the other horse was: if both move, they could still walk into each
   * other. Nor does it walk into people: it is solid, and would shove them along.
   */
  protected override refuses(x: number, z: number): boolean {
    return nearsAnyone(this, x, z, this.people, HORSES.body.reach + HORSES.body.radius + PLAYER_SHAPE.radius) || this.herd.some((o) => {
      const d = Math.hypot(x - o.x, z - o.z);
      return o !== this && d < APART && d < Math.hypot(this.x - o.x, this.z - o.z);
    });
  }

  private rest(mode: HorseMode, tick: number, seconds: number): void {
    this.mode = mode;
    this.speed = 0;
    this.until = tick + Math.round(seconds * 60 * (0.7 + 0.6 * this.random()));
  }

  private react(tick: number, people: readonly HorsePerson[]): void {
    let near = Infinity;
    for (const p of people) {
      const d = Math.hypot(p.x - this.x, p.z - this.z);
      if (this.mode !== HorseMode.Trot && p.speed >= H.shySpeed && d < H.shyRange) {
        this.run(tick, [p], HorseMode.Trot, H.trotSpeed, H.shyDistance);
        return;
      }
      near = Math.min(near, d);
      // Walking into someone: it stops instead.
      const ahead = -Math.sin(this.heading) * (p.x - this.x) - Math.cos(this.heading) * (p.z - this.z);
      if (this.mode === HorseMode.Walk && d < 1.9 && ahead > 0.5) {
        this.goal = null;
        this.rest(HorseMode.Look, tick, 2.5);
        return;
      }
    }
    if (near < H.lookRange && tick >= this.lookAgainAt && (this.mode === HorseMode.Graze || this.mode === HorseMode.Stand)) {
      this.lookAgainAt = tick + 12 * 60;
      this.rest(HorseMode.Look, tick, 3);
    }
  }

  /** Away from the nearest of `people`, as straight ahead as that allows. */
  private run(tick: number, people: readonly HorsePerson[], mode: HorseMode, speed: number, distance: number): void {
    let ax = 0, az = 0, nearest = Infinity;
    for (const p of people) {
      const d = Math.hypot(this.x - p.x, this.z - p.z);
      if (d < nearest && d > 1e-3) { nearest = d; ax = (this.x - p.x) / d; az = (this.z - p.z) / d; }
    }
    if (nearest > 8) ax = az = 0;
    const fx = -Math.sin(this.heading), fz = -Math.cos(this.heading);
    for (const reach of [distance, distance * 0.7, distance * 0.45]) {
      let best = -Infinity;
      for (let k = 0; k < 24; k++) {
        const a = (k / 24) * Math.PI * 2, dx = Math.sin(a), dz = Math.cos(a);
        const { i, j, x, z } = this.cellAt(this.x + dx * reach, this.z + dz * reach);
        const score = (dx * ax + dz * az) * 1.5 + dx * fx + dz * fz;
        if (score <= best || this.blocked(i, j) || !this.clear(x, z, true, 0)) continue;
        best = score;
        this.goal = { x, z, speed };
      }
      if (best > -Infinity) {
        this.mode = mode;
        this.stuck = 0;
        this.path = [];
        return;
      }
    }
    // Hemmed in: it stays where it is.
    this.rest(HorseMode.Look, tick, 2.5);
  }

  /** A few steps to the next tuft, or a longer walk or jog across the field. */
  private wander(tick: number): void {
    const r = this.random(), jog = r > 0.82;
    const [from, to] = r < 0.5 ? [2, 5] : jog ? [10, 20] : [5, 14];
    for (let k = 0; k < 30; k++) {
      const a = this.random() * Math.PI * 2, d = from + this.random() * (to - from);
      const { i, j, x, z } = this.cellAt(this.x + Math.cos(a) * d, this.z + Math.sin(a) * d);
      if (this.blocked(i, j)) continue;
      this.path = this.search(x, z);
      const end = this.path.at(-1);
      if (!end || Math.hypot(end.x - x, end.z - z) > 0.1) continue;
      this.pathAt = tick;
      this.stuck = 0;
      this.goal = { x, z, speed: jog ? H.trotSpeed : H.walkSpeed };
      this.mode = jog ? HorseMode.Trot : HorseMode.Walk;
      return;
    }
    this.rest(HorseMode.Graze, tick, 6);
  }
}
