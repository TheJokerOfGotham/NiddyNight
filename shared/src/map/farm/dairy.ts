import { block, box, cylinder, gableRoof, place, prism, slab, stairs, wall, windowAt } from "../builders.js";
import { C, fenceSegment, hayBale, metalDrum, pallet, shelf, tire } from "../furniture.js";
import type { MapLight, MapShape } from "../types.js";
import { bracedPanel, cornerTrim, foundation, streak, type WallRef } from "../details.js";
import { COW, COWS, cowTrough } from "../../cows.js";
import { DAIRY } from "./layout.js";

/**
 * Abandoned dairy barn, north of the machine shed (east pasture).
 *
 *   main barn     x 56..76, z -80..-67: big open doorway south (always open),
 *                 a back door north, stalls along both long walls, a hayloft
 *                 over the north end with stairs along the east wall
 *   milking room  x 46..56, z -78..-68: open to the main barn and to the west,
 *                 a door south; milking stalls, pipework, a bulk milk tank and
 *                 a wash station
 *   feed room     x 76..84, z -79..-68: open to the main barn, a door south;
 *                 shelves, a grain bin and a storage platform with stairs
 *   outside       a muddy yard with puddles, a manure cart, a cattle pen with
 *                 a water trough and a hay rack, a lean-to over old equipment,
 *                 the rusty bell and a crate stack (interactives.ts)
 *
 * Every room has at least two ways in, and the open doorways mean no room can
 * be shut. Low partitions (1.2-1.3 m) block sight but not reach.
 */

/** Weathered whitewash, stained, with dark timber: different from the red barns from afar. */
const WASH = 0xa39a8a;
const WASH_DIRTY = 0x7d7466;
const ROOF = 0x6e4634; // rusty corrugated iron
const MUD = 0x3f3326;
const PUDDLE = 0x232c35;
const T = 0.3, e = T / 2;

export function buildDairy(): { shapes: MapShape[]; lights: MapLight[] } {
  const out: MapShape[] = [];
  const lights: MapLight[] = [];
  buildMainBarn(out, lights);
  buildMilkingRoom(out, lights);
  buildFeedRoom(out, lights);
  buildOutside(out, lights);
  buildCowStalls(out);
  return { shapes: out, lights };
}

/** The cows' troughs, and what is solid about a cow (CowView draws the animal itself). */
function buildCowStalls(out: MapShape[]): void {
  for (const c of COWS) {
    const t = cowTrough(c), south = c.heading !== 0;
    // The west half of the south side has its old trough already.
    const troughed = south && c.x < 60;
    if (!troughed) out.push(block(t.x - 0.65, 0, south ? -67.6 : t.z - 0.2, t.x + 0.65, 0.55, south ? -67.15 : t.z + 0.2, C.plank));
    out.push(box(t.x, 0.56, south ? -67.38 : t.z, 1.1, 0.02, 0.3, C.hay, { collide: false }));
    const dir = south ? 1 : -1, hide = { visible: false } as const;
    const span = (from: number, to: number, w: number, y0: number, y1: number) => box(c.x, (y0 + y1) / 2, c.z + dir * ((from + to) / 2), w * 2, y1 - y0, Math.abs(to - from), C.dark, hide);
    out.push(span(-COW.back, 0.72, COW.halfWidth, COW.belly, COW.top)); // trunk
    out.push(span(0.72, COW.front - 0.1, 0.18, 0.8, 1.55)); // head and neck
    out.push(span(-0.85, 0.65, 0.3, 0, 0.2)); // nothing rolls or crawls underneath
  }
}

function buildMainBarn(out: MapShape[], lights: MapLight[]): void {
  const a = DAIRY.barn, H = DAIRY.wallH, ly = DAIRY.loftY;
  // South: the big doorway (always open) and two windows. North: the back door and high loft windows.
  out.push(...wall("x", a.maxZ, a.minX - e, a.maxX + e, 0, H, T, WASH, [windowAt(59.5, 1.2, 1.6, 2.4), { from: 64, to: 68, bottom: 0, top: 3.6 }, windowAt(72.5, 1.2, 1.6, 2.4)]));
  out.push(...wall("x", a.minZ, a.minX - e, a.maxX + e, 0, H, T, WASH, [windowAt(59, 1.2, 3.3, 4.2), { from: 64.4, to: 65.6, bottom: 0, top: 2.3 }, windowAt(71, 1.2, 3.3, 4.2)]));
  // West: open doorway to the milking room. East: open doorway to the feed room.
  out.push(...wall("z", a.minX, a.minZ + e, a.maxZ - e, 0, H, T, WASH, [windowAt(-77.5, 1.0, 3.3, 4.2), { from: -73.4, to: -72, bottom: 0, top: 2.4 }]));
  out.push(...wall("z", a.maxX, a.minZ + e, a.maxZ - e, 0, H, T, WASH, [windowAt(-77.5, 1.0, 3.3, 4.2), { from: -69.8, to: -68.4, bottom: 0, top: 2.4 }]));
  for (const [x, z] of [[a.minX, a.minZ], [a.maxX, a.minZ], [a.minX, a.maxZ], [a.maxX, a.maxZ]] as const) out.push(cornerTrim(x, z, 0, H, 0.42, C.plankDark));
  const south: WallRef = { axis: "x", at: a.maxZ, thickness: T, out: 1 }, north: WallRef = { axis: "x", at: a.minZ, thickness: T, out: -1 };
  out.push(foundation(south, a.minX, 64, 0.4, C.stone), foundation(south, 68, a.maxX, 0.4, C.stone), foundation(north, a.minX, 64.4, 0.4, C.stone), foundation(north, 65.6, a.maxX, 0.4, C.stone));
  out.push(...bracedPanel(south, 61.6, 63.95, 0.15, 3.5, C.plankDark, C.plank), ...bracedPanel(south, 68.05, 70.4, 0.15, 3.5, C.plankDark, C.plank));
  // Weathering: rust and damp streaks under the eaves and windows.
  out.push(streak(south, 59.5, 0.5, 0.4, 1.6, WASH_DIRTY), streak(south, 72.5, 0.4, 0.4, 1.6, WASH_DIRTY), streak(south, 57.5, 0.9, 3.2, H, WASH_DIRTY), streak(north, 70, 1.2, 2.6, H, WASH_DIRTY));
  // Gables and the roof (ridge along X), with a ventilator cupola on the ridge: recognisable from afar.
  const w = a.maxZ - a.minZ + T, zc = (a.minZ + a.maxZ) / 2;
  for (const x of [a.minX, a.maxX]) out.push(prism(x, H, zc, w, DAIRY.roofRise - 0.05, T, WASH, [0, Math.PI / 2, 0]));
  out.push(...gableRoof(a, "x", H, DAIRY.roofRise, 0.22, 0.6, ROOF));
  const ridge = H + DAIRY.roofRise;
  out.push(box(66, ridge + 0.4, zc, 1.6, 1.2, 1.6, WASH, { collide: false }), box(66, ridge + 0.4, zc, 1.64, 0.5, 1.64, C.plankDark, { collide: false }));
  out.push(cylinder(66, ridge + 1.35, zc, 1.3, 0.7, ROOF, { segments: 4, radiusTop: 0.05, collide: false }));
  out.push(cylinder(66, ridge + 2.0, zc, 0.03, 0.8, C.dark, { segments: 4, collide: false }));
  // Exposed tie beams across the barn at the eaves, and a ridge beam.
  for (const x of [59.5, 66, 72.5]) out.push(box(x, H - 0.15, zc, 0.22, 0.26, a.maxZ - a.minZ - T, C.plankDark, { collide: false }));
  out.push(box(66, ridge - 0.25, zc, a.maxX - a.minX - T, 0.24, 0.24, C.plankDark, { collide: false }));

  // Floor: trodden dirt and straw (visual; the ground is the floor).
  for (const [x, z, sx, sz] of [[60, -72, 2.2, 1.4], [70.5, -73.5, 1.8, 1.2], [66.5, -69, 1.4, 0.9]] as const) out.push(box(x, 0.012, z, sx, 0.02, sz, C.hay, { collide: false }));

  // Hayloft over the north end, on posts; railing along its edge; stairs up the east wall (rising north).
  const L = DAIRY.loft;
  out.push(...slab(L, ly - 0.22, ly, C.plank));
  for (const x of [61, 66, 71]) out.push(block(x - 0.13, 0, L.maxZ - 0.26, x + 0.13, ly - 0.22, L.maxZ, C.plankDark));
  out.push(box(66, ly - 0.34, L.maxZ - 0.13, L.maxX - L.minX, 0.24, 0.26, C.plankDark, { collide: false }));
  const across: [number, number] = [74.8, 75.8];
  out.push(...stairs("z", -69.8, L.maxZ, across, 0, ly, 11, C.plank));
  out.push(block(L.minX, ly, L.maxZ - 0.1, across[0], ly + 0.95, L.maxZ, C.plankDark));
  out.push(block(across[0] - 0.1, 0.9, -75.4, across[0], ly + 0.95, -69.9, C.plankDark)); // boarded side of the stairs: solid, as it looks
  // Loft: big bales along the back wall (static), leaving the floor in front open to search.
  out.push(...place(hayBale(), 58.2, ly, -79.2), ...place(hayBale(), 58.2, ly + 1, -79.2), ...place(hayBale(), 67.6, ly, -79.2));

  // Stalls under the loft (open fronts) and along the south wall, both sides of the doorway.
  for (const x of [60.5, 64, 68, 71.5]) out.push(block(x - 0.05, 0, L.minZ, x + 0.05, 1.3, -77.3, C.plankDark));
  for (const x of [59.5, 62.5, 69.5, 72.5]) out.push(block(x - 0.05, 0, -69.4, x + 0.05, 1.3, a.maxZ - e, C.plankDark));
  out.push(block(56.15, 0, -67.6, 59.45, 0.55, -67.15, C.plank)); // feed trough along the south wall
  out.push(block(72.55, 0, -67.6, 75.85, 0.55, -67.15, C.plank));
  // A bucket hanging from the loft beam over the aisle (scenery).
  out.push(box(63.5, ly - 0.9, L.maxZ - 0.13, 0.02, 0.7, 0.02, C.twine, { collide: false }));
  out.push(cylinder(63.5, ly - 1.4, L.maxZ - 0.13, 0.13, 0.3, C.metal, { segments: 9, radiusTop: 0.16, collide: false }));
  // Hanging tools on the west wall: a pitchfork, a shovel and a hay fork (scenery).
  for (const [z, head] of [[-70.6, 0.25], [-70.0, 0.3], [-69.4, 0.22]] as const) {
    out.push(box(56.2, 1.25, z, 0.04, 1.5, 0.04, C.plank, { collide: false }), box(56.2, 0.45, z, 0.03, 0.3, head, C.metal, { collide: false }));
  }

  // One weak lamp over the aisle (switched inside the doorway, flickers); a lantern over the doorway outside.
  out.push(box(66, 4.35, -71.5, 0.3, 0.22, 0.3, C.lampWarm, { emissive: true, collide: false, lightGroup: "dairy" }));
  out.push(box(66, 4.75, -71.5, 0.03, 0.6, 0.03, C.dark, { collide: false }));
  lights.push({ pos: [66, 4.0, -71.5], color: 0xffb860, intensity: 11, distance: 15, group: "dairy" });
  out.push(box(66, 4.05, a.maxZ + e + 0.12, 0.18, 0.26, 0.18, C.lampWarm, { emissive: true, collide: false, lightGroup: "dairy" }));
  out.push(block(65.97, 4.18, a.maxZ + e, 66.03, 4.22, a.maxZ + e + 0.2, C.dark, { collide: false }));
  lights.push({ pos: [66, 3.8, -66.3], color: 0xffb060, intensity: 4, distance: 8, group: "dairy" });
}

function buildMilkingRoom(out: MapShape[], lights: MapLight[]): void {
  const m = DAIRY.milking, H = DAIRY.milkingH, east = DAIRY.barn.minX - e;
  out.push(...wall("x", m.minZ, m.minX - e, east, 0, H, T, WASH, [windowAt(51, 1.2, 1.5, 2.3)]));
  out.push(...wall("x", m.maxZ, m.minX - e, east, 0, H, T, WASH, [{ from: 50.4, to: 51.6, bottom: 0, top: 2.3 }, windowAt(54, 1.0, 1.5, 2.3)]));
  out.push(...wall("z", m.minX, m.minZ + e, m.maxZ - e, 0, H, T, WASH, [{ from: -74.4, to: -73, bottom: 0, top: 2.3 }]));
  for (const [x, z] of [[m.minX, m.minZ], [m.minX, m.maxZ]] as const) out.push(cornerTrim(x, z, 0, H, 0.36, C.plankDark));
  const west: WallRef = { axis: "z", at: m.minX, thickness: T, out: -1 }, msouth: WallRef = { axis: "x", at: m.maxZ, thickness: T, out: 1 };
  out.push(foundation(west, m.minZ, -74.4, 0.35, C.stone), foundation(west, -73, m.maxZ, 0.35, C.stone), streak(west, -76, 0.8, 1.0, H, WASH_DIRTY), streak(msouth, 54, 0.4, 0.3, 1.5, WASH_DIRTY));
  out.push(prism(m.minX, H, (m.minZ + m.maxZ) / 2, m.maxZ - m.minZ + T, 1.55, T, WASH, [0, Math.PI / 2, 0]));
  out.push(...gableRoof(m, "x", H, 1.6, 0.2, 0.4, ROOF));
  // Concrete floor with a drain channel.
  out.push(block(m.minX + e, 0, m.minZ + e, east - e, 0.02, m.maxZ - e, C.concrete, { collide: false }));
  out.push(block(m.minX + e, 0.021, -73.9, east - e, 0.025, -73.7, C.dark, { collide: false }));

  // Milking stalls along the north wall: low steel-capped partitions, a vacuum line over them.
  for (const x of [48.4, 51, 53.6]) out.push(block(x - 0.05, 0, m.minZ + e, x + 0.05, 1.2, -76.1, C.plankDark), box(x, 1.22, -77.0, 0.08, 0.04, 1.8, C.metal, { collide: false }));
  out.push(cylinder(51, 2.2, m.minZ + e + 0.12, 0.05, 9.4, C.metal, { segments: 6, rot: [0, 0, Math.PI / 2], collide: false }));
  for (const x of [47.2, 49.7, 52.3, 54.8]) {
    out.push(box(x, 1.75, m.minZ + e + 0.12, 0.05, 0.9, 0.05, C.metal, { collide: false }));
    // An old milking unit on the wall of each stall: pulsator box and a claw on a hose.
    out.push(box(x, 1.25, m.minZ + e + 0.12, 0.28, 0.22, 0.18, C.metal, { collide: false }), box(x + 0.1, 0.95, m.minZ + e + 0.14, 0.04, 0.45, 0.04, C.dark, { collide: false }));
  }
  // Bulk milk tank in the south-east corner: steel, on legs.
  out.push(cylinder(53.3, 1.1, -70.2, 0.85, 3.0, 0xa9aeb0, { segments: 12, rot: [0, 0, Math.PI / 2] }));
  for (const x of [52.2, 54.4]) out.push(block(x - 0.06, 0, -70.3, x + 0.06, 0.3, -70.1, C.metal, { collide: false }));
  out.push(cylinder(53.3, 2.0, -70.2, 0.25, 0.12, C.metal, { segments: 8, collide: false }));
  // Wash station against the west wall: counter, basin, a tap, and the pipe that leaks into a puddle.
  out.push(block(m.minX + e, 0, -71.6, 46.85, 0.9, -69.4, C.concrete));
  out.push(block(46.3, 0.9, -71.2, 46.75, 0.92, -69.8, C.metal, { collide: false }));
  out.push(box(46.25, 1.25, -70.5, 0.06, 0.4, 0.06, C.metal, { collide: false }));
  out.push(box(46.36, 1.42, -70.5, 0.2, 0.05, 0.05, C.metal, { collide: false }), box(46.44, 1.385, -70.5, 0.04, 0.05, 0.04, C.metal, { collide: false })); // its spout (DeviceView runs the water)
  out.push(cylinder(46.25, 1.9, -75.5, 0.05, 1.8, C.rust, { segments: 6, collide: false }));
  out.push(box(46.3, 1.0, -75.5, 0.03, 0.03, 0.03, 0x7fa3c0, { collide: false })); // a drip
  out.push(cylinder(46.9, 0.026, -75.4, 0.55, 0.008, PUDDLE, { segments: 10, collide: false }));

  out.push(box(51, 2.95, -73, 0.2, 0.12, 0.2, C.lampWarm, { emissive: true, collide: false, lightGroup: "dairy" }));
  lights.push({ pos: [51, 2.7, -73], color: 0xffc070, intensity: 7, distance: 10, group: "dairy" });
}

function buildFeedRoom(out: MapShape[], lights: MapLight[]): void {
  const f = DAIRY.feed, H = DAIRY.feedH, west = DAIRY.barn.maxX + e, py = DAIRY.platformY;
  out.push(...wall("x", f.minZ, west, f.maxX + e, 0, H, T, WASH));
  out.push(...wall("x", f.maxZ, west, f.maxX + e, 0, H, T, WASH, [{ from: 79.6, to: 80.8, bottom: 0, top: 2.3 }]));
  out.push(...wall("z", f.maxX, f.minZ + e, f.maxZ - e, 0, H, T, WASH, [windowAt(-71, 1.0, 1.5, 2.3)]));
  for (const [x, z] of [[f.maxX, f.minZ], [f.maxX, f.maxZ]] as const) out.push(cornerTrim(x, z, 0, H, 0.36, C.plankDark));
  const fe: WallRef = { axis: "z", at: f.maxX, thickness: T, out: 1 };
  out.push(foundation(fe, f.minZ, f.maxZ, 0.35, C.stone), streak(fe, -71, 0.4, 0.3, 1.5, WASH_DIRTY));
  out.push(prism(f.maxX, H, (f.minZ + f.maxZ) / 2, f.maxZ - f.minZ + T, 1.55, T, WASH, [0, Math.PI / 2, 0]));
  out.push(...gableRoof(f, "x", H, 1.6, 0.2, 0.4, ROOF));
  out.push(block(west + e, 0, f.minZ + e, f.maxX - e, 0.02, f.maxZ - e, C.floorWood, { collide: false }));

  // Storage platform along the north wall, on posts; railing; stairs up the east wall (rising north).
  const P = DAIRY.platform;
  out.push(...slab(P, py - 0.18, py, C.plank));
  for (const x of [78.5, 81]) out.push(block(x - 0.1, 0, P.maxZ - 0.2, x + 0.1, py - 0.18, P.maxZ, C.plankDark));
  const across: [number, number] = [82.75, 83.75];
  out.push(...stairs("z", -72.9, P.maxZ, across, 0, py, 7, C.plank));
  out.push(block(P.minX, py, P.maxZ - 0.1, across[0], py + 0.95, P.maxZ, C.plankDark));
  // Shelves on the west wall, a grain bin in the middle (blocks sight across the room).
  out.push(...place(shelf(2.4), west + e + 0.05, 0, -73.8, Math.PI / 2));
  out.push(block(79.0, 0, -75.6, 80.4, 1.5, -74.4, C.plankDark), block(78.95, 1.5, -75.65, 80.45, 1.58, -74.35, C.plank));
  out.push(...place(pallet(), 81.7, 0, -70.6, 0.1), box(81.7, 0.4, -70.6, 1.0, 0.48, 0.8, C.burlap)); // pallet of feed

  out.push(box(80, 3.15, -72.5, 0.18, 0.2, 0.18, C.lampWarm, { emissive: true, collide: false, lightGroup: "dairy" }));
  lights.push({ pos: [80, 2.9, -72.5], color: 0xffb060, intensity: 6, distance: 9, group: "dairy" });
}

function buildOutside(out: MapShape[], _lights: MapLight[]): void {
  // Puddles and scattered hay in the muddy yard (the mud itself is a ground patch).
  for (const [x, z, r] of [[63, -62.4, 0.9], [69.6, -60.5, 0.7], [60.4, -65.4, 0.55], [71.8, -65.6, 0.6]] as const) {
    out.push(cylinder(x, 0.008, z, r, 0.008, PUDDLE, { segments: 9, collide: false }));
  }
  for (const [x, z, rot] of [[65, -64, 0.4], [67.4, -61.6, -0.7], [61.6, -60.5, 1.2]] as const) out.push(box(x, 0.012, z, 0.9, 0.02, 0.5, C.hay, { collide: false, rot: [0, rot, 0] }));
  out.push(block(DAIRY.yard.minX, 0.003, DAIRY.yard.minZ, DAIRY.yard.maxX, 0.005, DAIRY.yard.maxZ, MUD, { collide: false }));

  // Manure cart: a box bed on two wheels with its shafts down.
  const cart: MapShape[] = [
    box(0, 0.75, 0, 1.0, 0.5, 1.6, C.plankDark),
    box(0, 0.98, 0, 0.9, 0.04, 1.5, 0x3a2e22, { collide: false }),
    cylinder(-0.6, 0.45, 0.1, 0.45, 0.1, C.dark, { segments: 10, rot: [0, 0, Math.PI / 2] }),
    cylinder(0.6, 0.45, 0.1, 0.45, 0.1, C.dark, { segments: 10, rot: [0, 0, Math.PI / 2] }),
    box(-0.35, 0.3, -1.25, 0.06, 0.06, 1.0, C.plank, { collide: false }),
    box(0.35, 0.3, -1.25, 0.06, 0.06, 1.0, C.plank, { collide: false }),
  ];
  out.push(...place(cart, 59.4, 0, -65.4, 0.35));
  // A loose sign by the track, on its post.
  out.push(box(57.6, 0.9, -59.6, 0.12, 1.8, 0.12, C.plankDark), box(57.6, 1.6, -59.62, 1.1, 0.45, 0.05, C.plank, { collide: false, rot: [0, 0, 0.12] }));

  // Cattle pen east of the yard: fences with wide gaps, a water trough and a hay rack against the feed room.
  out.push(...place(fenceSegment(6), 77, 0, -63, Math.PI / 2), ...place(fenceSegment(6), 84, 0, -58.6));
  out.push(block(82.1, 0, -62.4, 84.9, 0.6, -61.6, C.metal), block(82.2, 0.5, -62.3, 84.8, 0.55, -61.7, PUDDLE, { collide: false }));
  out.push(block(81.4, 0, -67.85, 83.2, 1.3, -67.2, C.plankDark), block(81.45, 1.0, -67.8, 83.15, 1.35, -67.25, C.hay, { collide: false }));

  // Lean-to against the milking room's south wall, over old equipment.
  const mz = DAIRY.milking.maxZ + e;
  for (const x of [46.4, 50.1, 53.8]) out.push(block(x - 0.1, 0, -63.8, x + 0.1, 2.45, -63.6, C.plankDark));
  out.push({ kind: "box", pos: [50.1, 2.75, (mz - 63.6) / 2 + 0.2], size: [8.2, 0.1, -63.6 - mz + 0.8], rot: [-0.11, 0, 0], color: ROOF });
  // An old harrow (low frame with tines) and a drum and tyres under it.
  out.push(block(47.2, 0, -66.6, 49.6, 0.25, -65.2, C.rust), ...[47.6, 48.4, 49.2].map((x) => box(x, 0.35, -65.9, 0.06, 0.2, 1.3, C.rust, { collide: false })));
  out.push(...place(metalDrum(), 53.3, 0, -67.2), ...place(tire(), 52.4, 0, -64.6), ...place(tire(), 52.4, 0.32, -64.6, 0.6));
}
