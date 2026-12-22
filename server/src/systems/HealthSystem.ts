import { BALANCE, type PropSize, type Role, type SurvivorStatus } from "@niddynight/shared";

/** What the health rules read and write on a player (PlayerRecord implements it). */
export interface HealthPlayer {
  role: Role;
  alive: boolean;
  status: SurvivorStatus;
  /** Actually sprinting this tick (button held, moving, stamina left). */
  sprinting: boolean;
  /** Human health: kept through every transformation and return to normal form. */
  health: number;
  /** Health of the current disguise (0 in human form). */
  propHealth: number;
  /** Extra health from milk: lost first, never regenerated. */
  milkHealth: number;
  /** Health that milk has saved them so far (seenByHunter). */
  milkSaved?: number;
  lastHurtTick: number;
  regenCarry: number;
  disguiseLockedUntil: number;
  breakPending: boolean;
}

const PH = BALANCE.propHealth;
const REGEN = BALANCE.survivor.regen;

/** Full disguise pool of a prop size class. */
export function propHealthMax(size: PropSize): number {
  return PH[size];
}

/**
 * Takes up to `amount` off someone: milk first, then health. `floor`: the health this kind of damage
 * always leaves. Returns the damage done. Every source of damage goes through here.
 */
export function takeDamage(p: Hurtable, amount: number, floor = 0): number {
  const seen = p.health - (p.milkSaved ?? 0);
  const milk = Math.min(p.milkHealth ?? 0, amount);
  if (milk > 0) p.milkHealth = p.milkHealth! - milk;
  const rest = Math.max(0, Math.min(amount - milk, p.health - floor));
  p.health -= rest;
  p.seenLoss = Math.max(0, Math.min(amount, seen - floor));
  p.milkSaved = p.health - (seen - p.seenLoss);
  return milk + rest;
}

/** Anyone who can be hurt: a survivor, or a decoy (which never has milk). */
export interface Hurtable {
  health: number;
  milkHealth?: number;
  /** How much more health they have than they would without the milk, and what the last damage would have cost them without it. */
  milkSaved?: number;
  seenLoss?: number;
}

/**
 * What the hunter is told after `damage` was done: health and loss as if there were no milk.
 * Decoys never have any, so a smaller loss would tell a disguised survivor from a decoy.
 * Somebody only the milk keeps standing shows a last sliver.
 */
export function seenByHunter(p: Hurtable, damage: number): { health: number; damage: number } {
  if (p.health <= 0) return { health: 0, damage };
  return { health: Math.max(1, p.health - (p.milkSaved ?? 0)), damage: p.seenLoss ?? damage };
}

/**
 * Server-side health rules of the prop-physics update (the room calls these;
 * nothing here is trusted from a client):
 *  - a disguise has its own pool, below the human maximum; a hit on a disguised
 *    survivor costs human health as before and wears the disguise down too;
 *  - an empty disguise forces the survivor back to human form (a hit that downs
 *    them does so as well, via the room), and
 *    they can't disguise again for a few seconds;
 *  - human health is never reset or refilled by transforming or reverting;
 *  - human health regenerates slowly, only for active survivors in a round and
 *    only well after the last damage; sprinting pauses it.
 */
export const HealthRules = {
  /**
   * A new disguise. From human form it starts full; switching straight from
   * another disguise keeps the same fraction (switching props is no repair).
   */
  disguise(p: HealthPlayer, size: PropSize, fromSize: PropSize | null): void {
    const max = PH[size];
    p.propHealth = fromSize === null ? max : Math.max(1, Math.min(max, Math.round((p.propHealth / PH[fromSize]) * max)));
    p.breakPending = false;
  },

  /** Back to human form (by choice, or broken): no disguise pool. Human health untouched. */
  undisguise(p: HealthPlayer): void {
    p.propHealth = 0;
    p.breakPending = false;
  },

  /**
   * After damage was applied (takeDamage: swing, slam, bite or a fall off a horse): restart the regen
   * wait and wear down the disguise. Returns true if the disguise just broke.
   */
  hurt(p: HealthPlayer, damage: number, tick: number, disguised: boolean, downed: boolean): boolean {
    p.lastHurtTick = tick;
    p.regenCarry = 0;
    if (!disguised || damage <= 0) return false;
    p.propHealth = Math.max(0, p.propHealth - damage);
    if (p.propHealth > 0 || downed) return false;
    p.disguiseLockedUntil = tick + PH.breakLockoutTicks;
    p.breakPending = true;
    return true;
  },

  /** Rescued from a prison or back up after being downed: the regen wait starts again. */
  restored(p: HealthPlayer, tick: number): void {
    p.lastHurtTick = tick;
    p.regenCarry = 0;
  },

  /** May this survivor put on a disguise now? */
  mayDisguise(p: HealthPlayer, tick: number): boolean {
    return tick >= p.disguiseLockedUntil;
  },

  /** One tick of natural recovery. Returns true if health changed. */
  regen(p: HealthPlayer, tick: number, roundActive: boolean): boolean {
    if (!roundActive || p.role !== "survivor" || !p.alive || p.status !== "active") {
      p.regenCarry = 0;
      return false;
    }
    // At full health it goes on until the health the hunter is shown is full as well.
    const missing = BALANCE.survivor.maxHealth - p.health, saved = p.milkSaved ?? 0;
    if (p.health <= 0 || (missing <= 0 && saved <= 0) || tick - p.lastHurtTick < REGEN.delayTicks) {
      p.regenCarry = 0;
      return false;
    }
    // Only a pause: the wait since the last damage keeps running, and the fraction earned is kept.
    if (p.sprinting) return false;
    p.regenCarry += REGEN.perSecond / 60;
    if (p.regenCarry < 1) return false;
    const whole = Math.floor(p.regenCarry);
    p.regenCarry -= whole;
    const healed = Math.min(whole, Math.max(0, missing));
    p.health += healed;
    if (saved > 0) p.milkSaved = Math.max(0, saved - (whole - healed));
    return healed > 0;
  },
};
