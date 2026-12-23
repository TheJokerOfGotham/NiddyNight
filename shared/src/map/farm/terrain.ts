import { block, box, place, slab, stairs } from "../builders.js";
import { C, crate, shelf } from "../furniture.js";
import type { MapLight, MapShape, Rect } from "../types.js";
import { BOUNDS, CELLAR, CELLAR_SHAFTS, CELLAR_SPACES, GROUND } from "./layout.js";

/**
 * Terrain and root cellar.
 *
 * The ground is a thick slab with the cellar spaces carved out of it, so the
 * cellar's walls are simply the faces of the surrounding ground blocks: no
 * separate wall geometry that could leave gaps. Rooms and corridors get a
 * thin ceiling slab whose top is the yard surface; the three stairwells are
 * open from the surface down.
 */
export function buildTerrain(): MapShape[] {
  const carves = [...CELLAR_SPACES, ...CELLAR_SHAFTS];
  const groundExtra = { topColor: C.grass, surface: "ground" as const };
  const out: MapShape[] = slab(BOUNDS, GROUND.bottom, GROUND.top, C.earth, carves, groundExtra);

  // Visual-only ground beyond the boundary so the horizon isn't a cliff.
  const far = 40;
  const b = BOUNDS;
  const ring: Rect[] = [
    { minX: b.minX - far, maxX: b.maxX + far, minZ: b.minZ - far, maxZ: b.minZ },
    { minX: b.minX - far, maxX: b.maxX + far, minZ: b.maxZ, maxZ: b.maxZ + far },
    { minX: b.minX - far, maxX: b.minX, minZ: b.minZ, maxZ: b.maxZ },
    { minX: b.maxX, maxX: b.maxX + far, minZ: b.minZ, maxZ: b.maxZ },
  ];
  for (const r of ring) out.push(block(r.minX, -1, r.minZ, r.maxX, 0, r.maxZ, C.earth, { ...groundExtra, collide: false }));

  // Invisible boundary walls (the visible fence is decorative). Higher than a prop can get: their
  // jumps take them onto the roofs, and from the dairy barn's over an 8 m wall.
  const H = 24, T = 1;
  out.push(
    block(b.minX - T, 0, b.minZ - T, b.maxX + T, H, b.minZ, 0, { visible: false }),
    block(b.minX - T, 0, b.maxZ, b.maxX + T, H, b.maxZ + T, 0, { visible: false }),
    block(b.minX - T, 0, b.minZ, b.minX, H, b.maxZ, 0, { visible: false }),
    block(b.maxX, 0, b.minZ, b.maxX + T, H, b.maxZ, 0, { visible: false }),
  );
  return out;
}

export function buildCellar(): { shapes: MapShape[]; lights: MapLight[] } {
  const { floorY, floorBottom, ceilingBottom } = CELLAR;
  const out: MapShape[] = [];

  for (const r of [...CELLAR_SPACES, ...CELLAR_SHAFTS]) {
    out.push(block(r.minX, floorBottom, r.minZ, r.maxX, floorY, r.maxZ, C.cellarFloor));
  }
  for (const r of CELLAR_SPACES) {
    // Ceiling: wood planks below, grass on top (it is the yard surface).
    out.push(block(r.minX, ceilingBottom, r.minZ, r.maxX, 0, r.maxZ, C.plankDark, { topColor: C.grass, surface: "ground" }));
  }

  // Stairs. ~0.23 m rises; see tests/physics-sanity.ts for the climbable envelope.
  const A = CELLAR.shaftA, B = CELLAR.shaftB, Cc = CELLAR.shaftC;
  out.push(...stairs("z", A.minZ + 0.4, A.maxZ, [A.minX, A.maxX], floorY, 0, 12, C.stone));
  out.push(...stairs("z", B.maxZ - 0.4, B.minZ, [B.minX, B.maxX], floorY, 0, 12, C.stone));
  out.push(...stairs("x", Cc.minX + 0.4, Cc.maxX, [Cc.minZ, Cc.maxZ], floorY, 0.5, 14, C.plank));

  // Surface railings around the open stairwells A and B (entry ends left open).
  const rail = (minX: number, minZ: number, maxX: number, maxZ: number) => block(minX, 0, minZ, maxX, 1.0, maxZ, C.fence);
  out.push(
    rail(A.minX - 0.1, A.minZ, A.minX, A.maxZ),
    rail(A.maxX, A.minZ, A.maxX + 0.1, A.maxZ),
    rail(A.minX - 0.1, A.minZ - 0.1, A.maxX + 0.1, A.minZ),
    rail(B.minX - 0.1, B.minZ, B.minX, B.maxZ),
    rail(B.maxX, B.minZ, B.maxX + 0.1, B.maxZ),
    rail(B.minX - 0.1, B.maxZ, B.maxX + 0.1, B.maxZ + 0.1),
  );

  // Room 1: storage shelves, barrels, crates.
  const r1 = CELLAR.room1, r2 = CELLAR.room2;
  out.push(...place(shelf(4), r1.minX + 0.05, floorY, -5.8, Math.PI / 2));
  out.push(...place(crate(1), -33.3, floorY, -8.4), ...place(crate(0.8), -33.3, floorY + 1, -8.4, 0.3));
  // Room 2: root storage bins and shelves.
  out.push(...place(shelf(4), -18.5, floorY, r2.minZ + 0.05));
  for (const z of [-4.0, -8.3]) out.push(block(-20.9, floorY, z - 0.7, -19.6, floorY + 0.8, z + 0.7, C.plank));
  out.push(...place(crate(0.9), -16.6, floorY, -7.8));

  // Lights: bare bulbs (emissive) with dim warm point lights in the two rooms.
  const bulb = (x: number, z: number) => box(x, ceilingBottom - 0.15, z, 0.18, 0.22, 0.18, C.lampWarm, { emissive: true, collide: false });
  out.push(bulb((r1.minX + r1.maxX) / 2, -6), bulb((r2.minX + r2.maxX) / 2, -6.5), bulb(-16.7, 3));
  const lights: MapLight[] = [
    { pos: [(r1.minX + r1.maxX) / 2, -0.9, -6], color: 0xffb070, intensity: 6, distance: 9 },
    { pos: [(r2.minX + r2.maxX) / 2, -0.9, -6.5], color: 0xffb070, intensity: 6, distance: 9 },
  ];
  return { shapes: out, lights };
}
