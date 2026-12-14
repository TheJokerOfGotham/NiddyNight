import type { Effects } from "../fx/Effects.js";
import type { PropEntry, PropView } from "./PropView.js";

/** Tilt (rad) past which a prop counts as lying on its side. */
const LYING = 1.2;
/** Ambient sounds (clock ticks, rocker creaks) only within this range of the listener. */
const AMBIENT_RANGE = 10;
const MAX_TICKING = 2;

/**
 * Prop sounds and small effects, derived on every client from what it already
 * draws (no network traffic of their own):
 *  - copies (transformed players and decoys) sound like what they are made of
 *    when they land, topple or are struck; rollables rumble while rolling; a
 *    wheelbarrow squeaks and a toolbox rattles as it is moved; a watering can
 *    leaves a short-lived wet trail and spills when it tips over;
 *  - ambient sounds follow the same time-and-phase animation as the props, for
 *    originals and copies alike (a clock ticks with its pendulum, a rocker
 *    creaks as it rocks), so they never single out a player.
 * No allocations per frame.
 */
export class PropFx {
  private time = 0;

  constructor(private readonly view: PropView, private readonly effects: Effects) {}

  update(dt: number, listenerX: number, listenerY: number, listenerZ: number): void {
    if (dt <= 0) return;
    this.time += dt;
    for (const e of this.view.copyEntries.values()) this.moving(e, dt);
    // Ambient: the nearest ticking clocks and every rocker in range.
    this.ticks = 0;
    for (const e of this.view.originalEntries) if (e) this.ambient(e, listenerX, listenerY, listenerZ);
    for (const e of this.view.copyEntries.values()) this.ambient(e, listenerX, listenerY, listenerZ);
  }

  private ticks = 0;

  private ambient(e: PropEntry, lx: number, ly: number, lz: number): void {
    const b = e.type.behaviour;
    if (!b.idleRock && !b.ambientSound) return;
    const dx = e.lastX - lx, dy = e.lastY - ly, dz = e.lastZ - lz;
    const near = dx * dx + dy * dy + dz * dz <= AMBIENT_RANGE * AMBIENT_RANGE;
    if (b.ambientSound === "tick") {
      // Pendulum: one tick per swing (the part animates at its rate with the same phase).
      let rate = Math.PI;
      for (const p of e.type.parts) if (p.motion === "pendulum") rate = p.rate;
      const sign = Math.sin(this.time * rate + e.phase) >= 0 ? 1 : -1;
      if (e.fx.sign !== 0 && sign !== e.fx.sign && near && e.tilt < 0.3 && this.ticks < MAX_TICKING) {
        this.ticks++;
        this.effects.tick(e.lastX, e.lastY + 1.3, e.lastZ, sign < 0);
      }
      e.fx.sign = sign;
    } else if (b.idleRock) {
      const sign = Math.sin(this.time * b.idleRock.rate + e.phase) >= 0 ? 1 : -1;
      if (e.fx.sign < 0 && sign > 0 && near && e.tilt < 0.3) this.effects.creak(e.lastX, e.lastY + 0.4, e.lastZ, 0.5);
      e.fx.sign = sign;
    }
  }

  /** A copy's motion since the last frame: landings, topples, rolling, wheels, rattles and water. */
  private moving(e: PropEntry, dt: number): void {
    const f = e.fx;
    if (!f.init) {
      f.x = e.lastX;
      f.y = e.lastY;
      f.z = e.lastZ;
      f.tilt = e.tilt;
      f.lying = e.tilt > LYING;
      f.init = true;
      return;
    }
    const b = e.type.behaviour;
    const dx = e.lastX - f.x, dz = e.lastZ - f.z;
    const d = Math.hypot(dx, dz);
    // A teleport (respawn, transform elsewhere) is not motion.
    const moved = d < 2 ? d : 0;
    const speed = moved / dt;
    const vy = (e.lastY - f.y) / dt;
    const tiltRate = (e.tilt - f.tilt) / dt;
    const lying = e.tilt > LYING;
    // Landing after a fall or jump.
    if (f.vy < -2.5 && vy > -0.8) {
      this.effects.propImpact(e.lastX, e.lastY, e.lastZ, b.material, -f.vy / 7);
      this.view.jolt(e, 0.8);
    }
    // Toppled over onto its side.
    if (lying && !f.lying) {
      this.effects.propImpact(e.lastX, e.lastY + 0.2, e.lastZ, b.material, 1);
      if (b.water) this.effects.spill(e.lastX, e.lastY, e.lastZ);
    }
    // Rolling along on its side.
    if (lying && speed > 0.6) {
      f.rollAt -= dt;
      if (f.rollAt <= 0) {
        f.rollAt = 0.28;
        this.effects.propRoll(e.lastX, e.lastY, e.lastZ, b.material, speed);
      }
    }
    // Rockers creak as they swing back (peak of a rock).
    if (b.idleRock && f.tiltRate > 0.15 && tiltRate <= 0 && e.tilt > 0.04 && !lying) this.effects.creak(e.lastX, e.lastY + 0.4, e.lastZ, Math.min(1, e.tilt * 6));
    // Squeaky wheel / rattling lid while it is moved upright.
    if (b.moveSound && !lying && speed > 0.4) {
      f.moved += moved;
      const every = b.moveSound === "squeak" ? 1.1 : 0.8;
      if (f.moved >= every) {
        f.moved = 0;
        if (b.moveSound === "squeak") this.effects.squeak(e.lastX, e.lastY + 0.3, e.lastZ);
        else this.effects.rattle(e.lastX, e.lastY + 0.3, e.lastZ, Math.min(1, speed / 3));
      }
    }
    // Watering can: drips a trail while it moves.
    if (b.water && speed > 0.3) {
      f.water += moved;
      if (f.water >= 0.45) {
        f.water = 0;
        this.effects.wetPatch(e.lastX, e.lastY, e.lastZ, 0.32);
      }
    }
    f.x = e.lastX;
    f.y = e.lastY;
    f.z = e.lastZ;
    f.vy = vy;
    f.tilt = e.tilt;
    f.tiltRate = tiltRate;
    f.lying = lying;
  }
}
