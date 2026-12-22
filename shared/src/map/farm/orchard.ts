import { block, box, cylinder, gableRoof, place, prism, skinned, wall } from "../builders.js";
import { C, barrel, crate, pallet, table, wheelbarrow } from "../furniture.js";
import { rect } from "../geometry.js";
import type { MapLight, MapShape } from "../types.js";
import { ORCHARD } from "./layout.js";

/**
 * Orchard, x -4..42, z -84..-48 (Milestone 8, north of the silo yard).
 *
 * Rows of old apple trees (trunks and canopies collide; the canopies start
 * above a player's head, so they never block a path), an open-sided press shed
 * (the cider press machine stands under it), a pickers' hut with a doorway,
 * apple-crate stacks and a ladder rack. The north escape gate opens out of
 * the orchard; the orchard pen (a prison) stands by the hut.
 *
 * Kept clear: a 4 m lane along x = 20 from the silo yard to the north gate,
 * and the ground around the press shed, the pen and the gate.
 */
export const ORCHARD_TREES: Array<[number, number]> = (() => {
  const out: Array<[number, number]> = [];
  for (let row = 0; row < 5; row++) {
    const z = -80 + row * 6.5;
    for (let col = 0; col < 9; col++) {
      const x = -0.5 + col * 5 + (row % 2) * 2.5;
      if (x > 16.5 && x < 23.5) continue; // the lane to the north gate
      if (x > 5 && x < 16.5 && z > -71 && z < -58) continue; // the press shed
      if (x > 27 && x < 39 && z > -82 && z < -70) continue; // hut and pen
      if (x > ORCHARD.maxX - 1.5) continue;
      out.push([x, z]);
    }
  }
  return out;
})();

/** Press shed (open sides): roof on six posts. */
export const PRESS_SHED = rect(6.5, 14, -69.5, -60.5);
/** Pickers' hut: one room, doorway on the south side. */
export const PICKERS_HUT = rect(30, 36, -82, -77);

export function buildOrchard(): { shapes: MapShape[]; lights: MapLight[] } {
  const out: MapShape[] = [];

  // Apple trees: a slightly leaning trunk, a fork, and two stacked canopy cones. The canopies collide
  // (no hiding on a trunk inside the leaves); they start at 1.9 m or more, over a 1.8 m player's head,
  // and only 0.1 m above the trunk top, too little for any prop. Nobody stays on top: they are slippery.
  ORCHARD_TREES.forEach(([x, z], i) => {
    const size = (i * 37) % 5, h = 1.8 + size * 0.08;
    const tree: MapShape[] = [];
    tree.push(cylinder(x, h / 2, z, 0.17, h, C.plankDark, { segments: 6 }));
    tree.push(cylinder(x + 0.25, h + 0.3, z - 0.1, 0.08, 0.8, C.plankDark, { segments: 5, rot: [0, 0, -0.5], collide: false }));
    const leaf = i % 3 === 0 ? 0x2f3d24 : i % 3 === 1 ? 0x34452a : 0x2b3a22;
    tree.push(cylinder(x, h + 0.9, z, 1.6, 1.6, leaf, { segments: 7, radiusTop: 0.9, slippery: true }));
    tree.push(cylinder(x, h + 2.1, z, 1.0, 1.1, leaf, { segments: 7, radiusTop: 0, slippery: true }));
    // Drawn by a model for each trunk height, turned so that no two neighbours look alike.
    out.push(...skinned(`apple_tree_${180 + size * 8}`, tree).map((s) => ({ ...s, skin: { ...s.skin!, pos: [x, 0, z] as [number, number, number], yaw: (i * Math.PI) / 2 } })));
    // Windfall apples under some trees (tiny, visual).
    if (i % 4 === 0) out.push(box(x + 0.6, 0.05, z + 0.4, 0.1, 0.1, 0.1, 0x7a2a1e, { collide: false }));
  });

  // Press shed: six posts, a pitched roof (ridge along X), a worktable and barrels.
  const S = PRESS_SHED;
  for (const x of [S.minX, (S.minX + S.maxX) / 2, S.maxX]) {
    for (const z of [S.minZ, S.maxZ]) out.push(block(x - 0.14, 0, z - 0.14, x + 0.14, 3.0, z + 0.14, C.plankDark));
  }
  out.push(...gableRoof(S, "x", 3.0, 1.2, 0.18, 0.5, C.roof));
  out.push(...place(table(1.8, 0.8, 0.9), 12.6, 0, -62.0));
  out.push(...place(barrel(), 7.4, 0, -61.6), ...place(barrel(), 8.3, 0, -61.4), ...place(barrel(), 7.5, 0, -68.6));
  out.push(...place(pallet(), 13, 0, -68.4), ...place(crate(0.8), 13, 0.16, -68.4, 0.2));
  // A lantern hanging from the ridge (its own light group, switched in the shed).
  out.push(box(10.25, 3.55, -65, 0.18, 0.24, 0.18, C.lampWarm, { emissive: true, collide: false, lightGroup: "orchard" }));
  out.push(box(10.25, 3.95, -65, 0.02, 0.6, 0.02, C.dark, { collide: false }));

  // Pickers' hut: plank walls 2.6 m, a doorway south, a window east; a bench and crates inside.
  const P = PICKERS_HUT, T = 0.2, e = T / 2;
  out.push(...wall("x", P.minZ, P.minX - e, P.maxX + e, 0, 2.6, T, C.plank));
  out.push(...wall("x", P.maxZ, P.minX - e, P.maxX + e, 0, 2.6, T, C.plank, [{ from: 32.4, to: 33.6, bottom: 0, top: 2.1 }]));
  out.push(...wall("z", P.minX, P.minZ + e, P.maxZ - e, 0, 2.6, T, C.plank));
  out.push(...wall("z", P.maxX, P.minZ + e, P.maxZ - e, 0, 2.6, T, C.plank, [{ from: -80.2, to: -78.8, bottom: 1.0, top: 1.9 }]));
  for (const z of [P.minZ, P.maxZ]) out.push(prism((P.minX + P.maxX) / 2, 2.6, z, P.maxX - P.minX + T, 1.4, T, C.plank));
  out.push(...gableRoof(P, "z", 2.6, 1.4, 0.15, 0.35, C.roof));
  out.push(...place(table(1.6, 0.6, 0.45), 31.0, 0, -79.5, Math.PI / 2));
  out.push(...place(crate(0.8), 35.2, 0, -81.2, 0.3), ...place(crate(0.8), 35.2, 0.8, -81.2, 0.1));

  // Apple-crate stacks along the lane and a ladder rack (visual ladders against it).
  for (const [x, z, n] of [[16.2, -56, 2], [16.2, -74, 3], [24.2, -64, 2], [3, -53.5, 2]] as const) {
    for (let k = 0; k < n; k++) out.push(...place(crate(0.7), x, k * 0.7, z, k * 0.25));
  }
  out.push(block(24.6, 0, -77.2, 24.8, 2.2, -73.8, C.plankDark));
  for (const z of [-76.6, -75.2]) out.push(box(24.9, 1.4, z, 0.06, 2.8, 0.5, C.plank, { rot: [0, 0, 0.2], collide: false }));
  out.push(...place(wheelbarrow(), 4.4, 0, -72.5, 0.6));

  const lights: MapLight[] = [{ pos: [10.25, 3.2, -65], color: 0xffb466, intensity: 7, distance: 11, group: "orchard" }];
  return { shapes: out, lights };
}
