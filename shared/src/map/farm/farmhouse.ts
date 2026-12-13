import { block, box, cylinder, door, gableRoof, place, prism, slab, stairs, wall, windowAt, type Opening } from "../builders.js";
import {
  C, armchair, bathtub, bed, bookshelf, counter, crate, dresser, fireplace, floorLamp, fridge,
  nightstand, rug, sink, sofa, stove, table, toilet, wardrobe,
} from "../furniture.js";
import type { MapLight, MapShape } from "../types.js";
import { CELLAR, HOUSE } from "./layout.js";

/**
 * Farmhouse, x -26..-8, z 4..16 (front faces north, onto the yard).
 *
 *   z=4  ┌──── living ────┬──── kitchen ─────┐  front door + porch on z=4
 *        │ fireplace      │ (shaft C to the  │  kitchen side door on x=-8
 *   z=10 ├─door───────────┴───────────door───┤
 *        │ hallway   [stairs to attic ←──]   │  west door on x=-26
 *   z=12.4├──door───┬────door────┬──door─────┤
 *        │ bedroom1 │  bedroom2  │ bathroom  │
 *   z=16 └──────────┴────────────┴───────────┘
 *     x=-26      -19          -13          -8
 *
 * Attic under the gable roof (ridge along X at z=10), reached by the hallway stairs.
 */
const F = HOUSE.floorY;
const WALL_H = HOUSE.wallTop - F;
const EXT = 0.25;
const INT = 0.15;

/** Lit windows get a glowing pane; unlit windows are open holes. */
function litPane(axis: "x" | "z", at: number, o: Opening): MapShape {
  const t = 0.06;
  return axis === "x"
    ? block(o.from, F + o.bottom, at - t / 2, o.to, F + o.top, at + t / 2, C.windowWarm, { emissive: true, lightGroup: "house" })
    : block(at - t / 2, F + o.bottom, o.from, at + t / 2, F + o.top, o.to, C.windowWarm, { emissive: true, lightGroup: "house" });
}

export function buildFarmhouse(): { shapes: MapShape[]; lights: MapLight[] } {
  const out: MapShape[] = [];
  const { area } = HOUSE;
  const e = EXT / 2;

  // --- Floors ---
  out.push(...slab(area, 0, F, C.floorWood, [CELLAR.shaftC]));
  out.push(...slab(area, HOUSE.wallTop, HOUSE.atticFloor, C.plank, [HOUSE.stairHole]));

  // --- Exterior walls ---
  const front = { door: door(-19.6, 1.2), livingWin: windowAt(-23.5), kitchenWin: windowAt(-11.5), kitchenWin2: windowAt(-14.2) };
  out.push(...wall("x", area.minZ, area.minX - e, area.maxX + e, F, WALL_H, EXT, C.siding, [front.door, front.livingWin, front.kitchenWin, front.kitchenWin2]));
  out.push(litPane("x", area.minZ, front.livingWin), litPane("x", area.minZ, front.kitchenWin));

  const back = { bed1: windowAt(-22.5), bed2: windowAt(-16), bath: windowAt(-10.5, 0.8, 1.5, 2.2) };
  out.push(...wall("x", area.maxZ, area.minX - e, area.maxX + e, F, WALL_H, EXT, C.siding, [back.bed1, back.bed2, back.bath]));
  out.push(litPane("x", area.maxZ, back.bed2));

  const westDoor = door(11.2, 1.2);
  const westWin = windowAt(6.5);
  out.push(...wall("z", area.minX, area.minZ + e, area.maxZ - e, F, WALL_H, EXT, C.siding, [westDoor, westWin]));
  const eastDoor = door(6.5, 1.2);
  const eastWin = windowAt(14, 0.8, 1.5, 2.2);
  out.push(...wall("z", area.maxX, area.minZ + e, area.maxZ - e, F, WALL_H, EXT, C.siding, [eastDoor, eastWin]));
  out.push(litPane("z", area.maxX, eastWin));

  // Door steps (floor is 0.5 m up; one 0.25 m step plus the porch).
  out.push(block(area.minX - 0.7, 0, 10.6, area.minX - e, 0.25, 11.8, C.plank));
  out.push(block(area.maxX + e, 0, 5.9, area.maxX + 0.7, 0.25, 7.1, C.plank));

  // --- Interior walls ---
  const xi0 = area.minX + e, xi1 = area.maxX - e;
  out.push(...wall("x", 10, xi0, xi1, F, WALL_H, INT, C.wallpaper, [door(-21.4, 1.2), door(-8.8, 1.2)]));
  out.push(...wall("x", 12.4, xi0, xi1, F, WALL_H, INT, C.wallpaper, [door(-22.5, 1.2), door(-16, 1.2), door(-10.5, 1.2)]));
  out.push(...wall("z", -17, area.minZ + e, 10 - INT / 2, F, WALL_H, INT, C.wallpaper, [{ from: 5.5, to: 7.5, bottom: 0, top: 2.5 }]));
  out.push(...wall("z", -19, 12.4 + INT / 2, area.maxZ - e, F, WALL_H, INT, C.wallpaper));
  out.push(...wall("z", -13, 12.4 + INT / 2, area.maxZ - e, F, WALL_H, INT, C.wallpaper));

  // --- Hallway staircase to the attic (bottom at the east end, rising west) ---
  const hole = HOUSE.stairHole;
  out.push(...stairs("x", hole.maxX - 0.1, hole.minX, [hole.minZ + 0.005, hole.maxZ - 0.05], F, HOUSE.atticFloor, 13, C.plank));
  // Attic railings around the stair hole, top (west) end open.
  const A = HOUSE.atticFloor, railTop = A + 0.95;
  out.push(
    block(hole.minX, A, hole.maxZ, hole.maxX + 0.1, railTop, hole.maxZ + 0.1, C.plankDark),
    block(hole.minX, A, hole.minZ - 0.1, hole.maxX + 0.1, railTop, hole.minZ, C.plankDark),
    block(hole.maxX, A, hole.minZ, hole.maxX + 0.1, railTop, hole.maxZ, C.plankDark),
  );

  // --- Kitchen cellar stairwell railings (shaft C), top (east) end open ---
  const sc = CELLAR.shaftC, rt = F + 0.9;
  out.push(
    block(sc.minX - 0.1, F, sc.minZ - 0.1, sc.maxX, rt, sc.minZ, C.plankDark),
    block(sc.minX - 0.1, F, sc.maxZ, sc.maxX, rt, sc.maxZ + 0.1, C.plankDark),
    block(sc.minX - 0.1, F, sc.minZ, sc.minX, rt, sc.maxZ, C.plankDark),
  );

  // --- Roof and gables (ridge along X at z = 10) ---
  out.push(...gableRoof(area, "x", HOUSE.atticFloor, HOUSE.roofRise, 0.2, 0.6, C.roof));
  const gableW = area.maxZ - area.minZ, gableH = HOUSE.roofRise + (HOUSE.atticFloor - HOUSE.wallTop) - 0.05;
  for (const x of [area.minX, area.maxX]) out.push(prism(x, HOUSE.wallTop, 10, gableW, gableH, EXT, C.sidingDark, [0, Math.PI / 2, 0]));
  // Chimney above the fireplace.
  out.push(block(-26.0, HOUSE.atticFloor, 8.2, -25.0, 7.6, 9.2, C.stone));

  // --- Porch ---
  out.push(block(-22, 0, 1.6, -12, F, area.minZ, C.plank));
  out.push(block(-21, 0, 1.0, -18.2, 0.25, 1.6, C.plank));
  for (const x of [-21.8, -12.2]) out.push(cylinder(x, F + 1.3, 1.8, 0.1, 2.6, C.trim, { segments: 6 }));
  out.push(block(-22.3, F + 2.6, 1.3, -11.7, F + 2.75, area.minZ, C.roof));
  const porchRail = (minX: number, maxX: number) => block(minX, F, 1.6, maxX, F + 0.9, 1.7, C.trim);
  out.push(porchRail(-22, -21), porchRail(-18.2, -12));
  out.push(block(-22, F, 1.6, -21.9, F + 0.9, area.minZ - e, C.trim), block(-12.1, F, 1.6, -12, F + 0.9, area.minZ - e, C.trim));
  out.push(box(-18.6, F + 2.25, area.minZ - e - 0.08, 0.2, 0.25, 0.12, C.lampWarm, { emissive: true, collide: false, lightGroup: "house" }));

  // --- Living room (x -26..-17, z 4..10) ---
  out.push(...place(fireplace(), area.minX + e + 0.35, F, 8.7, -Math.PI / 2));
  out.push(...place(sofa(), -22.6, F, 8.5, Math.PI / 2));
  out.push(...place(table(1.0, 0.6, 0.45), -24.0, F, 8.5, Math.PI / 2));
  out.push(...place(armchair(), -23.6, F, 5.4, Math.PI));
  out.push(...place(bookshelf(), -17.35, F, 8.7, Math.PI / 2));
  out.push(...place(floorLamp(), -25.4, F, 4.6).map((sh) => (sh.emissive ? { ...sh, lightGroup: "house" } : sh)));
  out.push(...place(rug(2.6, 2.0, C.fabricRed), -23.2, F, 8.5));

  // --- Kitchen (x -17..-8, z 4..10; the stairwell takes z 8.2..9.6) ---
  out.push(...place(fridge(), -16.45, F, 4.5, Math.PI));
  out.push(...place(stove(), -15.55, F, 4.45, Math.PI));
  out.push(...place(counter(3), -13.6, F, 4.45, Math.PI));
  out.push(...place(table(1.4, 0.9), -12.0, F, 6.4));

  // --- Hallway (z 10..12.4) ---
  out.push(box(-17, HOUSE.wallTop - 0.2, 11.6, 0.2, 0.25, 0.2, C.lampWarm, { emissive: true, collide: false, lightGroup: "house" }));

  // --- Bedroom 1 (x -26..-19) ---
  out.push(...place(bed(), -24.4, F, 14.8, Math.PI));
  out.push(...place(nightstand(), -23.25, F, 15.55));
  out.push(...place(wardrobe(), area.minX + e + 0.32, F, 13.4, -Math.PI / 2));
  out.push(...place(dresser(), -20.0, F, 15.6, Math.PI));
  out.push(...place(rug(1.6, 1.2, C.fabric), -22.0, F, 14.0));

  // --- Bedroom 2 (x -19..-13) ---
  out.push(...place(bed(), -14.5, F, 14.8, Math.PI));
  out.push(...place(wardrobe(), -18.6, F, 14.6, -Math.PI / 2));
  out.push(...place(crate(0.7), -17.6, F, 13.2, 0.3));
  out.push(...place(floorLamp(), -13.5, F, 13.0));

  // --- Bathroom (x -13..-8) ---
  out.push(...place(bathtub(), -11.4, F, 15.4, Math.PI / 2));
  out.push(...place(toilet(), area.maxX - e - 0.3, F, 13.3, Math.PI / 2));
  out.push(...place(sink(), -12.6, F, 13.4, -Math.PI / 2));

  // --- Attic (floor 3.7, usable band roughly z 7.5..12.5 under the ridge) ---
  const At = HOUSE.atticFloor;
  out.push(...place(crate(1.0), -24.5, At, 9.0, 0.2), ...place(crate(0.8), -24.5, At + 1.0, 9.0, 0.6));
  out.push(...place(crate(0.9), -22.8, At, 11.6, -0.3));
  out.push(block(-20.6, At, 8.2, -19.2, At + 0.7, 9.0, C.plankDark)); // old trunk
  out.push(cylinder(-18.5, At + 0.8, 11.5, 0.22, 1.6, C.bedding, { segments: 8 })); // dress form
  out.push(...place(dresser(), -13.0, At, 8.3));
  out.push(box(-20, At + 2.4, 10, 0.18, 0.22, 0.18, C.lampWarm, { emissive: true, collide: false, lightGroup: "house" }));

  const lights: MapLight[] = [
    { pos: [-22, F + 2.4, 7], color: 0xffb46a, intensity: 9, distance: 11, group: "house" },
    { pos: [-12.5, F + 2.5, 6.2], color: 0xffc27a, intensity: 9, distance: 11, group: "house" },
    { pos: [-18.6, F + 2.0, 1.0], color: 0xffb060, intensity: 8, distance: 10, group: "house" },
    { pos: [-20, At + 2.2, 10], color: 0xffa860, intensity: 6, distance: 11, group: "house" },
    // Hallway light: also spills through the bedroom/bathroom doorways.
    { pos: [-17, HOUSE.wallTop - 0.5, 11.6], color: 0xffbe7a, intensity: 7, distance: 11, group: "house" },
  ];
  return { shapes: out, lights };
}
