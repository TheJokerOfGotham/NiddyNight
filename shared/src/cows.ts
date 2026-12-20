import { BALANCE } from "./constants/balance.js";

/** What a cow is doing (synced as a number; CowSystem decides, CowView draws). */
export const CowMode = {
  Stand: 0,
  /** Chewing the cud. */
  Chew: 1,
  /** Head down in the trough. */
  Eat: 2,
  Lie: 3,
  /** The hunter is close: head up, shifting from foot to foot, mooing. */
  Restless: 4,
} as const;
export type CowMode = (typeof CowMode)[keyof typeof CowMode];

export type CowCoat = "holstein" | "brown" | "black" | "cream" | "brownWhite";

export interface CowDef {
  /** Middle of the body. They never leave their stalls. Heading 0 faces -z (north), PI south: their colliders are plain boxes. */
  x: number;
  z: number;
  heading: 0 | typeof Math.PI;
  coat: CowCoat;
}

/**
 * The dairy barn's five cows; the other seven stalls stay empty. Keys in the room state's `cows`
 * map: `cow0`... Every cow is milked from its east side, where its stall has the room. Numbers: BALANCE.cow.
 */
export const COWS: readonly CowDef[] = [
  // Milking room, along the north wall.
  { x: 46.95, z: -76.3, heading: 0, coat: "holstein" },
  { x: 51.9, z: -76.3, heading: 0, coat: "brown" },
  // Main barn: under the loft, then the two sides of the big doorway.
  { x: 61.8, z: -78.25, heading: 0, coat: "cream" },
  { x: 57.4, z: -68.6, heading: Math.PI, coat: "black" },
  { x: 70.5, z: -68.6, heading: Math.PI, coat: "brownWhite" },
];

/** Measures of a cow, from the middle of its body (m). */
export const COW = {
  /** Muzzle and tail. */
  front: 1.15,
  back: 0.98,
  halfWidth: 0.36,
  /** Belly and back: what is in between is solid. */
  belly: 0.52,
  top: 1.42,
  /** The udder is this far behind the middle; the stool stands this far to the side of it. */
  udder: 0.5,
  stool: 0.74,
  /** Seat of the milking stool. */
  stoolHeight: 0.3,
} as const;

/** `forward` metres toward its nose. */
const along = (c: CowDef, forward: number) => c.z + (c.heading === 0 ? -forward : forward);

/** Where the milker's stool stands, and which way they face (across the cow, west). */
export function cowStool(c: CowDef): { x: number; z: number; yaw: number } {
  return { x: c.x + COW.stool, z: along(c, -COW.udder), yaw: Math.PI / 2 };
}

/** The middle of its trough (the hay goes in here), under its muzzle. */
export function cowTrough(c: CowDef): { x: number; z: number } {
  return { x: c.x + 0.15, z: along(c, COW.front + 0.12) };
}

/** What E does for someone standing at (x, z) beside the cows: the nearer of a cow to milk and a trough to fill, or null. */
export function cowInReach(x: number, z: number): { kind: "milk" | "feed"; index: number; distance: number } | null {
  let best: { kind: "milk" | "feed"; index: number; distance: number } | null = null;
  COWS.forEach((c, index) => {
    for (const [kind, at, reach] of [["milk", cowStool(c), BALANCE.milk.reach], ["feed", cowTrough(c), BALANCE.cow.feedReach]] as const) {
      const distance = Math.hypot(at.x - x, at.z - z);
      if (distance <= reach && (!best || distance < best.distance)) best = { kind, index, distance };
    }
  });
  return best;
}
