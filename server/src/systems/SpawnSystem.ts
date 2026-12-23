import {
  BALANCE,
  HUMAN_FORM,
  PLAYER_SHAPE,
  addPush,
  formFitsAt,
  pushBodyAt,
  type MapDefinition,
  type PushBody,
  type Vec3,
} from "@niddynight/shared";
import type { PlayerBodies } from "../physics/PlayerBodies.js";

/** Directions tried per ring, and the ring step (m), when every spawn point is taken. */
const FALLBACK_DIRECTIONS = 16;
const FALLBACK_STEP = 0.5;
/** A fallback spot is on the same level as its spawn point (m), so never up on a prop. */
const FALLBACK_LEVEL = 0.1;

/** A copy of `list` in random order (Fisher-Yates). `random` returns [0, 1). */
export function shuffled<T>(list: readonly T[], random: () => number): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}

export interface MatchSpawns { hunter: Vec3; survivors: Vec3[] }

/**
 * Where a match starts: a random hunter point, then a different random survivor point for each
 * survivor, all at least BALANCE.spawn.hunterDistance from it. The map validation proves that
 * every hunter point leaves enough of them for a full room.
 */
export function drawMatchSpawns(pools: MapDefinition["roleSpawns"], survivors: number, random: () => number): MatchSpawns {
  const min = BALANCE.spawn.hunterDistance;
  const far = (h: Vec3) => pools.survivor.filter((s) => Math.hypot(s[0] - h[0], s[2] - h[2]) >= min);
  const hunters = shuffled(pools.hunter, random);
  const hunter = hunters.find((h) => far(h).length >= survivors);
  if (!hunter) throw new Error(`No hunter spawn leaves ${survivors} survivor spawns ${min} m away`);
  return { hunter, survivors: shuffled(far(hunter), random).slice(0, survivors) };
}

/**
 * Picks spawn positions, on the server only. Clients learn a position as they always did: from
 * the body of a player they may see. `random` can be replaced in tests.
 */
export class SpawnSystem {
  private readonly me: PushBody = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 };
  private readonly other: PushBody = { x: 0, z: 0, bottom: 0, top: 0, radius: 0 };

  constructor(private readonly bodies: PlayerBodies, private readonly random: () => number = Math.random) {}

  matchSpawns(survivors: number): MatchSpawns {
    return drawMatchSpawns(this.bodies.map.roleSpawns, survivors, this.random);
  }

  /**
   * A random free lobby spawn point (feet). If all are taken: the nearest free ground to one of
   * them. `leaving`: bodies that don't count, because they are being moved themselves. `animals`:
   * solid animals, which have no collider.
   */
  lobbySpot(animals: readonly PushBody[] = [], leaving?: ReadonlySet<string>): Vec3 {
    const points = shuffled(this.bodies.map.spawnPoints, this.random);
    for (const p of points) if (this.isFree(p, animals, leaving)) return p;
    const { world, rapier } = this.bodies.phys;
    for (let d = FALLBACK_STEP; d <= BALANCE.spawn.fallbackRadius; d += FALLBACK_STEP) {
      for (const p of points) {
        for (let k = 0; k < FALLBACK_DIRECTIONS; k++) {
          const a = (k / FALLBACK_DIRECTIONS) * Math.PI * 2;
          const x = p[0] + Math.sin(a) * d, z = p[2] + Math.cos(a) * d;
          const down = world.castRay(new rapier.Ray({ x, y: p[1] + 0.6, z }, { x: 0, y: -1, z: 0 }), 1.2, true, rapier.QueryFilterFlags.EXCLUDE_SENSORS);
          if (!down || Math.abs(0.6 - down.timeOfImpact) > FALLBACK_LEVEL) continue;
          const spot: Vec3 = [x, p[1] + 0.6 - down.timeOfImpact, z];
          if (this.isFree(spot, animals, leaving)) return spot;
        }
      }
    }
    // Every spot for metres around is taken: more than a full room can do. Body separation sorts it out.
    return points[0] ?? [0, 0, 0];
  }

  /** A person fits at `feet`: clear of walls, props, doors and parked vehicles, and of every body and animal by BALANCE.spawn.clearance. */
  isFree(feet: Vec3, animals: readonly PushBody[] = [], leaving?: ReadonlySet<string>): boolean {
    const [x, , z] = feet, y = feet[1] - HUMAN_FORM.centerToBase + PLAYER_SHAPE.skin;
    if (!formFitsAt(this.bodies.phys, HUMAN_FORM, x, y, z)) return false;
    pushBodyAt(HUMAN_FORM, x, y, z, this.me);
    this.me.radius += BALANCE.spawn.clearance;
    for (const a of animals) if (this.touches(a)) return false;
    for (const [id, b] of this.bodies.entries()) {
      if (leaving?.has(id)) continue;
      if (this.touches(pushBodyAt(b.form, b.state.x, b.state.y, b.state.z, this.other, b.state))) return false;
    }
    return true;
  }

  private touches(b: PushBody): boolean {
    const push = { x: 0, z: 0 };
    addPush(this.me, b, push);
    return push.x !== 0 || push.z !== 0;
  }
}
