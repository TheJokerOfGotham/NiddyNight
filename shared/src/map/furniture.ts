import { box, cylinder, skinned } from "./builders.js";
import type { MapShape } from "./types.js";

/** Shared palette: low-saturation night colours, with a few warm accents. */
export const C = {
  grass: 0x2f4a2a,
  earth: 0x4a3a2c,
  stone: 0x5d5a55,
  cellarFloor: 0x4b4640,
  plank: 0x7a5a3a,
  plankDark: 0x5a4028,
  siding: 0x8d7d6a,
  sidingDark: 0x6e6153,
  trim: 0xd8cfc0,
  roof: 0x3d3434,
  barnRed: 0x7e2f26,
  barnRoof: 0x4a3e3a,
  floorWood: 0x6b4c32,
  wallpaper: 0x8a7f6a,
  tile: 0x9aa3a6,
  fabric: 0x5b4a6e,
  fabricRed: 0x7a3a34,
  bedding: 0xb9b2a4,
  metal: 0x6c7378,
  rust: 0x7b4a2e,
  tractor: 0x8a3a24,
  hay: 0xc9a245,
  corn: 0x8c8a3a,
  fence: 0x8a6c4a,
  concrete: 0x77746e,
  silo: 0x8f9294,
  lampWarm: 0xffc46b,
  windowWarm: 0xffb85c,
  bulbCold: 0xd8e6ff,
  dark: 0x2a2624,
  barrelWood: 0x6e4a2c,
  hoop: 0x3b3936,
  terracotta: 0x9a5236,
  leaf: 0x3e6a34,
  burlap: 0x9a8462,
  drum: 0x4a6a86,
  canGreen: 0x4f6b4a,
  shade: 0xd9c9a0,
  twine: 0x6b5a3a,
} as const;

/*
 * Furniture kits. Each is built around a local origin on the floor (y = 0)
 * facing -Z, and positioned with place(kit, x, floorY, z, rotY).
 * Pieces may use a Z rotation, but not X (see place()).
 */

export const bed = (): MapShape[] => skinned("bed", [
  box(0, 0.25, 0, 1.5, 0.5, 2.1, C.plankDark),
  box(0, 0.6, 0.1, 1.4, 0.2, 1.9, C.bedding),
  box(0, 0.55, -1.0, 1.5, 1.1, 0.1, C.plankDark), // headboard
]);

export const sofa = (): MapShape[] => skinned("sofa", [
  box(0, 0.25, 0, 2.2, 0.5, 0.9, C.fabric),
  box(0, 0.6, 0.35, 2.2, 0.7, 0.2, C.fabric), // back
  box(-1.0, 0.4, 0, 0.2, 0.8, 0.9, C.fabric),
  box(1.0, 0.4, 0, 0.2, 0.8, 0.9, C.fabric),
]);

export const armchair = (): MapShape[] => skinned("armchair", [
  box(0, 0.25, 0, 0.9, 0.5, 0.9, C.fabricRed),
  box(0, 0.65, 0.35, 0.9, 0.8, 0.2, C.fabricRed),
]);

export const table = (w = 1.4, d = 0.9, h = 0.78): MapShape[] => skinned(`table_${Math.round(w * 100)}x${Math.round(d * 100)}x${Math.round(h * 100)}`, [
  box(0, h - 0.03, 0, w, 0.06, d, C.plank),
  box(-w / 2 + 0.06, (h - 0.06) / 2, -d / 2 + 0.06, 0.08, h - 0.06, 0.08, C.plankDark),
  box(w / 2 - 0.06, (h - 0.06) / 2, -d / 2 + 0.06, 0.08, h - 0.06, 0.08, C.plankDark),
  box(-w / 2 + 0.06, (h - 0.06) / 2, d / 2 - 0.06, 0.08, h - 0.06, 0.08, C.plankDark),
  box(w / 2 - 0.06, (h - 0.06) / 2, d / 2 - 0.06, 0.08, h - 0.06, 0.08, C.plankDark),
]);

export const chair = (): MapShape[] => [
  box(0, 0.45, 0, 0.45, 0.06, 0.45, C.plank),
  box(0, 0.22, 0, 0.4, 0.42, 0.4, C.plankDark),
  box(0, 0.75, 0.2, 0.45, 0.6, 0.06, C.plank),
];

export const counter = (len: number): MapShape[] => skinned(`counter_${Math.round(len * 100)}`, [
  box(0, 0.45, 0, len, 0.9, 0.6, C.sidingDark),
  box(0, 0.92, 0, len + 0.04, 0.04, 0.64, C.trim),
]);

export const fridge = (): MapShape[] => skinned("fridge", [box(0, 0.9, 0, 0.8, 1.8, 0.7, C.trim)]);
export const stove = (): MapShape[] => skinned("stove", [box(0, 0.45, 0, 0.8, 0.9, 0.65, C.metal), box(0, 0.93, 0.25, 0.8, 0.06, 0.1, C.dark)]);

export const wardrobe = (): MapShape[] => skinned("wardrobe", [box(0, 1.0, 0, 1.2, 2.0, 0.6, C.plankDark)]);
export const dresser = (): MapShape[] => skinned("dresser", [box(0, 0.45, 0, 1.1, 0.9, 0.5, C.plank)]);
export const nightstand = (): MapShape[] => skinned("nightstand", [box(0, 0.3, 0, 0.45, 0.6, 0.45, C.plank)]);
export const bookshelf = (): MapShape[] => skinned("bookshelf", [box(0, 1.0, 0, 1.2, 2.0, 0.4, C.plankDark), box(0, 1.0, -0.15, 1.0, 1.7, 0.12, C.fabricRed, { collide: false })]);

export const fireplace = (): MapShape[] => skinned("fireplace", [
  box(0, 0.7, 0.1, 1.8, 1.4, 0.6, C.stone),
  box(0, 0.35, -0.15, 0.8, 0.5, 0.12, 0xff7a2a, { emissive: true, collide: false }), // embers
  box(0, 2.0, 0.25, 1.0, 1.2, 0.3, C.stone),
]);

export const bathtub = (): MapShape[] => skinned("bathtub", [box(0, 0.3, 0, 0.8, 0.6, 1.7, C.trim)]);
export const toilet = (): MapShape[] => skinned("toilet", [box(0, 0.22, 0, 0.4, 0.44, 0.55, C.trim), box(0, 0.6, 0.25, 0.42, 0.4, 0.18, C.trim)]);
export const sink = (): MapShape[] => skinned("sink", [box(0, 0.4, 0, 0.6, 0.8, 0.45, C.trim)]);

export const rug = (w: number, d: number, color: number): MapShape[] => [box(0, 0.01, 0, w, 0.02, d, color, { collide: false })];

/** Floor lamp: emissive shade (visual), thin collidable pole. */
export const floorLamp = (): MapShape[] => skinned("floor_lamp", [
  cylinder(0, 0.75, 0, 0.05, 1.5, C.dark, { segments: 6 }),
  cylinder(0, 1.55, 0, 0.25, 0.3, C.lampWarm, { segments: 8, radiusTop: 0.15, emissive: true, collide: false }),
]);

/**
 * A slatted crate: a body inset 2 cm with corner posts and top/bottom rims at
 * the full size (same outer bounds as a plain cube, so collision is unchanged;
 * the trim is visual only).
 */
export const crate = (s = 1): MapShape[] => {
  const t = Math.min(0.08, s * 0.1), i = 0.02 * s;
  const out: MapShape[] = [box(0, s / 2, 0, s - i * 2, s - 0.002, s - i * 2, C.plank)];
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) out.push(box((x * (s - t)) / 2, s / 2, (z * (s - t)) / 2, t, s, t, C.plankDark, { collide: false }));
  for (const y of [t / 2, s - t / 2]) {
    out.push(box(0, y, (s - t) / 2, s - t * 2, t, t, C.plankDark, { collide: false }), box(0, y, -(s - t) / 2, s - t * 2, t, t, C.plankDark, { collide: false }));
    out.push(box((s - t) / 2, y, 0, t, t, s - t * 2, C.plankDark, { collide: false }), box(-(s - t) / 2, y, 0, t, t, s - t * 2, C.plankDark, { collide: false }));
  }
  return skinned("crate", out, s / 0.7);
};
export const hayBale = (): MapShape[] => skinned("hay_block", [box(0, 0.5, 0, 1.8, 1.0, 1.0, C.hay)]);
/** Wooden barrel with iron hoops. The hoops (r 0.42) are the outermost surface. */
export const barrel = (): MapShape[] => skinned("barrel", [
  cylinder(0, 0.6, 0, 0.4, 1.2, C.barrelWood, { segments: 10 }),
  cylinder(0, 0.2, 0, 0.42, 0.07, C.hoop, { segments: 10 }),
  cylinder(0, 0.6, 0, 0.42, 0.07, C.hoop, { segments: 10 }),
  cylinder(0, 1.0, 0, 0.42, 0.07, C.hoop, { segments: 10 }),
]);
export const pallet = (): MapShape[] => skinned("pallet_flat", [box(0, 0.08, 0, 1.2, 0.16, 1.0, C.plank)]);

export const shelf = (len = 2): MapShape[] => skinned(`shelf_${Math.round(len * 100)}`, [
  box(0, 1.0, 0, len, 2.0, 0.08, C.plankDark), // back
  box(0, 0.4, 0.25, len, 0.05, 0.5, C.plank),
  box(0, 1.1, 0.25, len, 0.05, 0.5, C.plank),
  box(0, 1.8, 0.25, len, 0.05, 0.5, C.plank),
  box(-len / 2, 1.0, 0.25, 0.06, 2.0, 0.5, C.plankDark),
  box(len / 2, 1.0, 0.25, 0.06, 2.0, 0.5, C.plankDark),
]);

/** Boxy old tractor; wheels are cylinders turned on their side. */
export const tractor = (): MapShape[] => {
  const wheel = (x: number, z: number, r: number) =>
    cylinder(x, r, z, r, 0.35, C.dark, { segments: 10, rot: [0, 0, Math.PI / 2] });
  return skinned("tractor_old", [
    box(0, 1.0, -0.6, 1.0, 0.8, 2.2, C.tractor), // hood
    box(0, 1.6, 0.9, 1.2, 1.6, 1.0, C.tractor), // cab
    box(0, 2.45, 0.9, 1.3, 0.1, 1.1, C.dark),
    wheel(-0.85, 1.0, 0.75),
    wheel(0.85, 1.0, 0.75),
    wheel(-0.7, -1.3, 0.45),
    wheel(0.7, -1.3, 0.45),
  ]);
};

/**
 * The drivable barn tractor (drawn as a moving object, not baked into the map): base at
 * y = 0, nose toward -z, about 2.1 x 3.5 m. An open cab (roof on four posts) so the
 * driver shows on the seat, big rear wheels under fenders, an exhaust stack and lamps.
 */
export const drivableTractor = (): MapShape[] => {
  const wheel = (x: number, y: number, z: number, r: number, w: number) => [
    cylinder(x, y, z, r, w, C.dark, { segments: 12, rot: [0, 0, Math.PI / 2] }),
    cylinder(x + Math.sign(x) * 0.01, y, z, r * 0.5, w + 0.02, 0xa8862e, { segments: 8, rot: [0, 0, Math.PI / 2] }), // hub
  ];
  return [
    box(0, 0.62, 0.05, 0.8, 0.32, 3.0, C.dark), // chassis
    box(0, 1.02, -0.85, 0.86, 0.72, 1.7, C.tractor), // engine hood
    box(0, 1.4, -0.85, 0.9, 0.06, 1.74, 0x6e2c1c), // hood top trim
    box(0, 0.98, -1.72, 0.76, 0.6, 0.06, 0x2d2a28), // grille
    box(-0.27, 1.12, -1.76, 0.14, 0.12, 0.04, C.lampWarm), // lamps
    box(0.27, 1.12, -1.76, 0.14, 0.12, 0.04, C.lampWarm),
    cylinder(0.3, 1.85, -1.25, 0.05, 1.0, C.dark, { segments: 6 }), // exhaust stack
    box(0, 0.98, 0.45, 1.0, 0.16, 1.15, C.tractor), // cab floor
    box(0, 1.08, 0.72, 0.5, 0.1, 0.46, 0x33302c), // seat
    box(0, 1.4, 0.98, 0.5, 0.56, 0.08, 0x33302c), // seat back
    box(0, 1.3, 0.15, 0.06, 0.5, 0.06, C.dark), // steering column
    cylinder(0, 1.58, 0.2, 0.19, 0.04, C.dark, { segments: 10, rot: [-0.9, 0, 0] }), // steering wheel
    box(-0.82, 1.55, 0.85, 0.42, 0.07, 1.35, C.tractor), // rear fenders
    box(0.82, 1.55, 0.85, 0.42, 0.07, 1.35, C.tractor),
    box(-0.55, 2.02, 0.1, 0.06, 1.95, 0.06, C.dark), // roof posts
    box(0.55, 2.02, 0.1, 0.06, 1.95, 0.06, C.dark),
    box(-0.55, 2.02, 1.3, 0.06, 1.95, 0.06, C.dark),
    box(0.55, 2.02, 1.3, 0.06, 1.95, 0.06, C.dark),
    box(0, 3.0, 0.7, 1.35, 0.08, 1.5, 0x6e2c1c), // roof
    ...wheel(-0.85, 0.75, 0.85, 0.75, 0.38),
    ...wheel(0.85, 0.75, 0.85, 0.75, 0.38),
    ...wheel(-0.68, 0.45, -1.3, 0.45, 0.26),
    ...wheel(0.68, 0.45, -1.3, 0.45, 0.26),
  ];
};

export const fenceSegment = (len: number): MapShape[] => {
  const posts: MapShape[] = [];
  const n = Math.max(1, Math.round(len / 2.5));
  for (let i = 0; i <= n; i++) posts.push(box(-len / 2 + (i * len) / n, 0.6, 0, 0.14, 1.2, 0.14, C.fence));
  return [...posts, box(0, 0.45, 0, len, 0.1, 0.06, C.fence), box(0, 0.95, 0, len, 0.1, 0.06, C.fence)];
};

/*
 * Small movable objects. Used as transformable props (shared/src/props/catalog.ts)
 * and free to be used as static scenery too. Same conventions as the kits above.
 */

/** Small square bale (the big 1.8 m bales stay static scenery). */
export const smallHayBale = (): MapShape[] => [
  box(0, 0.25, 0, 1.2, 0.5, 0.6, C.hay),
  box(-0.3, 0.2525, 0, 0.03, 0.505, 0.61, C.twine),
  box(0.3, 0.2525, 0, 0.03, 0.505, 0.61, C.twine),
];

export const flowerPot = (): MapShape[] => [
  cylinder(0, 0.15, 0, 0.14, 0.3, C.terracotta, { segments: 8, radiusTop: 0.18 }),
  cylinder(0, 0.4, 0, 0.19, 0.2, C.leaf, { segments: 7, radiusTop: 0.13 }),
  cylinder(0, 0.58, 0, 0.13, 0.16, C.leaf, { segments: 7, radiusTop: 0 }),
];

export const tableLamp = (): MapShape[] => [
  cylinder(0, 0.02, 0, 0.11, 0.04, C.dark, { segments: 8 }),
  cylinder(0, 0.2, 0, 0.02, 0.32, C.metal, { segments: 5 }),
  cylinder(0, 0.44, 0, 0.17, 0.2, C.shade, { segments: 8, radiusTop: 0.1 }),
];

export const bucket = (): MapShape[] => [
  cylinder(0, 0.15, 0, 0.13, 0.3, C.metal, { segments: 9, radiusTop: 0.16 }),
  cylinder(0, 0.29, 0, 0.17, 0.025, C.hoop, { segments: 9 }),
  box(0, 0.4, 0, 0.3, 0.02, 0.02, C.hoop), // handle bar
  box(-0.15, 0.35, 0, 0.02, 0.1, 0.02, C.hoop),
  box(0.15, 0.35, 0, 0.02, 0.1, 0.02, C.hoop),
];

/** Spout points toward -Z (the kit's front). */
export const wateringCan = (): MapShape[] => [
  cylinder(0, 0.14, 0.03, 0.13, 0.28, C.canGreen, { segments: 9 }),
  cylinder(0, 0.25, -0.18, 0.025, 0.3, C.canGreen, { segments: 5, rot: [-0.95, 0, 0] }),
  box(0, 0.32, 0.03, 0.03, 0.04, 0.24, C.canGreen), // handle
];

export const stool = (): MapShape[] => {
  const legs: MapShape[] = [0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2;
    return box(Math.sin(a) * 0.12, 0.215, Math.cos(a) * 0.12, 0.04, 0.43, 0.04, C.plankDark);
  });
  return [...legs, cylinder(0, 0.455, 0, 0.18, 0.05, C.plank, { segments: 10 })];
};

/** Tractor tyre lying flat; the dark disc on top reads as the hole. */
export const tire = (): MapShape[] => skinned("tire", [
  cylinder(0, 0.16, 0, 0.58, 0.32, C.dark, { segments: 12 }),
  cylinder(0, 0.325, 0, 0.32, 0.01, 0x141210, { segments: 12 }),
]);

export const metalDrum = (): MapShape[] => skinned("drum", [
  cylinder(0, 0.44, 0, 0.29, 0.88, C.drum, { segments: 10 }),
  cylinder(0, 0.3, 0, 0.3, 0.03, C.hoop, { segments: 10 }),
  cylinder(0, 0.6, 0, 0.3, 0.03, C.hoop, { segments: 10 }),
  cylinder(0, 0.885, 0, 0.26, 0.01, C.metal, { segments: 10 }),
]);

/** Wheel at the front (-Z), handles toward +Z. */
export const wheelbarrow = (): MapShape[] => [
  box(0, 0.5, -0.05, 0.62, 0.26, 0.8, C.canGreen), // tray
  box(0, 0.36, -0.4, 0.3, 0.04, 0.34, C.hoop), // fork down to the wheel
  box(-0.2, 0.18, 0.2, 0.04, 0.36, 0.04, C.hoop), // legs
  box(0.2, 0.18, 0.2, 0.04, 0.36, 0.04, C.hoop),
  box(-0.25, 0.48, 0.42, 0.04, 0.04, 0.6, C.plankDark), // handles
  box(0.25, 0.48, 0.42, 0.04, 0.04, 0.6, C.plankDark),
];
/** The wheelbarrow's wheel (an animated part: it turns as the barrow moves), axle along X at (0, 0.2, -0.55). */
export const wheelbarrowWheel = (): MapShape[] => [
  cylinder(0, 0.2, -0.55, 0.2, 0.08, C.dark, { segments: 10, rot: [0, 0, Math.PI / 2] }),
  box(0, 0.2, -0.55, 0.09, 0.36, 0.05, C.hoop), // spoke, so the turning reads
];

export const sack = (): MapShape[] => [
  cylinder(0, 0.24, 0, 0.24, 0.48, C.burlap, { segments: 8, radiusTop: 0.2 }),
  cylinder(0, 0.54, 0, 0.08, 0.12, C.burlap, { segments: 6, radiusTop: 0.12 }),
];

export const woodenBox = (): MapShape[] => [
  box(0, 0.2, 0, 0.6, 0.4, 0.45, C.plank),
  box(0, 0.42, 0, 0.62, 0.04, 0.47, C.plankDark), // lid
];

/*
 * Milestone 8 props (15 more types). Same conventions: base at y = 0, front -Z,
 * flat vertex colours; nothing below the base.
 */

/** Tall dairy churn with a lid and two handles. */
export const milkCan = (): MapShape[] => [
  cylinder(0, 0.25, 0, 0.17, 0.5, C.metal, { segments: 10 }),
  cylinder(0, 0.56, 0, 0.17, 0.12, C.metal, { segments: 10, radiusTop: 0.08 }),
  cylinder(0, 0.68, 0, 0.08, 0.12, C.metal, { segments: 8 }),
  cylinder(0, 0.755, 0, 0.1, 0.03, C.hoop, { segments: 8 }),
  box(-0.18, 0.52, 0, 0.03, 0.08, 0.1, C.hoop), box(0.18, 0.52, 0, 0.03, 0.08, 0.1, C.hoop),
];

export const pumpkin = (): MapShape[] => [
  cylinder(0, 0.17, 0, 0.26, 0.34, 0xb5651d, { segments: 9, radiusTop: 0.2 }),
  cylinder(0, 0.33, 0, 0.21, 0.04, 0xa05518, { segments: 9 }),
  cylinder(0, 0.4, 0, 0.03, 0.12, 0x4a5a2a, { segments: 5 }),
];

/** Wicker basket of apples. */
export const appleBasket = (): MapShape[] => [
  cylinder(0, 0.15, 0, 0.2, 0.3, C.burlap, { segments: 9, radiusTop: 0.25 }),
  cylinder(0, 0.32, 0, 0.21, 0.06, 0x8a2a1e, { segments: 8, radiusTop: 0.14 }),
  box(0, 0.46, 0, 0.42, 0.03, 0.03, C.plankDark),
  box(-0.21, 0.39, 0, 0.03, 0.14, 0.03, C.plankDark), box(0.21, 0.39, 0, 0.03, 0.14, 0.03, C.plankDark),
];

/** Unlit hurricane lantern (no light: purely a prop). */
export const oilLantern = (): MapShape[] => [
  cylinder(0, 0.04, 0, 0.1, 0.08, C.dark, { segments: 8 }),
  cylinder(0, 0.18, 0, 0.07, 0.2, 0x9aa39a, { segments: 8 }),
  cylinder(0, 0.31, 0, 0.09, 0.06, C.dark, { segments: 8, radiusTop: 0.04 }),
  box(0, 0.4, 0, 0.14, 0.02, 0.02, C.dark),
];

export const toolbox = (): MapShape[] => [
  box(0, 0.12, 0, 0.5, 0.24, 0.24, 0x8a2a22),
  box(-0.26, 0.17, 0, 0.02, 0.05, 0.08, C.dark), box(0.26, 0.17, 0, 0.02, 0.05, 0.08, C.dark), // latches
];
/** The toolbox lid and handle (an animated part: it rattles on its hinge at the back edge, y 0.24, z 0.12). */
export const toolboxLid = (): MapShape[] => [
  box(0, 0.255, 0, 0.5, 0.03, 0.25, 0x6e221c),
  box(0, 0.31, 0, 0.26, 0.03, 0.04, C.dark),
  box(-0.12, 0.285, 0, 0.03, 0.05, 0.03, C.dark), box(0.12, 0.285, 0, 0.03, 0.05, 0.03, C.dark),
];

/** Red jerry can; the spout cap points to -Z. */
export const gasCan = (): MapShape[] => [
  box(0, 0.22, 0, 0.18, 0.44, 0.34, 0x9a2620),
  box(0, 0.47, 0.06, 0.04, 0.05, 0.16, 0x7a1e1a),
  cylinder(0, 0.48, -0.13, 0.035, 0.08, C.dark, { segments: 6 }),
];

export const paintCan = (): MapShape[] => [
  cylinder(0, 0.11, 0, 0.12, 0.22, 0xc9c2b0, { segments: 10 }),
  cylinder(0, 0.225, 0, 0.12, 0.01, 0x3d5f7a, { segments: 10 }),
  cylinder(0, 0.08, 0, 0.122, 0.08, 0x3d5f7a, { segments: 10 }),
];

/** Sawn log end, bark ring and pale top. */
export const logStump = (): MapShape[] => [
  cylinder(0, 0.25, 0, 0.32, 0.5, C.plankDark, { segments: 9, radiusTop: 0.3 }),
  cylinder(0, 0.505, 0, 0.27, 0.01, 0xb89a6a, { segments: 9 }),
];

/** Small cask lying on a wooden cradle. */
export const keg = (): MapShape[] => [
  box(0, 0.08, 0, 0.5, 0.16, 0.62, C.plankDark),
  cylinder(0, 0.4, 0, 0.27, 0.7, C.barrelWood, { segments: 9, rot: [Math.PI / 2, 0, 0] }),
  cylinder(0, 0.4, -0.22, 0.285, 0.05, C.hoop, { segments: 9, rot: [Math.PI / 2, 0, 0] }),
  cylinder(0, 0.4, 0.22, 0.285, 0.05, C.hoop, { segments: 9, rot: [Math.PI / 2, 0, 0] }),
];

/** Upright gas cylinder with a valve guard. */
export const propaneTank = (): MapShape[] => [
  cylinder(0, 0.05, 0, 0.18, 0.1, C.dark, { segments: 10 }),
  cylinder(0, 0.45, 0, 0.19, 0.7, 0xd8d4c8, { segments: 10 }),
  cylinder(0, 0.85, 0, 0.19, 0.1, 0xd8d4c8, { segments: 10, radiusTop: 0.1 }),
  cylinder(0, 0.95, 0, 0.09, 0.1, C.metal, { segments: 8 }),
];

export const sawHorse = (): MapShape[] => [
  box(0, 0.72, 0, 1.1, 0.08, 0.1, C.plank),
  ...[-0.45, 0.45].flatMap((x) => [
    box(x, 0.35, -0.14, 0.06, 0.72, 0.06, C.plankDark, { rot: [0.35, 0, 0] }),
    box(x, 0.35, 0.14, 0.06, 0.72, 0.06, C.plankDark, { rot: [-0.35, 0, 0] }),
  ]),
];

/** Rough wooden bench. */
export const bench = (): MapShape[] => [
  box(0, 0.44, 0, 1.3, 0.06, 0.34, C.plank),
  box(-0.55, 0.2, 0, 0.08, 0.4, 0.3, C.plankDark), box(0.55, 0.2, 0, 0.08, 0.4, 0.3, C.plankDark),
  box(0, 0.16, 0, 1.0, 0.05, 0.05, C.plankDark),
];

/** Small wooden feed trough on legs. */
export const feedTrough = (): MapShape[] => [
  box(0, 0.42, 0, 1.2, 0.26, 0.45, C.plank),
  box(0, 0.54, 0, 1.12, 0.02, 0.37, 0x6b5a2a), // feed
  ...[[-0.5, -0.16], [0.5, -0.16], [-0.5, 0.16], [0.5, 0.16]].map(([x, z]) => box(x!, 0.15, z!, 0.06, 0.3, 0.06, C.plankDark)),
];

/** Blacksmith's anvil on a stump. */
export const anvil = (): MapShape[] => [
  cylinder(0, 0.3, 0, 0.24, 0.6, C.plankDark, { segments: 8 }),
  box(0, 0.65, 0, 0.18, 0.1, 0.24, C.dark),
  box(0, 0.76, 0.02, 0.2, 0.12, 0.44, C.dark),
  cylinder(0, 0.78, -0.28, 0.05, 0.14, C.dark, { segments: 5, rot: [Math.PI / 2, 0, 0], radiusTop: 0.01 }),
];

/** Rocking chair: seat, tall back, curved-looking rockers (two flat bars). */
export const rockingChair = (): MapShape[] => [
  box(0, 0.45, 0, 0.5, 0.05, 0.48, C.plank),
  box(0, 0.85, 0.24, 0.5, 0.75, 0.05, C.plank),
  ...[-0.23, 0.23].flatMap((x) => [
    box(x, 0.23, -0.18, 0.04, 0.44, 0.04, C.plankDark), box(x, 0.23, 0.2, 0.04, 0.44, 0.04, C.plankDark),
    box(x, 0.04, 0, 0.05, 0.05, 0.78, C.plankDark),
    box(x, 0.62, 0, 0.04, 0.04, 0.44, C.plankDark),
  ]),
];

// ---------------------------------------------------------------------------
// Prop variety: new props, and the animated parts some of them have (drawn as
// separate pieces that move about a pivot: see PropType.parts).
// ---------------------------------------------------------------------------

const STRAW = 0xb89a4a;
const BRASS = 0xb08d3a;
const PUMPKIN = 0xd2691e;

/** Scarecrow on a staked cross foot: pole, sack shirt, pumpkin head, hat. Arms are a part (they sway). */
export const scarecrow = (): MapShape[] => skinned("scarecrow", [
  box(0, 0.03, 0, 0.6, 0.06, 0.08, C.plankDark), box(0, 0.03, 0, 0.08, 0.06, 0.6, C.plankDark), // foot
  cylinder(0, 1.0, 0, 0.05, 1.9, C.plankDark, { segments: 6 }), // pole
  box(0, 1.33, 0, 0.46, 0.66, 0.26, C.fabricRed), // shirt
  box(0, 0.98, 0, 0.36, 0.1, 0.22, STRAW), // straw spilling from the hem
  box(0, 1.03, 0, 0.48, 0.05, 0.28, C.twine), // belt
  cylinder(0, 1.86, 0, 0.19, 0.32, PUMPKIN, { segments: 8 }), // head
  cylinder(0, 2.04, 0, 0.27, 0.03, C.dark, { segments: 8 }), // hat brim
  cylinder(0, 2.13, 0, 0.14, 0.16, C.dark, { segments: 8, radiusTop: 0.12 }), // hat crown
]);
/** Scarecrow arms: crossbar, sleeves and straw hands; pivot at the pole (0, 1.6, 0). */
export const scarecrowArms = (): MapShape[] => skinned("scarecrow.arms", [
  box(0, 1.6, 0, 1.06, 0.06, 0.06, C.plankDark),
  box(-0.36, 1.6, 0, 0.3, 0.15, 0.15, C.fabricRed), box(0.36, 1.6, 0, 0.3, 0.15, 0.15, C.fabricRed),
  box(-0.55, 1.6, 0, 0.08, 0.1, 0.1, STRAW), box(0.55, 1.6, 0, 0.08, 0.1, 0.1, STRAW),
]);

/** Small two-door cupboard on short feet. The body is open at the front (shelf inside); the doors are parts. */
export const cupboard = (): MapShape[] => [
  box(-0.335, 0.56, 0.02, 0.03, 1.0, 0.38, C.plank), box(0.335, 0.56, 0.02, 0.03, 1.0, 0.38, C.plank), // sides
  box(0, 1.075, 0.02, 0.72, 0.03, 0.42, C.plankDark), // top
  box(0, 0.075, 0.02, 0.64, 0.03, 0.38, C.plank), // bottom
  box(0, 0.56, 0.195, 0.64, 1.0, 0.03, C.plankDark), // back
  box(0, 0.58, 0.04, 0.64, 0.025, 0.3, C.plank), // shelf
  box(-0.1, 0.15, 0.04, 0.16, 0.12, 0.14, C.burlap), box(0.14, 0.66, 0.05, 0.12, 0.14, 0.12, C.terracotta), // jars and a sack inside
  ...[[-0.3, -0.13], [0.3, -0.13], [-0.3, 0.17], [0.3, 0.17]].map(([x, z]) => box(x!, 0.03, z!, 0.05, 0.06, 0.05, C.plankDark)), // feet
];
/** Left / right cupboard door: hinged at the outer edge, front face z = -0.18. */
export const cupboardDoor = (side: -1 | 1) => (): MapShape[] => [
  box(side * 0.17, 0.56, -0.175, 0.33, 0.96, 0.025, C.plankDark),
  box(side * 0.17, 0.56, -0.19, 0.27, 0.86, 0.01, C.plank), // panel
  box(side * 0.03, 0.6, -0.2, 0.025, 0.06, 0.02, BRASS), // knob
];

/** Rocking horse: body on legs, standing on two curved rockers. Rocks about X (front/back). */
export const rockingHorse = (): MapShape[] => [
  ...[-0.14, 0.14].flatMap((x) => [
    box(x, 0.06, 0, 0.04, 0.05, 0.56, C.plankDark),
    box(x, 0.085, -0.38, 0.04, 0.05, 0.22, C.plankDark, { rot: [0.35, 0, 0] }),
    box(x, 0.085, 0.38, 0.04, 0.05, 0.22, C.plankDark, { rot: [-0.35, 0, 0] }),
  ]),
  ...[[-0.1, -0.2], [0.1, -0.2], [-0.1, 0.2], [0.1, 0.2]].map(([x, z]) => box(x!, 0.3, z!, 0.05, 0.42, 0.05, 0xd8cfc0)), // legs
  box(0, 0.58, 0, 0.22, 0.2, 0.6, 0xd8cfc0), // body
  box(0, 0.7, 0.02, 0.24, 0.04, 0.24, C.fabricRed), // saddle
  box(0, 0.8, -0.3, 0.14, 0.32, 0.12, 0xd8cfc0, { rot: [-0.4, 0, 0] }), // neck
  box(0, 0.95, -0.4, 0.13, 0.14, 0.24, 0xd8cfc0), // head
  box(0, 0.92, -0.25, 0.04, 0.26, 0.1, C.dark, { rot: [-0.4, 0, 0] }), // mane
  box(0, 0.58, 0.33, 0.06, 0.22, 0.05, C.dark, { rot: [0.5, 0, 0] }), // tail
  box(0, 0.62, -0.18, 0.26, 0.03, 0.03, C.dark), // handles
];

/** Wooden A-frame stepladder: front rails with four steps, splayed back legs, a cap on top. */
export const stepLadder = (): MapShape[] => [
  ...[-0.22, 0.22].flatMap((x) => [
    box(x, 0.87, -0.12, 0.05, 1.72, 0.06, C.plank, { rot: [0.16, 0, 0] }), // front rail
    box(x * 0.9, 0.84, 0.16, 0.05, 1.66, 0.05, C.plankDark, { rot: [-0.18, 0, 0] }), // back leg
  ]),
  ...[0.35, 0.7, 1.05, 1.4].map((y) => box(0, y, -0.12 - (0.85 - y) * 0.16, 0.44, 0.04, 0.13, C.plank)), // steps
  box(0, 1.73, 0.02, 0.5, 0.05, 0.22, C.plankDark), // cap
  box(0, 0.6, 0.03, 0.36, 0.02, 0.02, C.twine), // spreader cord
];

/** Grandfather clock: plinth, trunk with a dark window, hood with the dial. The pendulum is a part. */
export const grandfatherClock = (): MapShape[] => [
  box(0, 0.15, 0, 0.54, 0.3, 0.34, C.plankDark), // plinth
  box(0, 0.85, 0, 0.42, 1.1, 0.28, C.barrelWood), // trunk
  box(0, 0.86, -0.141, 0.26, 0.8, 0.005, C.dark), // window
  box(0, 1.65, 0, 0.5, 0.5, 0.34, C.plankDark), // hood
  cylinder(0, 1.65, -0.17, 0.16, 0.02, C.trim, { segments: 12, rot: [Math.PI / 2, 0, 0] }), // dial
  box(0, 1.7, -0.183, 0.015, 0.12, 0.006, C.dark), box(0.04, 1.64, -0.183, 0.09, 0.012, 0.006, C.dark), // hands
  box(0, 1.94, 0, 0.56, 0.08, 0.38, C.plankDark), // crown
];
/** Pendulum (rod and brass bob) in front of the trunk window; pivot (0, 1.3, -0.15). */
export const clockPendulum = (): MapShape[] => [
  box(0, 0.99, -0.15, 0.015, 0.62, 0.01, BRASS),
  cylinder(0, 0.66, -0.15, 0.07, 0.015, BRASS, { segments: 10, rot: [Math.PI / 2, 0, 0] }),
];

/** Birdhouse on a post with a cross foot: little house, pitched roof, round entrance and a perch. */
export const birdhouse = (): MapShape[] => [
  box(0, 0.03, 0, 0.5, 0.06, 0.08, C.plankDark), box(0, 0.03, 0, 0.08, 0.06, 0.5, C.plankDark),
  box(0, 0.72, 0, 0.07, 1.32, 0.07, C.plankDark), // post
  box(0, 1.5, 0, 0.26, 0.24, 0.24, 0x8a6c4a), // house
  box(-0.08, 1.67, 0, 0.2, 0.03, 0.3, C.barnRed, { rot: [0, 0, 0.6] }), box(0.08, 1.67, 0, 0.2, 0.03, 0.3, C.barnRed, { rot: [0, 0, -0.6] }), // roof
  cylinder(0, 1.53, -0.12, 0.045, 0.01, C.dark, { segments: 8, rot: [Math.PI / 2, 0, 0] }), // entrance
  box(0, 1.44, -0.15, 0.015, 0.015, 0.07, C.plankDark), // perch
];

/** Round hay bale standing on end, with twine rings. Rolls when it tips onto its round side. */
export const roundBale = (): MapShape[] => [
  cylinder(0, 0.45, 0, 0.6, 0.9, C.hay, { segments: 12 }),
  cylinder(0, 0.25, 0, 0.605, 0.025, C.twine, { segments: 12 }),
  cylinder(0, 0.65, 0, 0.605, 0.025, C.twine, { segments: 12 }),
  cylinder(0, 0.905, 0, 0.45, 0.01, 0xb08a3a, { segments: 12 }),
];

/*
 * Dairy barn props. Same conventions: base at y = 0, front -Z, flat vertex
 * colours; nothing below the base.
 */

/** Low three-legged milking stool. */
export const milkingStool = (): MapShape[] => [
  ...[0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    return box(Math.sin(a) * 0.1, 0.13, Math.cos(a) * 0.1, 0.035, 0.26, 0.035, C.plankDark);
  }),
  cylinder(0, 0.28, 0, 0.15, 0.04, C.plank, { segments: 9 }),
];

/** Galvanised milk crate with a few bottles in it. */
export const milkCrate = (): MapShape[] => [
  box(0, 0.02, 0, 0.42, 0.04, 0.42, C.metal),
  box(0, 0.15, -0.2, 0.42, 0.26, 0.02, C.metal), box(0, 0.15, 0.2, 0.42, 0.26, 0.02, C.metal),
  box(-0.2, 0.15, 0, 0.02, 0.26, 0.38, C.metal), box(0.2, 0.15, 0, 0.02, 0.26, 0.38, C.metal),
  ...[[-0.1, -0.1], [0.1, -0.1], [-0.1, 0.1]].map(([x, z]) => cylinder(x!, 0.15, z!, 0.045, 0.26, 0xe8e4da, { segments: 6 })),
];

/** Coiled rubber hose lying flat; the dark disc reads as the middle of the coil. */
export const hoseCoil = (): MapShape[] => [
  cylinder(0, 0.07, 0, 0.32, 0.14, 0x2f4a33, { segments: 12 }),
  cylinder(0, 0.141, 0, 0.16, 0.002, C.dark, { segments: 10 }),
  box(0.25, 0.04, -0.3, 0.06, 0.06, 0.18, 0x2f4a33),
  box(0.25, 0.05, -0.36, 0.07, 0.07, 0.05, 0xb08a3a), // brass nozzle
];

/** Shallow galvanised wash basin with a rim and some dirty water. */
export const washBasin = (): MapShape[] => [
  cylinder(0, 0.11, 0, 0.32, 0.22, 0x8e9496, { segments: 12, radiusTop: 0.38 }),
  cylinder(0, 0.22, 0, 0.4, 0.025, C.hoop, { segments: 12 }),
  cylinder(0, 0.18, 0, 0.35, 0.005, 0x4c5a5e, { segments: 12 }),
];

/** Wooden shipping pallet: top deck boards over three runners. */
export const woodenPallet = (): MapShape[] => [
  ...[-0.45, -0.15, 0.15, 0.45].map((x) => box(x, 0.135, 0, 0.22, 0.03, 1.0, C.plank)),
  ...[-0.4, 0, 0.4].map((z) => box(0, 0.06, z, 1.2, 0.12, 0.1, C.plankDark)),
];

/** A suspiciously oversized rubber boot (toe toward -Z). */
export const rubberBoot = (): MapShape[] => [
  box(0, 0.04, -0.08, 0.3, 0.08, 0.6, C.dark), // sole
  box(0, 0.16, -0.16, 0.28, 0.18, 0.42, 0x2e3a2c), // foot
  box(0, 0.48, 0.06, 0.28, 0.66, 0.32, 0x2e3a2c), // shaft
  box(0, 0.8, 0.06, 0.3, 0.04, 0.34, 0x3d4a3a), // top band
];
