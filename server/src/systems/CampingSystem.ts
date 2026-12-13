import { BALANCE, type RoundSites } from "@niddynight/shared";

export interface CampEvents {
  cage: "guarded" | "unguarded" | null;
  gate: "guarded" | "unguarded" | null;
}

/**
 * Anti-camping. Two watch meters (0..1) fill while the hunter lingers near a
 * site that matters (the cage while someone is in it, the escape zone while the
 * gate is open) and drain at half speed otherwise. A full meter makes the site
 * "guarded" until it drains below a threshold (hysteresis). The room turns
 * "guarded" into consequences: survivors are alerted, rescue / escape get
 * faster, the cage timeout pauses, the scan stops recharging.
 */
export class CampingSystem {
  cage = 0;
  gate = 0;
  cageGuarded = false;
  gateGuarded = false;

  constructor(private readonly sites: RoundSites) {}

  reset(): void {
    this.cage = this.gate = 0;
    this.cageGuarded = this.gateGuarded = false;
  }

  /** One tick. `hunter` is the hunter's position (null if none in play). */
  update(hunter: { x: number; z: number } | null, someoneCaged: boolean, gateOpen: boolean): CampEvents {
    const C = BALANCE.camping;
    const a = this.sites.holding.area, z = this.sites.escape.zone;
    const nearCage = !!hunter && someoneCaged && Math.hypot(hunter.x - (a.minX + a.maxX) / 2, hunter.z - (a.minZ + a.maxZ) / 2) <= C.cage.radius;
    const nearGate = !!hunter && gateOpen && distToRect(hunter.x, hunter.z, z) <= C.gate.radius;
    this.cage = step(this.cage, nearCage, C.cage.fillTicks, someoneCaged);
    this.gate = step(this.gate, nearGate, C.gate.fillTicks, gateOpen);
    const ev: CampEvents = { cage: null, gate: null };
    if (!this.cageGuarded && this.cage >= 1) { this.cageGuarded = true; ev.cage = "guarded"; }
    else if (this.cageGuarded && (this.cage < C.releaseBelow || !someoneCaged)) { this.cageGuarded = false; ev.cage = "unguarded"; }
    if (!this.gateGuarded && this.gate >= 1) { this.gateGuarded = true; ev.gate = "guarded"; }
    else if (this.gateGuarded && (this.gate < C.releaseBelow || !gateOpen)) { this.gateGuarded = false; ev.gate = "unguarded"; }
    return ev;
  }
}

function step(v: number, near: boolean, fillTicks: number, relevant: boolean): number {
  if (!relevant) return 0;
  if (near) {
    const n = v + 1 / fillTicks;
    return n >= 1 - 1e-9 ? 1 : n; // exactly full after fillTicks (no float shortfall)
  }
  return Math.max(0, v - BALANCE.camping.drainFactor / fillTicks);
}

function distToRect(x: number, z: number, r: { minX: number; maxX: number; minZ: number; maxZ: number }): number {
  const dx = Math.max(r.minX - x, 0, x - r.maxX), dz = Math.max(r.minZ - z, 0, z - r.maxZ);
  return Math.hypot(dx, dz);
}
