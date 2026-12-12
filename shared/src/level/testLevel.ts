/**
 * Milestone-1 test environment. A single data description consumed by both
 * the client (to build meshes) and the server/client physics (to build colliders),
 * so the visuals and the collision geometry can never drift apart.
 *
 * Coordinates: metres, +Y up. `pos` is the shape centre.
 */
export type Vec3 = readonly [number, number, number];

export interface BoxShape {
  kind: "box";
  pos: Vec3;
  /** Full extents (width, height, depth). */
  size: Vec3;
  /** Euler rotation in radians, XYZ order (matches Three.js default). */
  rot?: Vec3;
  color: number;
}

export interface CylinderShape {
  kind: "cylinder";
  pos: Vec3;
  radius: number;
  height: number;
  color: number;
}

export type LevelShape = BoxShape | CylinderShape;

export interface LevelDefinition {
  groundSize: number;
  groundColor: number;
  shapes: LevelShape[];
  /** Feet positions on the ground; capsule centre is offset upward at spawn. */
  spawnPoints: Vec3[];
}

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
  color: 0x6b3f22,
});

const shapes: LevelShape[] = [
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

export const TEST_LEVEL: LevelDefinition = {
  groundSize: HALF * 2 + 40,
  groundColor: 0x2f4a2a,
  shapes,
  spawnPoints: [
    [0, 0, 3],
    [2.6, 0, 1.5],
    [2.6, 0, -1.5],
    [0, 0, -3],
    [-2.6, 0, -1.5],
    [-2.6, 0, 1.5],
  ],
};

/** Euler (XYZ order) to quaternion, identical to THREE.Quaternion.setFromEuler. */
export function eulerToQuat(rot: Vec3 | undefined): { x: number; y: number; z: number; w: number } {
  if (!rot) return { x: 0, y: 0, z: 0, w: 1 };
  const [x, y, z] = rot;
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return {
    x: s1 * c2 * c3 + c1 * s2 * s3,
    y: c1 * s2 * c3 - s1 * c2 * s3,
    z: c1 * c2 * s3 + s1 * s2 * c3,
    w: c1 * c2 * c3 - s1 * s2 * s3,
  };
}
