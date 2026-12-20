import type { PropInstance } from "../../props/types.js";
import { rect } from "../geometry.js";
import type { PropSlot, Rect } from "../types.js";
import { BARN, CELLAR, DAIRY, HOUSE, STABLE } from "./layout.js";

/**
 * Where every transformable prop stands by default (its authored pose), and
 * where else it may stand in a given match (Milestone 8 seeded placement, see
 * shared/src/props/placement.ts). Instances are numbered in order; the number
 * is the prop's unique id (also its index in the room's prop array).
 *
 * Placement rules (checked by tests/map-validation.ts for the authored poses
 * and for many seeds): each prop's collision cylinder rests on a surface,
 * touches no wall/furniture/other prop, and leaves the walking routes clear.
 *
 * Variation per entry (defaults by where it stands):
 *   outdoors      jitter 0.6 m, any rotation
 *   indoors       jitter 0.25 m, ±0.6 rad
 *   `top`         on furniture or a shelf: no jitter, ±0.3 rad
 *   `corn`        in a corn path or clearing: no jitter (paths are narrow), any rotation
 *   `alt`         extra anchors at the same height: [x, z, yaw?]
 *   `zone`        or anywhere in this rectangle at the same height
 */
const F = HOUSE.floorY, AT = HOUSE.atticFloor, LOFT = BARN.loftY, CF = CELLAR.floorY, SL = STABLE.loftY;
const DL = DAIRY.loftY, DP = DAIRY.platformY;

interface Opts { top?: boolean; corn?: boolean; indoor?: boolean; alt?: Array<[number, number, number?]>; zone?: Rect; jitter?: number; spin?: number }
type Entry = [type: string, x: number, y: number, z: number, yaw?: number, opts?: Opts];

const IN: Opts = { indoor: true };
const ORCHARD_GROUND = rect(-2, 40, -82, -50);

const placements: Entry[] = [
  // --- Farmhouse ---
  ["chair", -12.4, F, 5.5, Math.PI, { ...IN, jitter: 0.1 }], // kitchen, at the table
  ["chair", -10.9, F, 6.4, Math.PI / 2, { ...IN, jitter: 0.1 }], // kitchen, table end
  ["chair", -21.5, AT, 11.7, 2.4, IN], // attic
  ["table", -16.2, F, 15.2, 0.1, { ...IN, jitter: 0.15 }], // bedroom 2
  ["table", -24.4, AT, 11.6, -0.2, IN], // attic
  ["flower_pot", -20.9, F, 3.55, 0, { indoor: true, jitter: 0.1 }], // porch, left of the door
  ["flower_pot", -18.3, F, 3.55, 1.1, { indoor: true, jitter: 0.1 }], // porch, right of the door
  ["flower_pot", -17.55, F, 4.55, 0.4, IN], // living room corner
  ["table_lamp", -23.25, F + 0.6, 15.55, 0.3, { top: true }], // bedroom 1, on the nightstand
  ["table_lamp", -20.0, F + 0.9, 15.6, -0.2, { top: true }], // bedroom 1, on the dresser
  ["bucket", -8.65, F, 4.65, 0, IN], // kitchen corner
  ["bucket", -9.2, F, 15.4, 0.8, IN], // bathroom
  ["wooden_box", -15.0, AT, 11.6, 0.15, IN], // attic

  // --- Barn ---
  ["hay_bale", 13.5, 0, 2.3, Math.PI / 2, { ...IN, jitter: 0.15 }], // stall
  ["hay_bale", 22.2, LOFT, -6.2, 0.3, IN], // hayloft
  ["hay_bale", 19.5, 0, 6.8, 0.6, { alt: [[23.5, 7.4, 0.2]] }], // paddock, outside the barn's south wall
  ["barrel", 21.2, 0, -14.6, 0, IN],
  ["barrel", 22.1, 0, -14.9, 0.5, IN],
  ["barrel", 10.5, 0, 3.2, 0, IN], // stall
  ["crate", 8.3, 0, -12.4, 0.2, IN],
  ["crate", 19.0, 0, -1.8, -0.3, IN],
  ["watering_can", 24.9, 0.9, -8.5, Math.PI / 2, { top: true }], // on the workbench
  ["stool", 23.6, 0, -8.0, 0, IN], // by the workbench
  ["stool", 8.2, 0, 1.4, 0.7, IN], // by the stalls
  ["bucket", 7.0, 0, 0.4, 0, IN],
  ["sack", 7.2, 0, -10.5, 0, IN],
  ["wheelbarrow", 18.0, 0, 1.6, 1.2, IN],

  // --- Yard, backyard and paddock ---
  ["drum", -6.5, 0, 3.0, 0, { jitter: 0.3 }], // by the farmhouse (the browser tests copy this one)
  ["barrel", 13.4, 0, 5.2], // along the barn's south side
  ["tire", 4.6, 0, -11.6, 0, { alt: [[4.4, -14.6]] }], // against the barn
  ["tire", -9.5, 0, -9.0],
  ["wheelbarrow", -6.3, 0, 14.0, 0.4], // clear of the truck's way out
  ["watering_can", -26.2, 0, 17.6, 1.2], // garden beds
  ["wooden_box", -14.0, 0, 20.0, 0.3], // by the outhouse
  ["sack", -4.4, 0, -16.2, 0.5], // by the well

  // --- Silo yard ---
  ["drum", 33.5, 0, -24.5],
  ["drum", 34.4, 0, -25.0, 0.7],
  ["drum", 33.7, 0, -25.5, 1.9],
  ["tire", 28.6, 0, -31.6],
  ["barrel", 23.6, 0, -45.2, 0, IN], // lean-to shed
  ["barrel", 22.7, 0, -45.3, 1.0, IN],
  ["barrel", 23.6, 0, -44.3, 2.0, IN],
  ["sack", 19.6, 0, -42.9, 0.4, IN],
  ["stool", 18.4, 0, -43.0, 0, IN],
  ["wooden_box", 24.2, 0, -43.0, -0.4, IN],
  ["crate", 38.4, 0, -40.8, 0.25],

  // --- Cornfield clearings ---
  ["hay_bale", -37.0, 0, -20.75, 0.2, { corn: true }], // cart clearing
  ["sack", -37.2, 0, -24.8, 2.2, { corn: true }],
  ["bucket", -22.6, 0, -33.4, 0, { corn: true, alt: [[-19.2, -33.0]] }], // scarecrow clearing

  // --- Root cellar (room 1) ---
  ["barrel", -28.0, CF, -3.6, 0, IN],
  ["barrel", -28.9, CF, -3.6, 0.6, IN],
  ["barrel", -28.0, CF, -8.4, 1.3, IN],
  ["sack", -32.6, CF, -3.5, 1.0, IN],
  ["wooden_box", -29.5, CF, -8.5, 0.5, IN],

  // ============================== Milestone 8 ==============================
  // --- More in the old areas (the new types) ---
  ["toolbox", 24.9, 0.9, -7.6, Math.PI / 2, { top: true }], // barn workbench, beside the watering can
  ["milk_can", 13.5, 0, 0.9, 0, { ...IN, alt: [[10.4, 1.4]] }], // barn stall
  ["bench", -4.6, 0, 8.4, 0.1, { jitter: 0.4, spin: 0.5 }], // yard, by the woodpile
  ["log_stump", -6.0, 0, 11.0, 0, { jitter: 0.3 }], // woodpile
  ["log_stump", -5.9, 0, 12.4, 1.0, { jitter: 0.3 }],
  ["keg", -18.6, CF, -4.0, 0.3, IN], // root cellar, room 2, beside the root bins
  ["rocking_chair", -19.6, F, 9.2, Math.PI / 2, { ...IN, jitter: 0.15 }], // living room, by the bookshelf
  ["propane_tank", 39.2, 0, -24.5, 0, { alt: [[40.6, -29.8]] }], // silo yard
  ["gas_can", 16.8, 0, -27.0, 0.8, { alt: [[18.0, -38.0]] }],
  ["pumpkin", -19.2, 0, -36.8, 0, { corn: true, alt: [[-23.0, -36.8]] }], // scarecrow clearing

  // --- North cornfield ---
  ["sack", -27.0, 0, -51.0, 0.4, { corn: true }], // the dead end in the middle
  ["pumpkin", -29.0, 0, -63.0, 0, { corn: true, alt: [[-29.0, -67.0], [-25.0, -62.9]] }], // irrigation-pump clearing
  ["pumpkin", -29.2, 0, -67.1, 1.2, { corn: true, alt: [[-25.2, -63.2]] }],
  ["hay_bale", -25.0, 0, -67.2, 0.1, { corn: true }],
  ["apple_basket", -29.0, 0, -65.0, 0, { corn: true }], // beside the irrigation pump

  // --- Orchard ---
  ["apple_basket", 2.0, 0, -77.0, 0, { zone: ORCHARD_GROUND }],
  ["apple_basket", 11.5, 0, -75.5, 0.6, { zone: ORCHARD_GROUND }],
  ["apple_basket", 27.5, 0, -63.6, 1.1, { zone: ORCHARD_GROUND }],
  ["apple_basket", 36.5, 0, -57.8, 2.0, { zone: ORCHARD_GROUND }],
  ["apple_basket", 6.8, 0, -56.5, 0.3, { zone: ORCHARD_GROUND }],
  ["pumpkin", -2.0, 0, -62.5, 0.5, { alt: [[-2.2, -52.0], [-2.0, -74.0]] }],
  ["pumpkin", 31.0, 0, -66.0, 2.2, { alt: [[26.0, -70.0]] }],
  ["log_stump", 25.0, 0, -58.0, 0.2, { alt: [[33.0, -52.0]] }],
  ["log_stump", 3.5, 0, -70.2, 1.4, { alt: [[1.0, -66.0]] }],
  ["log_stump", 38.0, 0, -64.5, 0.6, { alt: [[38.6, -52.5]] }],
  ["keg", 7.2, 0, -66.9, 0.4, IN], // press shed
  ["bench", 27.5, 0, -78.5, Math.PI / 2, { jitter: 0.2, spin: 0.2 }], // beside the pickers' hut
  ["oil_lantern", 12.9, 0.9, -62.0, 0.3, { top: true }], // on the press-shed table
  ["saw_horse", 15.6, 0, -69.2, 1.4, { alt: [[24.6, -68.6, 0.2]] }],

  // --- Stable ---
  ["feed_trough", 55.9, 0, -6.8, 0, { ...IN, jitter: 0.1, spin: 0.1 }], // stall
  ["milk_can", 58.2, 0, -7.2, 0, { ...IN, alt: [[58.4, -5.4]] }], // stall
  ["bucket", 56.5, 0, -5.0, 0.4, IN],
  ["hay_bale", 55.6, 0, 6.6, 0, { ...IN, jitter: 0.15 }],
  ["anvil", 63.5, 0, 6.2, 0.3, IN],
  ["saw_horse", 66.4, 0, 6.4, 0.1, { ...IN, jitter: 0.15 }],
  ["sack", 68.9, 0, 7.0, 0.9, IN],
  ["toolbox", 68.9, 0.9, -1.2, Math.PI / 2, { top: true }], // on the workbench
  ["stool", 67.6, 0, -0.6, 0.3, IN],
  ["keg", 57.6, 0, 6.6, 1.5, IN],
  ["bucket", 53.2, 0, -2.9, 0, IN],
  ["oil_lantern", 65.2, SL, 0.9, 0, IN], // loft
  ["milk_can", 67.0, SL, -2.6, 0.4, IN], // loft
  ["wooden_box", 66.0, SL, -6.6, 0.2, IN], // loft

  // --- Machine shed ---
  ["gas_can", 64.6, 0, -53.3, 0.2, IN],
  ["gas_can", 70.2, 0, -53.3, -0.3, IN],
  ["propane_tank", 61.0, 0, -49.0, 0, IN],
  ["propane_tank", 61.6, 0, -48.4, 0.7, IN],
  ["tire", 63.0, 0, -50.6, 0, IN],
  ["paint_can", 65.6, 1.125, -53.4, 0, { top: true }], // on the shelf
  ["paint_can", 67.4, 0.425, -53.4, 0.8, { top: true }],
  ["toolbox", 73.8, 0, -45.5, 0.4, IN],
  ["drum", 70.5, 0, -45.4, 0, IN],

  // --- Pasture ---
  ["feed_trough", 78.0, 0, -17.4, 0.1, { jitter: 0.3, spin: 0.4 }], // under the water tower
  ["hay_bale", 85.0, 0, -6.5, 1.6, { alt: [[83.0, -3.0, 0.4]] }],
  ["log_stump", 47.5, 0, -38.5, 0],
  ["milk_can", 51.6, 0, -43.6, 0, { alt: [[45.6, -43.2]] }],
  ["bench", 77.0, 0, 16.5, 0, { jitter: 0.3, spin: 0.3 }], // by the coop
  ["bucket", 73.2, 0, 12.0, 0.3],
  ["wheelbarrow", 46.2, 0, 7.0, 2.4],
  ["pumpkin", 46.5, 0, 12.0, 0.3, { alt: [[46.0, 4.0]] }],
  ["pumpkin", 47.3, 0, 13.3, 1.9],
  ["tire", 83.0, 0, 5.0, 0],
  ["gas_can", 80.6, 0, -27.6, 1.1],
  ["sack", 57.5, 0, -36.5, 0.2],
  ["sack", 58.2, 0, -37.4, 1.4],

  // ============================== Prop variety ==============================
  // --- Farmhouse: a clock, a cupboard and a rocking horse; more in the attic ---
  ["grandfather_clock", -17.5, F, 5.7, Math.PI / 2, { ...IN, jitter: 0.1, spin: 0.1 }], // living room, against the kitchen wall
  ["cupboard", -10.4, F, 4.6, Math.PI, { ...IN, jitter: 0.15, spin: 0.1 }], // kitchen, beside the counter
  ["rocking_horse", -15.0, F, 13.2, 0.3, IN], // bedroom 2 (the children's room)
  ["cupboard", -16.5, AT, 12.0, 0, { ...IN, jitter: 0.15, spin: 0.15 }], // attic
  ["grandfather_clock", -20.5, AT, 11.0, 0, { ...IN, jitter: 0.1, spin: 0.15 }], // attic, an old one put away

  // --- Barns, sheds and storage: ladders, a bench, watering cans ---
  ["ladder", 11.8, 0, -11.0, 0.2, IN], // barn, past the crates (clear of the gap beside them)
  ["bench", 13.5, 0, -13.6, 0, { ...IN, jitter: 0.15, spin: 0.2 }], // barn
  ["ladder", 61.1, 0, 6.3, Math.PI, IN], // stable
  ["ladder", 75.2, 0, -50.5, 1.5, IN], // machine shed
  ["ladder", 21.3, 0, -45.4, 0, IN], // silo yard lean-to
  ["watering_can", 4.1, 0, -3.5, 1.0, { jitter: 0.3 }], // outside the barn's west door
  ["watering_can", 52.8, 0, 7.3, 0.2, { jitter: 0.3 }], // outside the stable
  ["drum", 71.5, 0, -2.0, 0, { jitter: 0.3 }], // behind the stable

  // --- Fields and open farmland: scarecrows, round bales, a tyre ---
  ["scarecrow", -19.3, 0, -34.9, 0.3, { corn: true }], // scarecrow clearing, beside the old one
  ["scarecrow", -41.0, 0, -25.0, 0.8, { corn: true }], // cart clearing
  ["scarecrow", 68.0, 0, -30.0, 0.5], // pasture
  ["scarecrow", 21.7, 0, -56.0, 1.0, { jitter: 0.4 }], // orchard
  ["round_bale", 79.3, 0, -10.4, 0, { alt: [[83.3, -12.0]] }], // pasture, under the water tower
  ["round_bale", 83.3, 0, -12.0, 0.6],
  ["round_bale", 27.5, 0, 9.0, 0], // paddock
  ["tire", 72.0, 0, -12.0, 0], // pasture

  // --- Birdhouses: garden, orchard, by the coop ---
  ["birdhouse", -24.5, 0, 19.5, 0.4, { jitter: 0.3 }],
  ["birdhouse", 12.0, 0, -52.0, 1.0, { jitter: 0.3 }],
  ["birdhouse", 79.5, 0, 14.0, 2.0, { jitter: 0.3 }],

  // ============================== Dairy barn ==============================
  // Every type here has a twin nearby, so a copy always has something to blend in with.
  // --- Main barn: stalls under the loft ---
  ["feed_trough", 58.3, 0, -79.1, 0, IN],
  ["milking_stool", 59.8, 0, -78.1, 0.4, IN],
  ["bucket", 59.9, 0, -79.2, 0, IN],
  ["big_churn", 69.8, 0, -79.2, 0, IN],
  ["milk_can", 70.7, 0, -78.6, 0.5, IN],
  ["hay_bale", 73.5, 0, -79.1, 0, IN],
  // --- Main barn: south stalls and the aisle ---
  ["feed_trough", 61.0, 0, -68.2, 0, IN],
  ["milk_crate", 60.1, 0, -69.4, 0.2, IN],
  ["milk_crate", 61.9, 0, -69.3, -0.3, IN],
  ["rubber_boot", 73.1, 0, -69.2, 0.6, IN],
  ["bucket", 73.6, 0, -68.6, 0, IN],
  ["barrel", 56.7, 0, -71.2, 0, IN],
  ["ladder", 57.1, 0, -76.2, Math.PI / 2, IN],
  ["bench", 66.0, 0, -74.2, 0, { ...IN, jitter: 0.15, spin: 0.2 }],
  ["wheelbarrow", 69.6, 0, -71.2, 2.6, IN],
  ["sack", 72.6, 0, -73.6, 0.3, IN],
  // --- Hayloft ---
  ["hay_bale", 61.2, DL, -78.9, 0, IN],
  ["hay_bale", 63.3, DL, -77.4, 1.2, IN],
  ["milk_can", 72.6, DL, -79.2, 0, IN],
  ["wooden_box", 70.6, DL, -79.3, 0.2, IN],
  ["oil_lantern", 65.2, DL, -79.4, 0.3, IN],
  // --- Milking room ---
  ["milking_stool", 49.0, 0, -76.4, 0, IN],
  ["milking_stool", 50.3, 0, -76.3, 0.8, IN],
  ["bucket", 49.7, 0, -77.2, 0.3, IN],
  ["milk_can", 54.6, 0, -77.3, 0, IN],
  ["milk_can", 55.3, 0, -76.8, 1.0, IN],
  ["wash_basin", 47.9, 0, -69.0, 0, IN],
  ["hose_coil", 49.4, 0, -69.0, 0.4, IN],
  ["milk_crate", 55.2, 0, -75.4, 0.1, IN],
  ["big_churn", 48.6, 0, -70.6, 0, IN],
  // --- Feed room ---
  ["sack", 77.2, 0, -78.3, 0.2, IN],
  ["sack", 78.1, 0, -78.4, -0.4, IN],
  ["barrel", 83.2, 0, -69.0, 0, IN],
  ["barrel", 82.3, 0, -69.2, 0.5, IN],
  ["toolbox", 77.0, 0, -71.4, 0.3, IN],
  ["cupboard", 79.75, 0, -76.4, Math.PI, { ...IN, jitter: 0.1, spin: 0.1 }],
  ["pallet", 78.8, 0, -72.0, 0.1, IN],
  ["sack", 77.4, DP, -78.45, 0, IN],
  ["milk_crate", 79.4, DP, -78.5, 0.2, IN],
  ["oil_lantern", 81.6, DP, -78.5, 0, IN],
  // --- Yard, pen and lean-to ---
  ["wheelbarrow", 69.0, 0, -59.6, 1.9],
  ["drum", 61.0, 0, -58.6, 0],
  ["tire", 69.8, 0, -65.6, 0],
  ["milk_can", 64.4, 0, -65.6, 0.3],
  ["hay_bale", 73.6, 0, -62.6, 0.9],
  ["feed_trough", 80.4, 0, -62.2, Math.PI / 2, { jitter: 0.3, spin: 0.4 }],
  ["bucket", 83.4, 0, -63.8, 0],
  ["rubber_boot", 78.6, 0, -60.8, 2.0],
  ["round_bale", 85.0, 0, -65.0, 0],
  ["pallet", 55.4, 0, -65.2, 0.3, IN],
  ["gas_can", 50.8, 0, -66.9, 0.2, IN],
  ["hose_coil", 46.6, 0, -64.6, 0, IN],
  // --- Behind the barn ---
  ["barrel", 70.5, 0, -81.7, 0],
  ["crate", 59.0, 0, -81.8, 0.3],
  ["wash_basin", 74.0, 0, -82.0, 0],
];

export const FARM_PROPS: PropInstance[] = placements.map(([type, x, y, z, yaw = 0], id) => ({ id, type, pos: [x, y, z], yaw }));

/** Seeded-placement slots (one per prop, same order). */
export const FARM_PROP_SLOTS: PropSlot[] = placements.map(([, x, y, z, yaw = 0, o = {}]) => {
  const outdoor = !o.indoor && !o.top && !o.corn;
  const jitter = o.jitter ?? (o.top || o.corn ? 0 : outdoor ? 0.6 : 0.25);
  const spin = o.spin ?? (o.top ? 0.3 : o.corn || outdoor ? Math.PI : 0.6);
  const anchors = [{ pos: [x, y, z] as [number, number, number], yaw }, ...(o.alt ?? []).map(([ax, az, ayaw]) => ({ pos: [ax, y, az] as [number, number, number], yaw: ayaw ?? yaw }))];
  return { anchors, jitter, spin, ...(o.zone ? { zone: { rect: o.zone, y } } : {}) };
});
