import { BALANCE, CowMode } from "@niddynight/shared";

const C = BALANCE.cow;
const between = (min: number, max: number, random: () => number) => min + Math.floor(random() * (max - min));

/**
 * One of the dairy barn's cows. It stays in its stall and does one thing after another; the only
 * person it ever reacts to is the hunter. Disguised players and decoys are never even passed in, so
 * nothing about a cow can give one away. Hay keeps it busy and quiet, also with the hunter there.
 */
export class CowSystem {
  mode: CowMode = CowMode.Stand;
  moos = 0;
  /** Session id of whoever is milking it. */
  milker: string | null = null;
  private modeUntil = 0;
  private mooAt = 0;
  private fedUntil = 0;
  private uneasyUntil = 0;

  constructor(readonly index: number, private readonly random: () => number = Math.random) {
    this.reset(0);
  }

  /** A new round, or back to the lobby. */
  reset(tick: number): void {
    this.milker = null;
    this.fedUntil = this.uneasyUntil = 0;
    this.mode = this.index % 2 ? CowMode.Chew : CowMode.Stand;
    this.modeUntil = tick + between(0, C.modeMinTicks, this.random);
    this.mooAt = tick + between(0, C.mooMaxTicks, this.random);
  }

  /** Busy with somebody's hay, at this tick. */
  fed(tick: number): boolean {
    return tick < this.fedUntil;
  }

  /** Hay in the trough. False if it has some left. */
  feed(tick: number): boolean {
    if (this.fed(tick)) return false;
    this.fedUntil = tick + C.fedTicks;
    this.uneasyUntil = 0;
    this.mode = CowMode.Eat;
    return true;
  }

  /** Somebody sits down beside it: it stands still for them, and may low while it is milked. */
  milk(id: string, tick: number): void {
    this.milker = id;
    if (!this.fed(tick) && this.random() < 0.5) this.mooAt = Math.min(this.mooAt, tick + between(120, BALANCE.milk.milkTicks, this.random));
  }

  /** `hunter`: how far away the hunter is (m; Infinity: nowhere near, held, or no round running). */
  update(tick: number, hunter: number): void {
    if (this.fed(tick)) {
      this.mode = CowMode.Eat;
      // Nothing is saved up for when the hay runs out.
      this.mooAt = Math.max(this.mooAt, this.fedUntil + C.warnMooMinTicks);
      return;
    }
    if (hunter <= C.warnRange) {
      if (tick >= this.uneasyUntil) this.mooAt = tick;
      this.uneasyUntil = tick + C.settleTicks;
    }
    const uneasy = tick < this.uneasyUntil;
    if (tick >= this.mooAt) {
      this.moos = (this.moos + 1) & 0xff;
      this.mooAt = tick + (uneasy ? between(C.warnMooMinTicks, C.warnMooMaxTicks, this.random) : between(C.mooMinTicks, C.mooMaxTicks, this.random));
    }
    if (uneasy) {
      this.mode = CowMode.Restless;
      this.modeUntil = tick;
      return;
    }
    if (this.milker !== null) {
      if (this.mode !== CowMode.Stand) this.mode = CowMode.Chew;
      return;
    }
    if (tick < this.modeUntil) return;
    this.modeUntil = tick + between(C.modeMinTicks, C.modeMaxTicks, this.random);
    const r = this.random();
    this.mode = r < 0.35 ? CowMode.Chew : r < 0.6 ? CowMode.Stand : r < 0.8 ? CowMode.Eat : CowMode.Lie;
  }
}
