import { box, cylinder } from "./builders.js";
import { C } from "./furniture.js";
import type { MapShape } from "./types.js";

const PAINT = 0x3e5560;
/** A door from another truck, and the grey filler nobody painted over. */
const ODD_DOOR = 0x6b6a45;
const PRIMER = 0x6a6864;
const metal = { detail: "metal" };

/** A tyre on a rusty rim, centred on the origin (its own mesh, so it can spin and wobble). */
const wheel = (r: number, rim: number): MapShape[] => [
  cylinder(0, 0, 0, r, 0.26, C.dark, { segments: 11, rot: [0, 0, Math.PI / 2] }),
  cylinder(0, 0, 0, r * 0.55, 0.29, rim, { segments: 7, rot: [0, 0, Math.PI / 2], ...metal }),
  box(0, r * 0.3, 0, 0.31, 0.09, 0.09, C.dark), // a wheel nut, so the turning shows
];

/**
 * The broken pickup, in the parts the client animates: base at y = 0, nose toward -z, about
 * 1.9 x 4.6 m. Rust, filler, one odd door, one headlamp hanging out, no windscreen, a bumper
 * on one bolt and four wheels that don't match. Drawing only: what it collides with is TRUCK.boxes.
 */
export const brokenTruck = () => ({
  body: [
    box(0, 0.42, 0, 1.0, 0.16, 4.2, C.dark), // chassis
    // Nose: an open engine bay (the hood is its own part) between two wings.
    box(-0.8, 0.82, -1.68, 0.3, 0.5, 1.24, PAINT, metal),
    box(0.8, 0.82, -1.68, 0.3, 0.5, 1.24, C.rust, metal),
    box(0, 0.78, -2.24, 1.36, 0.5, 0.1, 0x2d2a28), // grille
    box(-0.3, 0.8, -2.3, 0.05, 0.42, 0.04, C.metal), box(0, 0.8, -2.3, 0.05, 0.42, 0.04, C.metal), box(0.3, 0.74, -2.31, 0.05, 0.42, 0.04, C.metal, { rot: [0, 0, 0.35] }),
    box(-0.05, 0.78, -1.6, 0.7, 0.4, 0.8, C.metal), // engine block
    cylinder(0.12, 1.02, -1.55, 0.17, 0.14, C.rust, { segments: 8, ...metal }),
    box(-0.74, 0.88, -2.29, 0.28, 0.24, 0.06, C.dark), // the lamp that works (see `lamp`)
    box(0.74, 0.88, -2.28, 0.26, 0.22, 0.06, C.dark), // the socket of the one that doesn't
    cylinder(0.78, 0.58, -2.38, 0.1, 0.08, C.metal, { segments: 8, rot: [1.2, 0, 0.5] }), // dangling
    box(0.72, 0.74, -2.34, 0.03, 0.2, 0.03, C.dark, { rot: [0.3, 0, 0.2] }), // by its wire
    box(0.02, 0.46, -2.4, 1.9, 0.16, 0.1, C.metal, { rot: [0, 0, -0.1] }), // bumper on one bolt
    // Cab: doors, pillars and a dented roof. No glass left.
    box(0, 0.58, -0.35, 1.7, 0.14, 1.5, C.dark), // floor
    box(0, 0.95, -1.04, 1.8, 0.4, 0.1, PAINT, metal), // dashboard wall
    box(-0.9, 0.82, -0.35, 0.1, 0.58, 1.46, ODD_DOOR, metal),
    box(0.9, 0.82, -0.35, 0.1, 0.58, 1.46, PAINT, metal),
    box(0.955, 0.75, -0.2, 0.02, 0.3, 0.6, PRIMER, { detail: "flat" }),
    box(-0.96, 1.0, -0.02, 0.03, 0.04, 0.2, C.metal), box(0.96, 1.0, -0.02, 0.03, 0.04, 0.2, C.metal), // handles
    box(-0.86, 1.52, -1.0, 0.08, 1.0, 0.08, PAINT, metal), box(0.86, 1.52, -1.0, 0.08, 1.0, 0.08, PAINT, metal),
    box(-0.86, 1.52, 0.36, 0.08, 1.0, 0.08, PAINT, metal), box(0.86, 1.52, 0.36, 0.08, 1.0, 0.08, PAINT, metal),
    box(0, 0.95, 0.4, 1.8, 0.82, 0.08, PAINT, metal), // back wall
    box(0, 2.04, -0.32, 1.86, 0.08, 1.5, PAINT, { rot: [0, 0, 0.025], ...metal }),
    box(0.35, 2.09, -0.1, 0.7, 0.03, 0.7, C.rust, { rot: [0, 0.3, 0.025], ...metal }),
    box(0, 0.7, -0.02, 1.5, 0.14, 0.56, 0x4a3a2e), box(0, 1.02, 0.28, 1.5, 0.56, 0.12, 0x4a3a2e), // bench seat
    box(0.4, 1.06, 0.2, 0.28, 0.2, 0.06, C.burlap, { rot: [0, 0, 0.4] }), // stuffing coming out
    box(-0.36, 1.12, -0.86, 0.05, 0.05, 0.34, C.dark), // steering column
    cylinder(-0.36, 1.2, -0.68, 0.2, 0.04, C.dark, { segments: 10, rot: [-0.9, 0, 0] }),
    // Bed: plank floor, sides (one patched with a board), no tailgate, a load nobody collected.
    box(0, 0.72, 1.36, 1.76, 0.1, 1.84, C.plankDark),
    box(-0.9, 0.86, 1.36, 0.1, 0.5, 1.86, PAINT, metal),
    box(0.9, 0.86, 0.95, 0.1, 0.5, 1.04, PAINT, metal),
    box(0.92, 0.84, 1.88, 0.06, 0.34, 0.95, C.plank, { rot: [0.07, 0, 0] }),
    box(-0.955, 0.8, 1.7, 0.02, 0.36, 0.7, C.rust, metal),
    box(0.1, 0.66, 2.28, 1.5, 0.08, 0.1, C.rust, { rot: [0, 0, 0.06], ...metal }),
    box(-0.4, 0.95, 1.5, 0.8, 0.36, 0.5, C.hay, { rot: [0, 0.35, 0] }),
    cylinder(0.45, 0.91, 1.1, 0.28, 0.2, C.dark, { segments: 10 }), // a spare, flat
    box(-0.72, 0.9, 2.31, 0.14, 0.14, 0.04, 0x7a2a22), // the one tail lamp
    cylinder(0.55, 0.32, 2.05, 0.06, 0.8, C.rust, { segments: 6, rot: [1.4, 0, 0], ...metal }), // sagging exhaust
  ] as MapShape[],
  /** Hood, hinged at its rear edge (origin on the hinge). */
  hood: [
    box(0, 0.02, -0.6, 1.36, 0.05, 1.2, PAINT, metal),
    box(-0.3, 0.05, -0.75, 0.5, 0.02, 0.5, C.rust, { rot: [0, 0.4, 0], ...metal }),
  ] as MapShape[],
  hoodHinge: [0, 1.07, -1.04] as [number, number, number],
  wheels: [
    { at: [-0.86, 0.42, -1.45] as [number, number, number], r: 0.42, lean: 0.1, shapes: wheel(0.42, C.rust) },
    { at: [0.86, 0.4, -1.45] as [number, number, number], r: 0.4, lean: -0.16, shapes: wheel(0.4, 0xa8862e) },
    { at: [-0.86, 0.42, 1.4] as [number, number, number], r: 0.42, lean: -0.05, shapes: wheel(0.42, C.metal) },
    { at: [0.86, 0.36, 1.4] as [number, number, number], r: 0.36, lean: 0.12, shapes: wheel(0.36, C.plank) },
  ],
  /** The one headlamp that works (the view draws it, lit while the engine runs). */
  lamp: [-0.74, 0.88, -2.335] as [number, number, number],
  /** Where smoke comes from: the engine bay and the end of the exhaust. */
  engine: [0, 1.1, -1.6] as [number, number, number],
  exhaust: [0.55, 0.4, 2.5] as [number, number, number],
});
