import { box, cylinder } from "./builders.js";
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

export const bed = (): MapShape[] => [
  box(0, 0.25, 0, 1.5, 0.5, 2.1, C.plankDark),
  box(0, 0.6, 0.1, 1.4, 0.2, 1.9, C.bedding),
  box(0, 0.55, -1.0, 1.5, 1.1, 0.1, C.plankDark), // headboard
];

export const sofa = (): MapShape[] => [
  box(0, 0.25, 0, 2.2, 0.5, 0.9, C.fabric),
  box(0, 0.6, 0.35, 2.2, 0.7, 0.2, C.fabric), // back
  box(-1.0, 0.4, 0, 0.2, 0.8, 0.9, C.fabric),
  box(1.0, 0.4, 0, 0.2, 0.8, 0.9, C.fabric),
];

export const armchair = (): MapShape[] => [
  box(0, 0.25, 0, 0.9, 0.5, 0.9, C.fabricRed),
  box(0, 0.65, 0.35, 0.9, 0.8, 0.2, C.fabricRed),
];

export const table = (w = 1.4, d = 0.9, h = 0.78): MapShape[] => [
  box(0, h - 0.03, 0, w, 0.06, d, C.plank),
  box(-w / 2 + 0.06, (h - 0.06) / 2, -d / 2 + 0.06, 0.08, h - 0.06, 0.08, C.plankDark),
  box(w / 2 - 0.06, (h - 0.06) / 2, -d / 2 + 0.06, 0.08, h - 0.06, 0.08, C.plankDark),
  box(-w / 2 + 0.06, (h - 0.06) / 2, d / 2 - 0.06, 0.08, h - 0.06, 0.08, C.plankDark),
  box(w / 2 - 0.06, (h - 0.06) / 2, d / 2 - 0.06, 0.08, h - 0.06, 0.08, C.plankDark),
];

export const chair = (): MapShape[] => [
  box(0, 0.45, 0, 0.45, 0.06, 0.45, C.plank),
  box(0, 0.22, 0, 0.4, 0.42, 0.4, C.plankDark),
  box(0, 0.75, 0.2, 0.45, 0.6, 0.06, C.plank),
];

export const counter = (len: number): MapShape[] => [
  box(0, 0.45, 0, len, 0.9, 0.6, C.sidingDark),
  box(0, 0.92, 0, len + 0.04, 0.04, 0.64, C.trim),
];

export const fridge = (): MapShape[] => [box(0, 0.9, 0, 0.8, 1.8, 0.7, C.trim)];
export const stove = (): MapShape[] => [box(0, 0.45, 0, 0.8, 0.9, 0.65, C.metal), box(0, 0.93, 0.25, 0.8, 0.06, 0.1, C.dark)];

export const wardrobe = (): MapShape[] => [box(0, 1.0, 0, 1.2, 2.0, 0.6, C.plankDark)];
export const dresser = (): MapShape[] => [box(0, 0.45, 0, 1.1, 0.9, 0.5, C.plank)];
export const nightstand = (): MapShape[] => [box(0, 0.3, 0, 0.45, 0.6, 0.45, C.plank)];
export const bookshelf = (): MapShape[] => [box(0, 1.0, 0, 1.2, 2.0, 0.4, C.plankDark), box(0, 1.0, -0.15, 1.0, 1.7, 0.12, C.fabricRed, { collide: false })];

export const fireplace = (): MapShape[] => [
  box(0, 0.7, 0.1, 1.8, 1.4, 0.6, C.stone),
  box(0, 0.35, -0.15, 0.8, 0.5, 0.12, 0xff7a2a, { emissive: true, collide: false }), // embers
  box(0, 2.0, 0.25, 1.0, 1.2, 0.3, C.stone),
];

export const bathtub = (): MapShape[] => [box(0, 0.3, 0, 0.8, 0.6, 1.7, C.trim)];
export const toilet = (): MapShape[] => [box(0, 0.22, 0, 0.4, 0.44, 0.55, C.trim), box(0, 0.6, 0.25, 0.42, 0.4, 0.18, C.trim)];
export const sink = (): MapShape[] => [box(0, 0.4, 0, 0.6, 0.8, 0.45, C.trim)];

export const rug = (w: number, d: number, color: number): MapShape[] => [box(0, 0.01, 0, w, 0.02, d, color, { collide: false })];

/** Floor lamp: emissive shade (visual), thin collidable pole. */
export const floorLamp = (): MapShape[] => [
  cylinder(0, 0.75, 0, 0.05, 1.5, C.dark, { segments: 6 }),
  cylinder(0, 1.55, 0, 0.25, 0.3, C.lampWarm, { segments: 8, radiusTop: 0.15, emissive: true, collide: false }),
];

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
  return out;
};
export const hayBale = (): MapShape[] => [box(0, 0.5, 0, 1.8, 1.0, 1.0, C.hay)];
/** Wooden barrel with iron hoops. The hoops (r 0.42) are the outermost surface. */
export const barrel = (): MapShape[] => [
  cylinder(0, 0.6, 0, 0.4, 1.2, C.barrelWood, { segments: 10 }),
  cylinder(0, 0.2, 0, 0.42, 0.07, C.hoop, { segments: 10 }),
  cylinder(0, 0.6, 0, 0.42, 0.07, C.hoop, { segments: 10 }),
  cylinder(0, 1.0, 0, 0.42, 0.07, C.hoop, { segments: 10 }),
];
export const pallet = (): MapShape[] => [box(0, 0.08, 0, 1.2, 0.16, 1.0, C.plank)];

export const shelf = (len = 2): MapShape[] => [
  box(0, 1.0, 0, len, 2.0, 0.08, C.plankDark), // back
  box(0, 0.4, 0.25, len, 0.05, 0.5, C.plank),
  box(0, 1.1, 0.25, len, 0.05, 0.5, C.plank),
  box(0, 1.8, 0.25, len, 0.05, 0.5, C.plank),
  box(-len / 2, 1.0, 0.25, 0.06, 2.0, 0.5, C.plankDark),
  box(len / 2, 1.0, 0.25, 0.06, 2.0, 0.5, C.plankDark),
];

/** Boxy old tractor; wheels are cylinders turned on their side. */
export const tractor = (): MapShape[] => {
  const wheel = (x: number, z: number, r: number) =>
    cylinder(x, r, z, r, 0.35, C.dark, { segments: 10, rot: [0, 0, Math.PI / 2] });
  return [
    box(0, 1.0, -0.6, 1.0, 0.8, 2.2, C.tractor), // hood
    box(0, 1.6, 0.9, 1.2, 1.6, 1.0, C.tractor), // cab
    box(0, 2.45, 0.9, 1.3, 0.1, 1.1, C.dark),
    wheel(-0.85, 1.0, 0.75),
    wheel(0.85, 1.0, 0.75),
    wheel(-0.7, -1.3, 0.45),
    wheel(0.7, -1.3, 0.45),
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
export const tire = (): MapShape[] => [
  cylinder(0, 0.16, 0, 0.58, 0.32, C.dark, { segments: 12 }),
  cylinder(0, 0.325, 0, 0.32, 0.01, 0x141210, { segments: 12 }),
];

export const metalDrum = (): MapShape[] => [
  cylinder(0, 0.44, 0, 0.29, 0.88, C.drum, { segments: 10 }),
  cylinder(0, 0.3, 0, 0.3, 0.03, C.hoop, { segments: 10 }),
  cylinder(0, 0.6, 0, 0.3, 0.03, C.hoop, { segments: 10 }),
  cylinder(0, 0.885, 0, 0.26, 0.01, C.metal, { segments: 10 }),
];

/** Wheel at the front (-Z), handles toward +Z. */
export const wheelbarrow = (): MapShape[] => [
  box(0, 0.5, -0.05, 0.62, 0.26, 0.8, C.canGreen), // tray
  cylinder(0, 0.2, -0.55, 0.2, 0.08, C.dark, { segments: 10, rot: [0, 0, Math.PI / 2] }), // wheel
  box(-0.2, 0.18, 0.2, 0.04, 0.36, 0.04, C.hoop), // legs
  box(0.2, 0.18, 0.2, 0.04, 0.36, 0.04, C.hoop),
  box(-0.25, 0.48, 0.42, 0.04, 0.04, 0.6, C.plankDark), // handles
  box(0.25, 0.48, 0.42, 0.04, 0.04, 0.6, C.plankDark),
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
