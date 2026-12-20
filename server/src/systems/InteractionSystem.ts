import RAPIER from "@dimforge/rapier3d-compat";
import { BALANCE, doorCenter, type DeviceDef, type DoorDef, type Interactives, type Vec3, eyePoint } from "@niddynight/shared";
import type { Body, PlayerBodies } from "../physics/PlayerBodies.js";

type V3 = { x: number; y: number; z: number };

export interface LightGroupRecord {
  on: boolean;
  /** Switched off: comes back on by itself at this tick. */
  offUntil: number;
  /** Flickers until this tick (restoring, or an event). */
  flickerUntil: number;
  /** Switch cooldown: usable again at this tick. */
  readyTick: number;
}

export interface DeviceRecord {
  /** Rigged: goes off at this tick (0 = not armed). Server only: arming is never synced. */
  firesAt: number;
  firedTick: number;
  readyTick: number;
  uses: number;
}

export type PressOutcome =
  | { ok: true; kind: "door"; index: number; open: boolean }
  | { ok: true; kind: "switch"; index: number; on: boolean }
  | { ok: true; kind: "device"; index: number }
  | { ok: false; kind: "door" | "switch" | "device" | "none"; reason: "nothing" | "cooldown" | "blocked" | "role" | "limit" };

const E = BALANCE.environment;

/**
 * Press-E interactions with the farm (doors, light switches, distraction
 * devices), all judged by the server from authoritative positions:
 *  - in range of the thing (horizontal, same floor) and in line of sight;
 *  - the nearest one wins if several are in range;
 *  - a door refuses to move through anyone standing in its swing (no trapping, no shoving);
 *  - light groups come back on by themselves; devices fire after a delay.
 * Holding E for a channel (objective, rescue, capture) always takes priority:
 * the room only calls press() when the player didn't start a channel.
 */
export class InteractionSystem {
  readonly lights: LightGroupRecord[];
  readonly devices: DeviceRecord[];
  private readonly doorReady: number[];
  /** Per-survivor distraction cooldown (ready tick). */
  private readonly survivorReady = new Map<string, number>();

  constructor(
    private readonly bodies: PlayerBodies,
    readonly defs: Interactives,
  ) {
    this.lights = defs.lightGroups.map(() => ({ on: true, offUntil: 0, flickerUntil: 0, readyTick: 0 }));
    this.devices = defs.devices.map(() => ({ firesAt: 0, firedTick: 0, readyTick: 0, uses: 0 }));
    this.doorReady = defs.doors.map(() => 0);
  }

  /** New round / lobby: every door open, every light on, devices fresh. */
  reset(): void {
    this.defs.doors.forEach((_, i) => this.bodies.doors.set(i, true));
    this.bodies.doors.refresh();
    this.doorReady.fill(0);
    for (const l of this.lights) Object.assign(l, { on: true, offUntil: 0, flickerUntil: 0, readyTick: 0 });
    for (const d of this.devices) Object.assign(d, { firesAt: 0, firedTick: 0, readyTick: 0, uses: 0 });
    this.survivorReady.clear();
  }

  forget(id: string): void {
    this.survivorReady.delete(id);
  }

  doorOpen(i: number): boolean {
    return this.bodies.doors.isOpen(i);
  }

  /** Player `id` pressed E. Only survivors (`survivor`) can rig distraction devices. */
  press(id: string, tick: number, survivor: boolean): PressOutcome {
    const body = this.bodies.get(id);
    if (!body) return { ok: false, kind: "none", reason: "nothing" };
    const eye = eyePoint(body.form, body.state);
    const feet = body.state.y + body.form.centerToBase;
    type Cand = { kind: "door" | "switch" | "device"; index: number; d: number };
    const cands: Cand[] = [];
    this.defs.doors.forEach((door, i) => {
      const c = doorCenter(door);
      const d = Math.hypot(c[0] - body.state.x, c[2] - body.state.z);
      if (d <= E.door.range && Math.abs(feet - door.hinge[1]) < 0.8 && this.clear(eye, { x: c[0], y: Math.min(c[1], eye.y), z: c[2] }, true)) cands.push({ kind: "door", index: i, d });
    });
    this.defs.switches.forEach((sw, i) => {
      const d = this.reach(body, sw.stand, sw.point, E.lights.range);
      if (d !== null) cands.push({ kind: "switch", index: i, d });
    });
    this.defs.devices.forEach((dv, i) => {
      const d = this.reach(body, dv.stand, dv.point, E.distraction.range);
      if (d !== null) cands.push({ kind: "device", index: i, d });
    });
    if (cands.length === 0) return { ok: false, kind: "none", reason: "nothing" };
    cands.sort((a, b) => a.d - b.d);
    const c = cands[0]!;
    if (c.kind === "door") return this.toggleDoor(c.index, tick);
    if (c.kind === "switch") return this.toggleLights(c.index, tick);
    return this.rig(c.index, tick, id, survivor);
  }

  toggleDoor(i: number, tick: number): PressOutcome {
    if (tick < this.doorReady[i]!) return { ok: false, kind: "door", reason: "cooldown" };
    const door = this.defs.doors[i]!;
    if (this.someoneInSwing(door)) return { ok: false, kind: "door", reason: "blocked" };
    const open = !this.bodies.doors.isOpen(i);
    this.bodies.doors.set(i, open);
    this.bodies.doors.refresh();
    this.doorReady[i] = tick + E.door.toggleCooldownTicks;
    return { ok: true, kind: "door", index: i, open };
  }

  toggleLights(switchIndex: number, tick: number): PressOutcome {
    const sw = this.defs.switches[switchIndex]!;
    const g = this.defs.lightGroups.indexOf(sw.group);
    const l = this.lights[g];
    if (!l) return { ok: false, kind: "switch", reason: "nothing" };
    if (tick < l.readyTick) return { ok: false, kind: "switch", reason: "cooldown" };
    l.readyTick = tick + E.lights.toggleCooldownTicks;
    if (l.on) {
      l.on = false;
      l.offUntil = tick + E.lights.offTicks;
    } else {
      l.on = true;
      l.offUntil = 0;
      l.flickerUntil = Math.max(l.flickerUntil, tick + E.lights.restoreFlickerTicks);
    }
    return { ok: true, kind: "switch", index: switchIndex, on: l.on };
  }

  rig(i: number, tick: number, id: string, survivor: boolean): PressOutcome {
    const d = this.devices[i]!;
    if (!survivor) return { ok: false, kind: "device", reason: "role" };
    if (d.uses >= E.distraction.usesPerRound) return { ok: false, kind: "device", reason: "limit" };
    if (d.firesAt > 0 || tick < d.readyTick || tick < (this.survivorReady.get(id) ?? 0)) return { ok: false, kind: "device", reason: "cooldown" };
    // At least a tick: update() runs after the presses and sets it off.
    d.firesAt = tick + (this.defs.devices[i]!.delayTicks ?? E.distraction.armDelayTicks);
    d.uses++;
    d.readyTick = tick + E.distraction.deviceCooldownTicks;
    this.survivorReady.set(id, tick + E.distraction.survivorCooldownTicks);
    return { ok: true, kind: "device", index: i };
  }

  /** Brief flicker of light groups (events), by group index; all groups if omitted. */
  flicker(tick: number, ticks: number, groups?: number[]): void {
    (groups ?? this.lights.map((_, i) => i)).forEach((g) => {
      const l = this.lights[g];
      if (l && l.on) l.flickerUntil = Math.max(l.flickerUntil, tick + ticks);
    });
  }

  /** Light groups with a light within `radius` of a point (event flickers near something). */
  groupsNear(lights: ReadonlyArray<{ pos: Vec3; group?: string }>, p: Vec3, radius: number): number[] {
    const out = new Set<number>();
    for (const l of lights) {
      if (!l.group) continue;
      if (Math.hypot(l.pos[0] - p[0], l.pos[1] - p[1], l.pos[2] - p[2]) <= radius) out.add(this.defs.lightGroups.indexOf(l.group));
    }
    return [...out].filter((g) => g >= 0);
  }

  /** Lights come back on; rigged devices go off. Returns the devices that fired this tick. */
  update(tick: number): DeviceDef[] {
    for (const l of this.lights) {
      if (!l.on && l.offUntil > 0 && tick >= l.offUntil) {
        l.on = true;
        l.offUntil = 0;
        l.flickerUntil = tick + E.lights.restoreFlickerTicks;
      }
    }
    const fired: DeviceDef[] = [];
    this.devices.forEach((d, i) => {
      if (d.firesAt > 0 && tick >= d.firesAt) {
        d.firesAt = 0;
        d.firedTick = tick;
        fired.push(this.defs.devices[i]!);
      }
    });
    return fired;
  }

  /** No wall or stall partition between someone's knees and a spot on the same floor. */
  openGround(from: { x: number; z: number }, to: { x: number; z: number }): boolean {
    return this.clear({ x: from.x, y: 0.9, z: from.z }, { x: to.x, y: 0.9, z: to.z }, false);
  }

  /** Anyone (player or decoy) standing in the quarter circle the leaf sweeps through. */
  private someoneInSwing(door: DoorDef): boolean {
    const [cx, cz] = door.closedDir, [ox, oz] = door.openDir;
    for (const [, b] of this.bodies.entries()) {
      const r = b.form.shape.radius;
      const base = b.state.y + b.form.centerToBase;
      if (base > door.hinge[1] + door.height || base + 1.8 < door.hinge[1] - 0.2) continue;
      const dx = b.state.x - door.hinge[0], dz = b.state.z - door.hinge[2];
      const along = dx * cx + dz * cz, across = dx * ox + dz * oz;
      // Behind the hinge, or on the other side of the closed leaf: not in the sweep.
      if (along < -r || across < -r - door.thickness / 2) continue;
      if (Math.hypot(dx, dz) <= door.width + r + 0.05) return true;
    }
    return false;
  }

  /** Within range of a stand point (horizontal, same floor) with line of sight to the panel; distance or null. */
  private reach(body: Body, stand: Vec3, point: Vec3, range: number): number | null {
    const s = body.state;
    const feet = s.y + body.form.centerToBase;
    const d = Math.hypot(s.x - stand[0], s.z - stand[2]);
    if (d > range || Math.abs(feet - stand[1]) > 0.6) return null;
    const eye = eyePoint(body.form, s);
    return this.clear(eye, { x: point[0], y: point[1], z: point[2] }, false) ? d : null;
  }

  /** Nothing solid in between (door leaves optionally ignored: you can reach your own door's handle). */
  private clear(from: V3, to: V3, ignoreDoors: boolean): boolean {
    const dist = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    if (dist < 0.06) return true;
    const ray = new RAPIER.Ray(from, { x: (to.x - from.x) / dist, y: (to.y - from.y) / dist, z: (to.z - from.z) / dist });
    const doors = this.bodies.doors;
    const pred = ignoreDoors ? (c: RAPIER.Collider) => !doors.isDoor(c) : undefined;
    return this.bodies.phys.world.castRay(ray, dist - 0.05, true, RAPIER.QueryFilterFlags.EXCLUDE_SENSORS, undefined, undefined, undefined, pred) === null;
  }
}
