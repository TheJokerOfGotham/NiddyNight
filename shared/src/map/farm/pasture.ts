import { block, box, cylinder, gableRoof, place, prism, slab, stairs, wall, windowAt } from "../builders.js";
import { C, barrel, crate, fenceSegment, hayBale, metalDrum, pallet, shelf, table, tire, tractor } from "../furniture.js";
import { rect } from "../geometry.js";
import type { MapLight, MapShape } from "../types.js";
import { bracedPanel, cornerTrim, foundation, type WallRef } from "../details.js";
import { MACHINE_SHED, STABLE } from "./layout.js";
import { skinnedAt } from "./objectives.js";

/**
 * East pasture, x 44..88, z -84..24 (Milestone 8).
 *
 *   stable (second barn)  x 52..70, z -8..8: big doors west and east, a side
 *                          door south, horse stalls along the north wall, a
 *                          tack-room loft over the east end; its own lights
 *   machine shed           x 60..76, z -54..-44: open to the south, the fuel
 *                          pump machine, a second tractor, drums and tyres
 *   chicken coop           x 74..80, z 10..14, with a low wire run
 *   water tower            (80, -24) on four legs (only the legs collide)
 *   paddock fences         with wide gaps, so no corner can be sealed
 *
 * The east escape gate is in the perimeter fence at x = 88, z = -30.
 */
export const COOP = rect(74, 80, 10, 14);
export const WATER_TOWER = { x: 80, z: -24, legs: 2.2, tankY: 7.5 } as const;

export function buildPasture(): { shapes: MapShape[]; lights: MapLight[] } {
  const out: MapShape[] = [];
  const lights: MapLight[] = [];
  buildStable(out, lights);
  buildMachineShed(out, lights);
  buildCoop(out);

  // Water tower: four splayed legs (collide), cross braces and the tank (visual only, high up).
  const W = WATER_TOWER;
  const tower = (...shapes: MapShape[]) => out.push(...skinnedAt("water_tower", [W.x, 0, W.z], 0, shapes));
  for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    tower(cylinder(W.x + sx * W.legs, W.tankY / 2, W.z + sz * W.legs, 0.14, W.tankY, C.plankDark, { segments: 6 }));
  }
  for (const y of [2.2, 4.8]) {
    tower(box(W.x, y, W.z - W.legs, 2 * W.legs, 0.1, 0.08, C.plankDark, { collide: false }), box(W.x, y, W.z + W.legs, 2 * W.legs, 0.1, 0.08, C.plankDark, { collide: false }));
    tower(box(W.x - W.legs, y, W.z, 0.08, 0.1, 2 * W.legs, C.plankDark, { collide: false }), box(W.x + W.legs, y, W.z, 0.08, 0.1, 2 * W.legs, C.plankDark, { collide: false }));
  }
  tower(cylinder(W.x, W.tankY + 1.6, W.z, 2.6, 3.2, C.barrelWood, { segments: 12, collide: false }));
  tower(cylinder(W.x, W.tankY + 3.6, W.z, 2.8, 0.9, C.roof, { segments: 12, radiusTop: 0.2, collide: false }));
  tower(cylinder(W.x, W.tankY + 0.1, W.z, 2.8, 0.2, C.plankDark, { segments: 12, collide: false }));
  tower(block(W.x + W.legs + 0.1, 0, W.z - 0.25, W.x + W.legs + 0.16, W.tankY, W.z + 0.25, C.dark, { collide: false })); // ladder
  out.push(box(W.x, W.tankY + 4.15, W.z, 0.16, 0.16, 0.16, 0xff3a2a, { emissive: true, collide: false })); // red beacon
  // A trough under the tower, hay by the fence.
  out.push(...skinnedAt("trough", [78, 0, -20], 0, [block(76.6, 0, -20.4, 79.4, 0.6, -19.6, C.metal)]));
  out.push(...place(hayBale(), 84.5, 0, -12, Math.PI / 2), ...place(hayBale(), 84.5, 0, -9.9, Math.PI / 2), ...place(hayBale(), 84.5, 1, -11, Math.PI / 2));

  // Paddock fences (solid, 1 m: jumpable), with gaps of 4 m or more.
  const fence = (x: number, z: number, len: number, rotY = 0) => out.push(...place(fenceSegment(len), x, 0, z, rotY));
  fence(50, -20, 10); fence(66, -20, 10); fence(80, -34, 10); // south of the tower paddock (gap at x 56..61 and 71..75)
  fence(56, -34, 8, Math.PI / 2); fence(56, -14, 8, Math.PI / 2); // west side (gap z -30..-18)
  fence(48, 18, 8); fence(62, 18, 8); // south paddock (gaps)
  // Log pile and a feed bin between the stable and the shed.
  for (let k = 0; k < 4; k++) out.push(cylinder(47.5, 0.22 + (k % 2) * 0.38, -36 + (k < 2 ? 0 : 0.0) + k * 0.44, 0.22, 3.2, C.plankDark, { segments: 7, rot: [0, 0, Math.PI / 2] }));
  out.push(...skinnedAt("feed_bin", [47.4, 0, -45.5], 0, [block(46.2, 0, -46.5, 48.6, 1.3, -44.5, C.plank)]));
  out.push(...place(barrel(), 49.5, 0, -45.6), ...place(tire(), 50.5, 0, -45.2, 0.4));
  return { shapes: out, lights };
}

function buildStable(out: MapShape[], lights: MapLight[]): void {
  const a = STABLE.area, H = STABLE.wallH, T = 0.3, e = T / 2;
  // Big doors west (to the old farm) and east (to the paddocks), a side door south.
  out.push(...wall("z", a.minX, a.minZ + e, a.maxZ - e, 0, H, T, C.barnRed, [{ from: -2.2, to: 2.2, bottom: 0, top: 3.6 }]));
  out.push(...wall("z", a.maxX, a.minZ + e, a.maxZ - e, 0, H, T, C.barnRed, [{ from: 3.4, to: 6.2, bottom: 0, top: 3.0 }]));
  out.push(...wall("x", a.minZ, a.minX - e, a.maxX + e, 0, H, T, C.barnRed, [windowAt(57, 1.6, 1.2, 2.4), windowAt(63, 1.6, 1.2, 2.4)]));
  out.push(...wall("x", a.maxZ, a.minX - e, a.maxX + e, 0, H, T, C.barnRed, [{ from: 59.4, to: 61.0, bottom: 0, top: 2.4 }, windowAt(55, 1.5, 1.2, 2.4)]));
  const OLD_WHITE = 0xa49c8e;
  for (const [x, z] of [[a.minX, a.minZ], [a.maxX, a.minZ], [a.minX, a.maxZ], [a.maxX, a.maxZ]] as const) out.push(cornerTrim(x, z, 0, H, 0.42, OLD_WHITE));
  const west: WallRef = { axis: "z", at: a.minX, thickness: T, out: -1 }, south: WallRef = { axis: "x", at: a.maxZ, thickness: T, out: 1 };
  out.push(foundation(west, a.minZ, -2.2, 0.35, C.stone), foundation(west, 2.2, a.maxZ, 0.35, C.stone), foundation(south, a.minX, 59.4, 0.35, C.stone));
  out.push(...bracedPanel(west, -4.6, -2.25, 0.15, 3.5, C.barnRed, OLD_WHITE), ...bracedPanel(west, 2.25, 4.6, 0.15, 3.5, C.barnRed, OLD_WHITE));
  // Gables and roof (ridge along X).
  const w = a.maxZ - a.minZ + T;
  for (const x of [a.minX, a.maxX]) out.push(prism(x, H, (a.minZ + a.maxZ) / 2, w, STABLE.roofRise - 0.05, T, C.barnRed, [0, Math.PI / 2, 0]));
  out.push(...gableRoof(a, "x", H, STABLE.roofRise, 0.25, 0.6, C.barnRoof));

  // Horse stalls along the north wall (west of the loft stairs): low partitions (1.4 m), open fronts.
  for (const x of [54.6, 57.2]) out.push(block(x - 0.06, 0, a.minZ + e, x + 0.06, 1.4, -4.2, C.plankDark));
  out.push(block(52.2, 0, -4.3, 53.4, 1.1, -4.1, C.plankDark), block(55.4, 0, -4.3, 56.2, 1.1, -4.1, C.plankDark));
  out.push(...place(hayBale(), 53.3, 0, -6.6, Math.PI / 2));

  // Tack-room loft over the east end, stairs along the north wall rising east.
  const L = STABLE.loft, ly = STABLE.loftY;
  out.push(...slab(L, ly - 0.22, ly, C.plank));
  for (const z of [-3, 1.8]) out.push(block(L.minX, 0, z - 0.15, L.minX + 0.3, ly - 0.22, z + 0.15, C.plankDark));
  const across: [number, number] = [a.minZ + e + 0.05, a.minZ + e + 1.05];
  out.push(...stairs("x", 59.6, L.minX, across, 0, ly, 9, C.plank));
  out.push(block(L.minX, ly, across[1], L.minX + 0.1, ly + 0.95, L.maxZ, C.plankDark), block(L.minX, ly, L.maxZ - 0.1, L.maxX, ly + 0.95, L.maxZ, C.plankDark));
  out.push(...place(hayBale(), 68.4, ly, -5.5), ...place(hayBale(), 68.4, ly + 1, -5.5), ...place(crate(0.8), 66.2, ly, 0.6, 0.3));
  // Saddle rack and a workbench under the loft.
  out.push(...place(table(1.8, 0.7, 0.9), 68.9, 0, -1.2, Math.PI / 2));
  out.push(...place(shelf(2), 69.6, 0, -4.6, -Math.PI / 2));
  out.push(...place(barrel(), 53.0, 0, 6.6), ...place(barrel(), 53.9, 0, 7.0));

  // Lamps: one inside (switched at the big doors) and a lantern outside the west doors.
  out.push(box(61, 4.1, 0, 0.3, 0.25, 0.3, C.lampWarm, { emissive: true, collide: false, lightGroup: "stable" }));
  out.push(box(61, 5.9, 0, 0.04, 3.4, 0.04, C.dark, { collide: false }));
  out.push(block(a.minX - e - 0.45, 3.85, -3.05, a.minX - e, 3.9, -2.95, C.dark, { collide: false }));
  out.push(box(a.minX - e - 0.42, 3.65, -3.0, 0.16, 0.24, 0.16, C.lampWarm, { emissive: true, collide: false, lightGroup: "stable" }));
  lights.push({ pos: [61, 3.7, 0], color: 0xffc070, intensity: 14, distance: 16, group: "stable" });
}

function buildMachineShed(out: MapShape[], lights: MapLight[]): void {
  const s = MACHINE_SHED, H = 3.6, T = 0.2;
  // Corrugated walls north, east, west; open to the south.
  out.push(...wall("x", s.minZ, s.minX, s.maxX, 0, H, T, C.metal));
  out.push(...wall("z", s.minX, s.minZ, s.maxZ - 3, 0, H, T, C.metal));
  out.push(...wall("z", s.maxX, s.minZ, s.maxZ - 3, 0, H, T, C.metal, [windowAt(-50, 1.4, 1.2, 2.2)]));
  // Front posts and a mono-pitch roof (higher at the back).
  for (const x of [s.minX, (s.minX + s.maxX) / 2, s.maxX]) out.push(block(x - 0.12, 0, s.maxZ - 0.24, x + 0.12, H - 0.3, s.maxZ, C.dark));
  out.push({ kind: "box", pos: [(s.minX + s.maxX) / 2, H + 0.05, (s.minZ + s.maxZ) / 2], size: [s.maxX - s.minX + 0.6, 0.12, s.maxZ - s.minZ + 0.8], rot: [-0.06, 0, 0], color: C.roof });
  out.push(block(s.minX, 0, s.minZ, s.maxX, 0.03, s.maxZ, C.concrete, { collide: false }));
  // Contents: a tractor, drums, tyres, a parts shelf and a pallet of sacks.
  out.push(...place(tractor(), 72.5, 0, -49.5, Math.PI));
  out.push(...place(metalDrum(), 61.0, 0, -52.8), ...place(metalDrum(), 61.9, 0, -52.9), ...place(metalDrum(), 61.4, 0, -52.0));
  out.push(...place(tire(), 75.0, 0, -45.6), ...place(tire(), 75.0, 0.3, -45.6, 0.5));
  out.push(...place(shelf(3), 66.5, 0, s.minZ + 0.35, 0));
  out.push(...place(pallet(), 63.2, 0, -46), ...place(crate(1.0), 63.2, 0.16, -46, 0.15));
  // A caged work light (cold) under the roof.
  out.push(box(67, H - 0.2, -49, 0.3, 0.12, 0.3, C.bulbCold, { emissive: true, collide: false, lightGroup: "stable" }));
  lights.push({ pos: [67, H - 0.5, -49], color: 0xcfe0ff, intensity: 10, distance: 14, group: "stable" });
}

function buildCoop(out: MapShape[]): void {
  const c = COOP;
  const hut = (...shapes: MapShape[]) => out.push(...skinnedAt("coop_hut", [c.minX, 0, c.minZ], 0, shapes));
  // Raised hut on stilts with a ramp; a low wire run (0.9 m, jumpable) around the south side.
  for (const [x, z] of [[c.minX + 0.2, c.minZ + 0.2], [c.minX + 3.0, c.minZ + 0.2], [c.minX + 0.2, c.minZ + 2.4], [c.minX + 3.0, c.minZ + 2.4]] as const) {
    hut(block(x - 0.08, 0, z - 0.08, x + 0.08, 0.7, z + 0.08, C.plankDark));
  }
  hut(block(c.minX, 0.7, c.minZ, c.minX + 3.2, 2.1, c.minZ + 2.6, C.plank));
  hut({ kind: "box", pos: [c.minX + 1.6, 2.25, c.minZ + 1.3], size: [3.6, 0.1, 3.0], rot: [0.12, 0, 0], color: C.roof });
  hut({ kind: "box", pos: [c.minX + 3.9, 0.38, c.minZ + 1.3], size: [1.6, 0.06, 0.5], rot: [0, 0, 0.45], color: C.plankDark });
  // Wire run: thin posts and a see-through mesh (visual), with a solid low rail so it blocks walking.
  for (const x of [c.minX, c.maxX]) out.push(block(x - 0.05, 0, c.minZ + 2.8, x + 0.05, 0.95, c.maxZ, C.plankDark));
  out.push(block(c.minX, 0, c.maxZ - 0.04, c.maxX - 1.6, 0.9, c.maxZ + 0.04, C.fence));
  out.push(...place(crate(0.6), 81.2, 0, 11.2, 0.4), ...place(barrel(), 81.4, 0, 13.0));
}
