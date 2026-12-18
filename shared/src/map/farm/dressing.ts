import { block, box, cylinder } from "../builders.js";
import { cornerTrim, foundation, streak, windowFrame, type WallRef } from "../details.js";
import { C } from "../furniture.js";
import type { MapShape } from "../types.js";
import { CELLAR, HOUSE } from "./layout.js";

/**
 * Milestone 7 environment dressing: weathering, trim, structure and clutter
 * that give the farm its identity. Trim, frames, bands and other details on
 * walls are VISUAL ONLY (collide: false). The free-standing objects (cellar
 * posts and shelves, hand pump, mailbox, tyre pile, crates) collide, as plain
 * boxes. Nothing here can be confused with a prop (props are
 * a separate batch; none of these shapes are transformable or movable).
 */
const F = HOUSE.floorY;
const OLD_WHITE = 0xa49c8e;
const SHUTTER = 0x2f3a36;
const RUSTY = 0x6b4128;
const vis = { collide: false } as const;

/** Farmhouse: window frames, shutters (one hanging loose), corner boards, foundation, gutters, antenna. */
function farmhouse(): MapShape[] {
  const out: MapShape[] = [];
  const EXT = 0.25;
  const front: WallRef = { axis: "x", at: 4, thickness: EXT, out: -1 };
  const back: WallRef = { axis: "x", at: 16, thickness: EXT, out: 1 };
  const west: WallRef = { axis: "z", at: -26, thickness: EXT, out: -1 };
  const east: WallRef = { axis: "z", at: -8, thickness: EXT, out: 1 };
  const w = (wall: WallRef, c: number, width = 1.2, b = 1.0, t = 2.2) => windowFrame(wall, c, width, F + b, F + t, OLD_WHITE);
  out.push(...w(front, -23.5), ...w(front, -11.5), ...w(front, -14.2), ...w(back, -22.5), ...w(back, -16), ...w(back, -10.5, 0.8, 1.5, 2.2));
  out.push(...w(west, 6.5), ...w(east, 14, 0.8, 1.5, 2.2));
  // Shutters beside the front windows; the right one of the kitchen window hangs askew.
  const shutter = (wall: WallRef, u: number, rot = 0) => {
    const face = wall.at + wall.out * (wall.thickness / 2 + 0.05);
    return box(u, F + 1.6, face, 0.5, 1.3, 0.04, SHUTTER, { ...vis, rot: [0, 0, rot], detail: "boards" } as Partial<MapShape>);
  };
  out.push(shutter(front, -24.45), shutter(front, -22.55), shutter(front, -12.45), shutter(front, -10.55, -0.35));
  for (const [x, z] of [[-26, 4], [-8, 4], [-26, 16], [-8, 16]] as const) out.push(cornerTrim(x, z, F, HOUSE.wallTop, 0.34, OLD_WHITE));
  // Stone foundation skirt under the raised floor (0 .. floor level), all four sides.
  out.push(foundation(front, -26.1, -7.9, F + 0.08, C.stone), foundation(back, -26.1, -7.9, F + 0.08, C.stone));
  out.push(foundation(west, 3.9, 16.1, F + 0.08, C.stone), foundation(east, 3.9, 16.1, F + 0.08, C.stone));
  // Weathering under the windows and at the corners.
  out.push(streak(front, -23.5, 0.8, F + 0.1, F + 1.0, C.sidingDark), streak(back, -22.5, 0.9, F + 0.1, F + 1.0, C.sidingDark), streak(east, 11, 0.5, F + 0.3, HOUSE.wallTop - 0.2, C.sidingDark));
  // Missing siding board patch (bare, dark sheathing) on the west wall.
  out.push(streak(west, 13.6, 1.4, F + 1.9, F + 2.25, 0x3a3026));
  // Gutters along both eaves, downspouts at the corners.
  out.push(block(-26.7, 3.3, 3.36, -7.3, 3.42, 3.5, RUSTY, vis), block(-26.7, 3.3, 16.5, -7.3, 3.42, 16.64, RUSTY, vis));
  for (const [x, z] of [[-26.6, 3.43], [-7.4, 3.43], [-26.6, 16.57], [-7.4, 16.57]] as const) out.push(box(x, 1.68, z, 0.08, 3.3, 0.08, RUSTY, vis));
  // A bent TV antenna on the ridge, and a cap on the chimney.
  out.push(box(-12.5, 7.6, 10, 0.05, 1.8, 0.05, C.dark, vis), box(-12.5, 8.2, 10, 1.4, 0.04, 0.04, C.dark, vis), box(-12.5, 7.9, 10, 1.0, 0.04, 0.04, C.dark, vis), box(-12.4, 8.45, 10, 0.8, 0.04, 0.04, C.dark, { ...vis, rot: [0, 0, 0.25] }));
  out.push(block(-26.15, 7.6, 8.05, -24.85, 7.72, 9.35, C.stone, vis));
  // Interior: a few frames, a clock and faded curtains (thin, on the walls).
  const frame = (x: number, y: number, z: number, w2: number, h: number, alongX: boolean) =>
    box(x, y, z, alongX ? w2 : 0.04, h, alongX ? 0.04 : w2, 0x3a2a1e, vis);
  out.push(frame(-21, F + 1.8, 9.9, 0.6, 0.45, true), frame(-25.85, F + 1.7, 7.5, 0.5, 0.6, false), frame(-14, F + 1.9, 12.53, 0.4, 0.5, true));
  out.push(cylinder(-17.2, F + 2.1, 6.2, 0.16, 0.04, 0x8a8070, { ...vis, rot: [0, 0, Math.PI / 2], segments: 12 }));
  out.push(box(-24.2, F + 1.6, 4.17, 0.35, 1.5, 0.03, 0x5b3a3a, { ...vis, detail: "fabric" } as Partial<MapShape>), box(-22.8, F + 1.6, 4.17, 0.35, 1.5, 0.03, 0x5b3a3a, { ...vis, detail: "fabric" } as Partial<MapShape>));
  return out;
}

/** Silos: galvanised bands, a rusty band at the base, roof vents. */
function silos(): MapShape[] {
  const out: MapShape[] = [];
  for (let y = 1.6; y < 13; y += 1.5) out.push(cylinder(32, y, -36, 3.53, 0.07, 0x7d8082, { ...vis, segments: 16 }));
  for (let y = 1.4; y < 9; y += 1.5) out.push(cylinder(37.5, y, -27.5, 2.23, 0.07, 0x7d8082, { ...vis, segments: 12 }));
  out.push(cylinder(32, 0.75, -36, 3.55, 0.6, RUSTY, { ...vis, segments: 16 }), cylinder(37.5, 0.35, -27.5, 2.25, 0.5, RUSTY, { ...vis, segments: 12 }));
  out.push(cylinder(32, 16.0, -36, 0.35, 0.5, C.metal, { ...vis, segments: 8 }), cylinder(37.5, 10.75, -27.5, 0.25, 0.35, C.metal, { ...vis, segments: 8 }));
  return out;
}

/** Root cellar: timber posts and beams, shelving with jars along the walls. */
function cellar(): MapShape[] {
  const out: MapShape[] = [];
  const y0 = CELLAR.floorY, y1 = CELLAR.ceilingBottom;
  const r1 = CELLAR.room1, r2 = CELLAR.room2;
  for (const r of [r1, r2]) {
    for (const [x, z] of [[r.minX + 0.15, r.minZ + 0.15], [r.maxX - 0.15, r.minZ + 0.15], [r.minX + 0.15, r.maxZ - 0.15], [r.maxX - 0.15, r.maxZ - 0.15]] as const) {
      out.push(box(x, (y0 + y1) / 2, z, 0.2, y1 - y0, 0.2, C.plankDark));
    }
    for (let x = r.minX + 1.5; x < r.maxX - 0.5; x += 1.8) out.push(box(x, y1 - 0.1, (r.minZ + r.maxZ) / 2, 0.18, 0.18, r.maxZ - r.minZ, C.plankDark, vis));
  }
  // Shelves of preserves on room 2's back wall.
  for (const y of [y0 + 0.9, y0 + 1.5]) {
    out.push(block(r2.minX + 0.4, y, r2.minZ + 0.05, r2.maxX - 0.4, y + 0.04, r2.minZ + 0.35, C.plank, vis));
    // One box around the board and its jars.
    out.push(block(r2.minX + 0.4, y, r2.minZ + 0.05, r2.maxX - 0.4, y + 0.3, r2.minZ + 0.35, C.plank, { visible: false }));
    for (let x = r2.minX + 0.6; x < r2.maxX - 0.5; x += 0.35) out.push(cylinder(x, y + 0.15, r2.minZ + 0.2, 0.07, 0.22, 0x5a6a48, { ...vis, segments: 6 }));
  }
  return out;
}

/** Yard and fields: clutter and signs of abandonment, all away from paths and play routes. */
function yard(): MapShape[] {
  const out: MapShape[] = [];
  // A hand pump beside the well (clear of the sack by it), a mailbox at the lane, an old stacked tyre pile behind the barn.
  out.push(box(-4.7, 0.55, -15.3, 0.12, 1.1, 0.12, C.metal), box(-4.55, 1.05, -15.3, 0.4, 0.08, 0.08, C.metal));
  out.push(box(2.5, 0.55, 21.5, 0.1, 1.1, 0.1, C.plankDark), box(2.5, 1.2, 21.5, 0.45, 0.28, 0.25, RUSTY));
  for (let i = 0; i < 4; i++) out.push(cylinder(27.6 + (i % 2) * 0.2, 0.16 + i * 0.3, -18.4 + (i % 2) * 0.1, 0.42, 0.28, C.dark, { ...vis, segments: 10 }));
  // The tyre pile collides as one box around the whole stack.
  out.push(box(27.7, 0.61, -18.35, 1.0, 1.22, 0.95, C.dark, { visible: false }));
  // Fallen boards and a broken fence rail (lying in the grass by the paddock).
  out.push(box(19.8, 0.04, 11.4, 2.2, 0.06, 0.18, C.fence, { ...vis, rot: [0, 0.4, 0] }), box(20.4, 0.05, 11.9, 1.6, 0.06, 0.2, C.fence, { ...vis, rot: [0, -0.2, 0.04] }));
  // Scattered old crates by the shed (against its wall).
  out.push(box(17.6, 0.3, -42.0, 0.6, 0.6, 0.6, C.plank, { rot: [0, 0.3, 0] }), box(17.6, 0.75, -42.1, 0.45, 0.3, 0.45, C.plankDark, { rot: [0, 0.8, 0] }));
  return out;
}

export function buildDressing(): MapShape[] {
  return [...farmhouse(), ...silos(), ...cellar(), ...yard()];
}
