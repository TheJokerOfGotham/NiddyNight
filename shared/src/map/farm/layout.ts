import { rect } from "../geometry.js";

/**
 * Farm layout: coordinates that more than one area depends on.
 *
 *            north (-Z)
 *   ┌───────────────────────────────────────────────┐ z=-52
 *   │  CORNFIELD            │          SILO AREA     │
 *   │  x -46..-6            │          x 16..42      │
 *   │  z -48..-16           │          z -46..-22    │
 *   │        ▲ shaft B      │                        │
 *   │  ┌─CELLAR─┐ (underground)    BARN x 6..26      │
 *   │  │room1 room2│    YARD        z -16..4         │
 *   │  └▼ shaft A─┘   (spawn)                        │
 *   │       FARMHOUSE x -26..-8, z 4..16             │
 *   │       (shaft C: cellar stairs into kitchen)    │
 *   └───────────────────────────────────────────────┘ z=24
 *   x=-50                                         x=44
 */
export const BOUNDS = rect(-50, 44, -52, 24);

/** Thick terrain slab: top at 0, deep enough to contain the cellar. */
export const GROUND = { top: 0, bottom: -6 } as const;

export const CELLAR = {
  floorY: -2.8,
  floorBottom: -3.2,
  /** Ceiling slab under the surface (top at 0). 2.4 m headroom. */
  ceilingBottom: -0.4,
  room1: rect(-34, -27, -9, -3),
  room2: rect(-21, -16, -10, -3),
  /** room1 <-> room2 */
  corridor1: rect(-27, -21, -7, -5.6),
  /** room2 -> under the farmhouse -> shaft C */
  corridor3: rect(-17.4, -16, -3, 9.6),
  /** Open-air stairwell: yard (south end, z=4) down to room1. */
  shaftA: rect(-31, -29.5, -3, 4),
  /** Open-air stairwell: cornfield edge (north end, z=-16) down to room1. */
  shaftB: rect(-32, -30.6, -16, -9),
  /** Stairs from corridor3 up through the kitchen floor (top at the east end). */
  shaftC: rect(-16, -9.5, 8.2, 9.6),
} as const;

export const CELLAR_SPACES = [CELLAR.room1, CELLAR.room2, CELLAR.corridor1, CELLAR.corridor3];
export const CELLAR_SHAFTS = [CELLAR.shaftA, CELLAR.shaftB, CELLAR.shaftC];

export const HOUSE = {
  area: rect(-26, -8, 4, 16),
  floorY: 0.5,
  wallTop: 3.5,
  atticFloor: 3.7,
  roofRise: 3.0,
  /** Hole in the attic floor above the staircase. */
  stairHole: rect(-16.1, -9.8, 10.075, 11.05),
} as const;

export const BARN = {
  area: rect(6, 26, -16, 4),
  wallH: 5,
  roofRise: 4,
  loftY: 2.5,
  loft: rect(20.15, 25.85, -15.85, -4),
} as const;

export const CORNFIELD = {
  origin: { x: -46, z: -48 },
  cell: 2,
  cornHeight: 2.4,
} as const;

export const SILO_AREA = rect(16, 42, -46, -22);

/** Spawns in the open yard between house, barn and field. */
export const SPAWN_CENTER = { x: -1, z: -5 } as const;
