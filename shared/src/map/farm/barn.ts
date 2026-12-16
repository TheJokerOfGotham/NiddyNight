import { block, box, door, gableRoof, place, prism, slab, stairs, wall, windowAt } from "../builders.js";
import { C, crate, hayBale, shelf, table } from "../furniture.js";
import type { MapLight, MapShape } from "../types.js";
import { BARN } from "./layout.js";
import { bracedPanel, cornerTrim, foundation, streak, windowFrame, type WallRef } from "../details.js";

/**
 * Barn, x 6..26, z -16..4. Big doors west (to the yard), a side door east,
 * a back door north (toward the silos). Stalls along the south wall, a
 * hayloft over the north-east corner reached by stairs along the north wall.
 */
export function buildBarn(): { shapes: MapShape[]; lights: MapLight[] } {
  const out: MapShape[] = [];
  const a = BARN.area;
  const H = BARN.wallH, T = 0.3, e = T / 2;

  out.push(...wall("z", a.minX, a.minZ + e, a.maxZ - e, 0, H, T, C.barnRed, [{ from: -8, to: -3, bottom: 0, top: 4.2 }]));
  out.push(...wall("z", a.maxX, a.minZ + e, a.maxZ - e, 0, H, T, C.barnRed, [door(-1, 2, 2.6), windowAt(-10, 1.2, 1.4, 2.4)]));
  out.push(...wall("x", a.minZ, a.minX - e, a.maxX + e, 0, H, T, C.barnRed, [door(9.5, 2.6, 3.0), windowAt(23, 1.4, 3.2, 4.4)]));
  out.push(...wall("x", a.maxZ, a.minX - e, a.maxX + e, 0, H, T, C.barnRed, [windowAt(10, 1.4, 1.4, 2.6), windowAt(22, 1.4, 1.4, 2.6)]));
  // White trim around the big door.
  out.push(block(a.minX - e - 0.05, 4.2, -8.2, a.minX + e, 4.45, -2.8, C.trim, { collide: false }));

  // --- Weathered detail (visual only): corner boards, a stone foundation, window frames, streaks, open sliding doors.
  const OLD_WHITE = 0xa49c8e; // weathered trim paint
  const west: WallRef = { axis: "z", at: a.minX, thickness: T, out: -1 }, east: WallRef = { axis: "z", at: a.maxX, thickness: T, out: 1 };
  const north: WallRef = { axis: "x", at: a.minZ, thickness: T, out: -1 }, south: WallRef = { axis: "x", at: a.maxZ, thickness: T, out: 1 };
  for (const [x, z] of [[a.minX, a.minZ], [a.maxX, a.minZ], [a.minX, a.maxZ], [a.maxX, a.maxZ]] as const) out.push(cornerTrim(x, z, 0, H, 0.42, OLD_WHITE));
  out.push(foundation(west, a.minZ, -8, 0.35, C.stone), foundation(west, -3, a.maxZ, 0.35, C.stone));
  out.push(foundation(east, a.minZ, -2, 0.35, C.stone), foundation(east, 0, a.maxZ, 0.35, C.stone));
  out.push(foundation(north, a.minX, 8.2, 0.35, C.stone), foundation(north, 10.8, a.maxX, 0.35, C.stone), foundation(south, a.minX, a.maxX, 0.35, C.stone));
  out.push(...windowFrame(east, -10, 1.2, 1.4, 2.4, OLD_WHITE), ...windowFrame(north, 23, 1.4, 3.2, 4.4, OLD_WHITE));
  out.push(...windowFrame(south, 10, 1.4, 1.4, 2.6, OLD_WHITE), ...windowFrame(south, 22, 1.4, 1.4, 2.6, OLD_WHITE));
  out.push(streak(east, -10, 0.7, 0.35, 1.3, C.plankDark), streak(south, 10, 0.8, 0.35, 1.25, C.plankDark), streak(south, 22, 0.6, 0.35, 1.25, C.plankDark));
  out.push(streak(west, -12.5, 0.5, 2.2, 4.8, C.plankDark), streak(north, 15, 0.4, 1.0, 4.9, C.plankDark));
  // The big sliding doors, rolled open on their rail either side of the opening.
  out.push(...bracedPanel(west, -10.6, -8.05, 0.15, 4.1, C.barnRed, OLD_WHITE), ...bracedPanel(west, -2.95, -0.4, 0.15, 4.1, C.barnRed, OLD_WHITE));
  out.push(block(a.minX - e - 0.2, 4.15, -10.8, a.minX - e - 0.12, 4.25, -0.2, C.dark, { collide: false })); // rail

  // Gable ends and roof (ridge along Z at x = 16).
  const w = a.maxX - a.minX + T;
  for (const z of [a.minZ, a.maxZ]) out.push(prism((a.minX + a.maxX) / 2, H, z, w, BARN.roofRise - 0.05, T, C.barnRed));
  out.push(...gableRoof(a, "z", H, BARN.roofRise, 0.25, 0.6, C.barnRoof));

  // Hayloft (top 2.5) with support posts, railing and stairs along the north wall.
  const L = BARN.loft, ly = BARN.loftY;
  out.push(...slab(L, ly - 0.25, ly, C.plank));
  for (const z of [-10, -4.3]) out.push(block(L.minX, 0, z - 0.15, L.minX + 0.3, ly - 0.25, z + 0.15, C.plankDark));
  const stairAcross: [number, number] = [a.minZ + e + 0.05, a.minZ + e + 1.05];
  out.push(...stairs("x", 12, L.minX, stairAcross, 0, ly, 10, C.plank));
  out.push(
    block(L.minX, ly, stairAcross[1], L.minX + 0.1, ly + 0.95, L.maxZ, C.plankDark),
    block(L.minX, ly, L.maxZ - 0.1, L.maxX, ly + 0.95, L.maxZ, C.plankDark),
  );

  // Stalls along the south wall.
  for (const x of [9, 12, 15]) out.push(block(x - 0.06, 0, 0.6, x + 0.06, 1.4, a.maxZ - e, C.plankDark));
  out.push(...place(hayBale(), 7.6, 0, 2.9, Math.PI / 2));

  // Hay stacks (good hiding spots) by the south-east corner and on the loft.
  out.push(...place(hayBale(), 22.4, 0, 2.8), ...place(hayBale(), 22.4, 1, 2.8), ...place(hayBale(), 24.3, 0, 2.8, 0));
  out.push(...place(hayBale(), 20.5, 0, 0.6, Math.PI / 2));
  out.push(...place(hayBale(), 23.5, ly, -12.5), ...place(hayBale(), 23.5, ly + 1, -12.5), ...place(hayBale(), 23.5, ly, -10.8));
  out.push(...place(hayBale(), 24.8, ly, -7, Math.PI / 2));

  // Machinery and storage.
  // (The barn tractor is drivable: drawn and simulated as a movable object, see physics/tractor.ts.)
  out.push(...place(table(2.0, 0.8, 0.9), 24.9, 0, -8.0, Math.PI / 2)); // workbench under the loft
  out.push(...place(shelf(3), a.minX + e + 0.05, 0, -12.5, Math.PI / 2));
  out.push(...place(crate(1.1), 8.0, 0, -14.4, 0.1), ...place(crate(0.8), 8.0, 1.1, -14.4, 0.5));
  out.push(...place(crate(1.0), 24.6, 0, -3.3), ...place(crate(1.0), 24.6, 0, -4.4, 0.2));

  // Hanging lamp.
  out.push(box(17, 4.8, -7, 0.3, 0.25, 0.3, C.lampWarm, { emissive: true, collide: false, lightGroup: "barn" }));
  out.push(box(17, 6.85, -7, 0.04, 3.85, 0.04, C.dark, { collide: false }));

  // A lantern on a bracket beside the big doors: a warm, isolated light in the yard.
  out.push(block(a.minX - e - 0.45, 3.05, -11.05, a.minX - e, 3.1, -10.95, C.dark, { collide: false }));
  out.push(box(a.minX - e - 0.42, 2.85, -11, 0.16, 0.24, 0.16, C.lampWarm, { emissive: true, collide: false, lightGroup: "barn" }));
  const lights: MapLight[] = [
    { pos: [17, 4.4, -7], color: 0xffc070, intensity: 16, distance: 18, group: "barn" },
    { pos: [a.minX - e - 0.7, 2.8, -11], color: 0xffb060, intensity: 5, distance: 9, group: "barn" },
  ];
  return { shapes: out, lights };
}
