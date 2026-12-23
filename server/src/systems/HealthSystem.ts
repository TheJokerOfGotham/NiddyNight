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
  /** Health of the current disguise (0 in human form), and its size's full pool. */
  propHealth: number;
  propMax: number;
  /** Share of a disguise's pool they have left (1: unworn). Outlives the disguise, so reverting is no repair. */
  propWear: number;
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
 * Takes up to `amount` off someone and returns the damage done. Every source of damage goes through here.
 * A disguise (or decoy) takes it all, and what its pool can't cover is lost. In human form milk goes
 * first, then health; `floor`: the human health this kind of damage always leaves.
 */
export function takeDamage(p: Hurtable, amount: number, floor = 0): number {
  p.poolHit = (p.propHealth ?? 0) > 0;
  if (!p.poolHit) return takeHumanDamage(p, amount, floor);
  const damage = Math.min(amount, p.propHealth!);
  p.propHealth = p.propHealth! - damage;
  p.propWear = p.propHealth / p.propMax!;
  return damage;
}

function takeHumanDamage(p: Hurtable, amount: number, floor: number): number {
  const seen = p.health - (p.milkSaved ?? 0);
  const milk = Math.min(p.milkHealth ?? 0, amount);
  if (milk > 0) p.milkHealth = p.milkHealth! - milk;
  const rest = Math.max(0, Math.min(amount - milk, p.health - floor));
  p.health -= rest;
  p.seenLoss = Math.max(0, Math.min(amount, seen - floor));
  p.milkSaved = p.health - (seen - p.seenLoss);
  return milk + rest;
}

/** Anyone who can be hurt: a survivor, or a decoy (which only has a disguise's pool). */
export interface Hurtable {
  health: number;
  propHealth?: number;
  propMax?: number;
  propWear?: number;
  /** The last damage went to the disguise's pool. */
  poolHit?: boolean;
  milkHealth?: number;
  /** How much more health they have than they would without the milk, and what the last damage would have cost them without it. */
  milkSaved?: number;
  seenLoss?: number;
}

/** Goes down after this damage: a survivor out of human health, or a decoy whose pool is empty (there is nobody in it to turn back). */
export function isSpent(p: Hurtable & { decoy?: boolean }): boolean {
  return p.health <= 0 || (p.decoy === true && (p.propHealth ?? 0) <= 0);
}

/** What the hunter is told of a hit (HitMessage, without the target). */
export interface SeenHit { health: number; damage: number; max: number }

/**
 * What the hunter is told after `damage` was done. A copy: its pool, exactly as for a decoy of the same
 * prop, and nothing of the human in it. Human form: health and loss as if there were no milk (which stays
 * a surprise); somebody only the milk keeps standing shows a last sliver.
 */
export function seenByHunter(p: Hurtable, damage: number): SeenHit {
  if (p.poolHit) return { health: p.propHealth ?? 0, damage, max: p.propMax ?? 0 };
  const max = BALANCE.survivor.maxHealth;
  if (p.health <= 0) return { health: 0, damage, max };
  return { health: Math.max(1, p.health - (p.milkSaved ?? 0)), damage: p.seenLoss ?? damage, max };
}

/**
 * Server-side health rules of the prop-physics update (the room calls these;
 * nothing here is trusted from a client):
 *  - a disguise has its own pool, by size; while it lasts it takes all damage and
 *    human health none (takeDamage);
 *  - an empty disguise forces the survivor back to human form, costs them a fixed
 *    amount of human health (milk first, never their last point), and
 *    they can't disguise again for a few seconds;
 *  - transforming and reverting never change human health, and don't mend a worn
 *    disguise: the next one starts as worn as the last, until some time without damage;
 *  - human health regenerates slowly, only for active survivors in a round and
 *    only well after the last damage; sprinting pauses it.
 */
export const HealthRules = {
  /**
   * A new disguise, from human form or straight from another one: as worn as the last,
   * unless that has had time to mend (BALANCE.propHealth.mendTicks since the last damage).
   */
  disguise(p: HealthPlayer, size: PropSize, tick: number): void {
    if (tick - p.lastHurtTick >= PH.mendTicks) p.propWear = 1;
    p.propMax = PH[size];
    p.propHealth = Math.max(1, Math.round(p.propWear * p.propMax));
    p.breakPending = false;
  },

  /** Back to human form (by choice, or broken): no disguise pool, its wear is remembered. Human health untouched. */
  undisguise(p: HealthPlayer): void {
    p.propHealth = 0;
    p.breakPending = false;
  },

  /** Round start, prison, release or down: the next disguise is a fresh one. */
  freshDisguise(p: HealthPlayer): void {
    p.propWear = 1;
  },

  /**
   * After damage was applied (takeDamage: swing, slam, bite or a fall off a horse): restart the regen
   * wait, and if it emptied the disguise, break that. Returns true if it just broke.
   */
  hurt(p: HealthPlayer & Hurtable, tick: number): boolean {
    p.lastHurtTick = tick;
    p.regenCarry = 0;
    if (!p.poolHit || p.propHealth > 0) return false;
    p.disguiseLockedUntil = tick + PH.breakLockoutTicks;
    p.breakPending = true;
    // The price of a break, once; it pays for a fresh disguise after the lockout.
    takeHumanDamage(p, PH.breakPenalty, 1);
    p.propWear = 1;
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
