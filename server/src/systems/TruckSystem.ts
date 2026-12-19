import { BALANCE, TRUCK, TRUCK_FORM } from "@niddynight/shared";
import type { PlayerBodies } from "../physics/PlayerBodies.js";
import { TractorSystem, type MountRefusal, type RideEnd, type TractorPlayer } from "./TractorSystem.js";

/**
 * The broken pickup (BALANCE.truck): the tractor's rules, except that it has one ride in it
 * for the whole round, whoever takes it. However that ride ends (30 s are up, the driver gets
 * off, the hunter hits them...), the engine dies and it stays where it stopped. A survivor's
 * tractor ride doesn't count against it, nor the other way round. In the lobby the dead engine
 * can be cranked again after a short rest.
 */
export class TruckSystem extends TractorSystem {
  /** The engine has died: nobody can drive it (until the next round, or `reviveAt` in the lobby). */
  dead = false;
  private reviveAt = 0;

  constructor(bodies: PlayerBodies) {
    super(bodies, {
      home: TRUCK.home,
      form: TRUCK_FORM,
      boxes: TRUCK.boxes,
      height: TRUCK.height,
      mountRange: BALANCE.truck.mountRange,
      fuelTicks: BALANCE.truck.fuelTicks,
      stepOff: { side: 1.7, end: 3 },
    });
  }

  override refusal(id: string, p: TractorPlayer, mode: "round" | "warmup" | null): MountRefusal | null {
    return super.refusal(id, p, mode) ?? (this.dead ? "dead" : null);
  }

  protected override rideUsed(): boolean {
    return false; // once per round for everyone together: see `dead`
  }

  protected override useRide(): void {}

  protected override parked(tick: number): void {
    this.dead = true;
    this.reviveAt = this.warmup ? tick + BALANCE.truck.warmupRestTicks : Infinity;
  }

  override mount(id: string, p: TractorPlayer, tick: number, warmup = false): void {
    super.mount(id, p, tick, warmup);
    p.truck = true;
  }

  override dismount(p: TractorPlayer, tick: number): ReturnType<TractorSystem["dismount"]> {
    if (this.driver !== null) p.truck = false;
    return super.dismount(p, tick);
  }

  override update(tick: number, players: ReadonlyMap<string, TractorPlayer>): RideEnd | null {
    if (this.dead && tick >= this.reviveAt) this.dead = false;
    return super.update(tick, players);
  }

  override reset(players: ReadonlyMap<string, TractorPlayer>, tick: number): void {
    super.reset(players, tick);
    this.dead = false;
  }
}
