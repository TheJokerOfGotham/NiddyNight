import { rect } from "../geometry.js";

/**
 * Farm layout: coordinates that more than one area depends on.
 * Milestone 8 expanded the farm north (cornfield, orchard) and east (pasture).
 *
 *                               north (-Z)
 *   ┌────────────────────────────────────────────────────────────────────┐ z=-84
 *   │ NORTH CORNFIELD     │ ORCHARD  x -4..42        │ EAST PASTURE       │
 *   │ x -46..-6           │ z -84..-48  (press shed, │ x 44..88           │
 *   │ z -80..-48          │  pickers' hut, north gate)│ dairy barn (north),│
 *   │                     │                          │ machine shed,      │
 *   ├─────────────────────┼──────────────────────────┤ water tower,       │
 *   │ CORNFIELD (south)   │ SILO AREA x 16..42       │ STABLE x 52..70    │
 *   │ x -46..-6 z -48..-16│ z -46..-22               │  z -8..8           │
 *   │  ┌─CELLAR─┐ (underground)    BARN x 6..26      │ chicken coop,      │
 *   │  └▼──────┘     YARD        z -16..4           │ east gate (x=88)   │
 *   │       FARMHOUSE x -26..-8, z 4..16             │                    │
 *   └────────────────────────────────────────────────┴────────────────────┘ z=24
 *   x=-50                                         x=44                 x=88
 */
export const BOUNDS = rect(-50, 88, -84, 24);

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
  /** Milestone 8: the field now runs from z -80 (north) to -16. */
  origin: { x: -46, z: -80 },
  cell: 2,
  cornHeight: 2.4,
  /** Metres the corn's top rises per metre in from its edge. */
  cornSlope: 0.5,
} as const;

export const SILO_AREA = rect(16, 42, -46, -22);

/** Milestone 8 areas. */
export const NORTH_CORN = rect(-46, -6, -80, -48);
export const ORCHARD = rect(-4, 42, -84, -48);
export const PASTURE = rect(44, 88, -84, 24);
export const STABLE = {
  area: rect(52, 70, -8, 8),
  wallH: 4.5,
  roofRise: 3.2,
  loftY: 2.4,
  /** Tack-room loft over the east end, reached by a ladder-steep stair along the north wall. */
  loft: rect(64.15, 69.85, -7.85, 2),
} as const;
export const MACHINE_SHED = rect(60, 76, -54, -44);

/** Spawns in the open yard between house, barn and field. */
export const SPAWN_CENTER = { x: -1, z: -5 } as const;

/**
 * Abandoned dairy barn, north of the machine shed in the east pasture: a main
 * barn with a hayloft, a milking room to the west and a feed room (with a
 * storage platform) to the east, a muddy yard and a cattle pen to the south.
 */
export const DAIRY = {
  barn: rect(56, 76, -80, -67),
  wallH: 5,
  roofRise: 4,
  loftY: 2.6,
  /** Hayloft over the north end; reached by stairs along the east wall. */
  loft: rect(56.15, 75.85, -79.85, -75.5),
  milking: rect(46, 56, -78, -68),
  milkingH: 3.2,
  feed: rect(76, 84, -79, -68),
  feedH: 3.4,
  platformY: 1.6,
  /** Storage platform along the feed room's north wall; stairs along its east wall. */
  platform: rect(76.15, 83.85, -78.85, -76.9),
  /** Muddy yard in front of the big doors. */
  yard: rect(57, 75, -66.8, -59),
} as const;
