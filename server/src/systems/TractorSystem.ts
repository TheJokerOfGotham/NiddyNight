import {
  BALANCE,
  HUMAN_FORM,
  TRACTOR,
  TRACTOR_FORM,
  TractorCollider,
  createMoveState,
  findFreeSpot,
  type MoveState,
  type TractorPose,
} from "@niddynight/shared";
import type { PlayerBodies } from "../physics/PlayerBodies.js";

/** What the tractor rules need to know about a player. */
export interface TractorPlayer {
  role: string;
  status: string;
  alive: boolean;
  connected: boolean;
  prop: number;
  driving: boolean;
  tractorUsed: boolean;
  tractorFuel: number;
}

export type MountRefusal = "role" | "used" | "busy" | "far" | "disguised" | "phase";
export type RideEnd = { id: string; reason: "left" | "fuel" | "hit" | "out"; at: TractorPose };

/**
 * The barn tractor, fully server-side (BALANCE.tractor). Parked, it is a solid box in
 * the physics world; a survivor in normal form who hasn't had their ride this round
 * gets on with E within reach and becomes the tractor (TRACTOR_FORM: the shared movement
 * drives it, so the driver's prediction matches). The ride ends when they press E again,
 * the fuel runs out, the hunter hits it (the room applies the damage), or they stop
 * being an active survivor (escaped, left...). Then the tractor stays parked where it
 * stopped, the driver steps off beside it, and that survivor can't drive it again this
 * round; a teammate can take it from there. Every round it starts at home in the barn.
 */
export class TractorSystem {
  readonly pose: TractorPose = { ...TRACTOR.home };
  driver: string | null = null;
  private readonly collider: TractorCollider;

  constructor(private readonly bodies: PlayerBodies) {
    this.collider = new TractorCollider(bodies.phys);
    this.collider.set(this.pose);
  }

  /** The current ride is a lobby warm-up one (no limit; ends if the player gets a role). */
  private warmup = false;

  /**
   * Why this player can't get on right now (null: they can). `mode`: "round" (preparation /
   * active: survivors only, one ride each), "warmup" (lobby / countdown: anyone on the farm,
   * as often as they like) or null (results screen: nobody).
   */
  refusal(id: string, p: TractorPlayer, mode: "round" | "warmup" | null): MountRefusal | null {
    if (mode === null) return "phase";
    if (!p.alive || !p.connected) return "role";
    if (mode === "round") {
      if (p.role !== "survivor" || p.status !== "active") return "role";
      if (p.tractorUsed) return "used";
    } else if (p.role !== "none") return "role";
    if (this.driver !== null) return "busy";
    if (p.prop >= 0) return "disguised";
    const b = this.bodies.get(id);
    if (!b || Math.hypot(b.state.x - this.pose.x, b.state.z - this.pose.z) > BALANCE.tractor.mountRange) return "far";
    return null;
  }

  /** In reach of the parked tractor (for E: the room asks this before doors and devices). */
  inReach(id: string): boolean {
    const b = this.bodies.get(id);
    return this.driver === null && !!b && Math.hypot(b.state.x - this.pose.x, b.state.z - this.pose.z) <= BALANCE.tractor.mountRange;
  }

  /** Gets on (call only after `refusal` returned null). The driver's body becomes the tractor. */
  mount(id: string, p: TractorPlayer, tick: number, warmup = false): void {
    const body = this.bodies.get(id)!;
    this.collider.set(null);
    const state: MoveState = {
      ...createMoveState(this.pose.x, this.pose.y - TRACTOR_FORM.centerToBase, this.pose.z),
      heading: this.pose.heading,
      grounded: true,
      stamina: body.state.stamina,
      winded: body.state.winded,
    };
    this.bodies.setForm(id, TRACTOR_FORM, state, tick);
    this.driver = id;
    this.warmup = warmup;
    p.driving = true;
    if (!warmup) p.tractorUsed = true;
    p.tractorFuel = BALANCE.tractor.fuelTicks;
  }

  /**
   * Ends the current ride: the tractor parks where it is and the driver steps off
   * beside it (left side first) in normal form. Returns where it parked.
   */
  dismount(p: TractorPlayer, tick: number): TractorPose | null {
    const id = this.driver;
    if (id === null) return null;
    this.driver = null;
    p.driving = false;
    p.tractorFuel = 0;
    const body = this.bodies.get(id);
    if (!body) {
      this.collider.set(this.pose);
      return { ...this.pose };
    }
    const s = body.state;
    this.pose.x = s.x;
    this.pose.y = Math.fround(s.y + TRACTOR_FORM.centerToBase);
    this.pose.z = s.z;
    this.pose.heading = s.heading;
    // Park first, so the spot for the driver is found beside the tractor, not inside it.
    this.collider.set(this.pose);
    const h = s.heading;
    const sides: Array<[number, number]> = [[-Math.cos(h), Math.sin(h)], [Math.cos(h), -Math.sin(h)], [Math.sin(h), Math.cos(h)], [-Math.sin(h), -Math.cos(h)]];
    let spot: { x: number; y: number; z: number } | null = null;
    for (const [dx, dz] of sides) {
      spot = findFreeSpot(this.bodies.phys, HUMAN_FORM, { x: this.pose.x + dx * 1.7, y: this.pose.y, z: this.pose.z + dz * 1.7 }, h);
      if (spot) break;
    }
    // Nowhere to stand (hemmed in): step off on top of it rather than inside anything.
    spot ??= { x: this.pose.x, y: Math.fround(this.pose.y + TRACTOR.half.y * 2 - HUMAN_FORM.centerToBase + 0.05), z: this.pose.z };
    this.bodies.setForm(id, HUMAN_FORM, { ...createMoveState(spot.x, spot.y, spot.z), heading: h, stamina: s.stamina, winded: s.winded }, tick);
    return { ...this.pose };
  }

  /**
   * One tick: burns the driver's fuel and ends the ride when it runs out or the driver
   * is no longer an active survivor. Returns the ride that ended, if any.
   */
  update(tick: number, players: ReadonlyMap<string, TractorPlayer>): RideEnd | null {
    if (this.driver === null) return null;
    const id = this.driver;
    const p = players.get(id);
    if (!p) {
      // The driver is gone (left): park it where it stopped.
      const body = this.bodies.get(id);
      if (body) { this.pose.x = body.state.x; this.pose.z = body.state.z; this.pose.heading = body.state.heading; }
      this.driver = null;
      this.collider.set(this.pose);
      return { id, reason: "out", at: { ...this.pose } };
    }
    const stillOk = this.warmup ? p.role === "none" : p.role === "survivor" && p.status === "active";
    if (!stillOk || !p.alive || !p.connected) {
      const at = this.dismount(p, tick);
      return at ? { id, reason: "out", at } : null;
    }
    p.tractorFuel = Math.max(0, p.tractorFuel - 1);
    if (p.tractorFuel === 0) {
      const at = this.dismount(p, tick);
      return at ? { id, reason: "fuel", at } : null;
    }
    // While driven, the tractor is where the driver is (for everyone's view of it).
    const s = this.bodies.get(id)?.state;
    if (s) {
      this.pose.x = s.x;
      this.pose.y = Math.fround(s.y + TRACTOR_FORM.centerToBase);
      this.pose.z = s.z;
      this.pose.heading = s.heading;
    }
    return null;
  }

  /** New round (or back to the lobby): parked at home, nobody driving. The room clears everyone's ride. */
  reset(players: ReadonlyMap<string, TractorPlayer>, tick: number): void {
    if (this.driver !== null) {
      const p = players.get(this.driver);
      if (p) this.dismount(p, tick);
      this.driver = null;
    }
    Object.assign(this.pose, TRACTOR.home);
    this.collider.set(this.pose);
  }
}
