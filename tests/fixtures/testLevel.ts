/**
 * The Milestone-1 test field, kept as a small fixture for the physics unit
 * tests (walls, stairs, ramp, fence at known coordinates).
 */
import type { BoxShape, CylinderShape, MapDefinition, MapShape, Vec3 } from "@niddynight/shared";

const HALF = 40; // playable half-extent
const WALL_H = 4;

const crate = (x: number, z: number, s = 1.2, y = 0, rotY = 0): BoxShape => ({
  kind: "box",
  pos: [x, y + s / 2, z],
  size: [s, s, s],
  rot: [0, rotY, 0],
  color: 0x8a5a2b,
});

const hayBale = (x: number, z: number, rotY = 0): BoxShape => ({
  kind: "box",
  pos: [x, 0.5, z],
  size: [2, 1, 1.2],
  rot: [0, rotY, 0],
  color: 0xd9b44a,
});

const barrel = (x: number, z: number): CylinderShape => ({
  kind: "cylinder",
  pos: [x, 0.6, z],
  radius: 0.45,
  height: 1.2,
  segments: 10,
  color: 0x6b3f22,
});

const shapes: MapShape[] = [
  // Ground: thick box with its top at y = 0.
  { kind: "box", pos: [0, -5, 0], size: [HALF * 2 + 40, 10, HALF * 2 + 40], color: 0x2f4a2a },

  // Perimeter walls (keep players on the map; also a long collision surface to test sliding).
  { kind: "box", pos: [0, WALL_H / 2, -HALF], size: [HALF * 2, WALL_H, 1], color: 0x3b2f2a },
  { kind: "box", pos: [0, WALL_H / 2, HALF], size: [HALF * 2, WALL_H, 1], color: 0x3b2f2a },
  { kind: "box", pos: [-HALF, WALL_H / 2, 0], size: [1, WALL_H, HALF * 2], color: 0x3b2f2a },
  { kind: "box", pos: [HALF, WALL_H / 2, 0], size: [1, WALL_H, HALF * 2], color: 0x3b2f2a },

  // A free-standing wall directly north of spawn (collision test target).
  { kind: "box", pos: [0, 1.5, -10], size: [8, 3, 0.6], color: 0x7a3b2e },

  // Raised platform with a stair (step height 0.3 < maxStepHeight, so it is walkable).
  // Platform spans x 9..15, top at y = 1.0; three 0.25 m steps lead up from the west.
  // (0.25 m rises climb reliably with a 0.35 m autostep; 0.3 m rises were flaky in testing.)
  { kind: "box", pos: [12, 0.5, -8], size: [6, 1, 6], color: 0x5c5248 },
  { kind: "box", pos: [8.1, 0.125, -8], size: [1.8, 0.25, 3], color: 0x6e645a },
  { kind: "box", pos: [8.4, 0.25, -8], size: [1.2, 0.5, 3], color: 0x6e645a },
  { kind: "box", pos: [8.7, 0.375, -8], size: [0.6, 0.75, 3], color: 0x6e645a },

  // Ramp (0.3 rad, ~17 degrees) from the ground at z ~ -1 up to a platform top at y = 2.
  // Positive X rotation tips the +Z end down. Box centre sits 0.15 m below the top surface.
  { kind: "box", pos: [-12, 1, -10], size: [5, 2, 5], color: 0x5c5248 },
  { kind: "box", pos: [-12, 0.857, -4.31], size: [4, 0.3, 6.9], rot: [0.3, 0, 0], color: 0x7d6e5c },

  // Pillars and clutter.
  { kind: "box", pos: [6, 2, 6], size: [1, 4, 1], color: 0x4a4a52 },
  { kind: "box", pos: [-6, 2, 6], size: [1, 4, 1], color: 0x4a4a52 },
  crate(3, 10),
  crate(4.4, 10.2, 1.2, 0, 0.4),
  crate(3.6, 10.1, 1, 1.2, 0.8),
  crate(-15, 12, 1.5, 0, 0.2),
  hayBale(-4, 14),
  hayBale(-6.2, 14, 0.1),
  hayBale(-5.1, 15.5, 1.57),
  hayBale(18, 14, 0.6),
  barrel(9, 3),
  barrel(9.8, 3.6),
  barrel(-9, -1),
  barrel(16, -18),

  // Low fence line (0.9 m: too high to step, low enough to jump over).
  { kind: "box", pos: [0, 0.45, 22], size: [24, 0.9, 0.2], color: 0x9c7a54 },
];

export const TEST_LEVEL: MapDefinition = {
  name: "Test field",
  bounds: { minX: -HALF, maxX: HALF, minZ: -HALF, maxZ: HALF },
  shapes,
  lights: [],
  decor: { corn: [], cornHeight: 0, grassAreas: [], grassCount: 0, treeRing: { outer: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }, inner: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }, count: 0 }, dirtPaths: [], groundPatches: [], grassExclusions: [] },
  props: [],
  spawnPoints: [[0, 0, 3]] as Vec3[],
  roleSpawns: { hunter: [[0, 0, -5]], survivor: [[0, 0, 3]] },
  round: {
    objectives: [],
    prisons: [{ id: "cage", name: "cage", area: { minX: 30, maxX: 32, minZ: 30, maxZ: 32 }, lock: { stand: [29, 0, 31], point: [30, 1, 31] }, slots: [[31, 0, 31]], release: [28, 0, 31], lamp: [30, 1.4, 31] }],
    escapes: [{ id: "gate", name: "gate", zone: { minX: -32, maxX: -30, minZ: 30, maxZ: 32 }, hinges: [], axis: "z", leafLength: 1, openSide: 1, lamp: [-31, 2, 31], lever: { stand: [-29, 0, 33], point: [-29.5, 1, 33] } }],
  },
  interactives: { doors: [], lightGroups: [], switches: [], devices: [] },
  areas: [],
  killY: -20,
  propSlots: [],
  placementKeepOut: [],
  navLanes: [],
};
