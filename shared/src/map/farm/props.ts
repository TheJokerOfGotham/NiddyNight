import type { PropInstance } from "../../props/types.js";
import { BARN, CELLAR, HOUSE } from "./layout.js";

/**
 * Where every transformable prop starts. Instances are numbered in order; the
 * number is the prop's unique id (also its index in the room's prop array).
 * Several of these replaced static furniture that used to stand in the same
 * spot (kitchen and attic chairs, loose barrels), so the world looks the same
 * but those objects are now props.
 *
 * Placement rules (checked by tests/map-validation.ts): each prop's collision
 * cylinder rests on a surface, touches no wall/furniture/other prop, and
 * leaves the walking routes clear.
 */
const F = HOUSE.floorY, AT = HOUSE.atticFloor, LOFT = BARN.loftY, CF = CELLAR.floorY;

const placements: Array<[type: string, x: number, y: number, z: number, yaw?: number]> = [
  // --- Farmhouse ---
  ["chair", -12.4, F, 5.5, Math.PI], // kitchen, at the table
  ["chair", -10.9, F, 6.4, Math.PI / 2], // kitchen, table end
  ["chair", -21.5, AT, 11.7, 2.4], // attic
  ["table", -16.2, F, 15.2, 0.1], // bedroom 2
  ["table", -24.4, AT, 11.6, -0.2], // attic
  ["flower_pot", -20.9, F, 3.55], // porch, left of the door
  ["flower_pot", -18.3, F, 3.55, 1.1], // porch, right of the door
  ["flower_pot", -17.55, F, 4.55, 0.4], // living room corner
  ["table_lamp", -23.25, F + 0.6, 15.55, 0.3], // bedroom 1, on the nightstand
  ["table_lamp", -20.0, F + 0.9, 15.6, -0.2], // bedroom 1, on the dresser
  ["bucket", -8.65, F, 4.65], // kitchen corner
  ["bucket", -9.2, F, 15.4, 0.8], // bathroom
  ["wooden_box", -15.0, AT, 11.6, 0.15], // attic

  // --- Barn ---
  ["hay_bale", 13.5, 0, 2.3, Math.PI / 2], // stall
  ["hay_bale", 22.2, LOFT, -6.2, 0.3], // hayloft
  ["hay_bale", 19.5, 0, 6.8, 0.6], // paddock, outside the barn's south wall
  ["barrel", 21.2, 0, -14.6],
  ["barrel", 22.1, 0, -14.9, 0.5],
  ["barrel", 10.5, 0, 3.2], // stall
  ["crate", 8.3, 0, -12.4, 0.2],
  ["crate", 19.0, 0, -1.8, -0.3],
  ["watering_can", 24.9, 0.9, -8.5, Math.PI / 2], // on the workbench
  ["stool", 23.6, 0, -8.0], // by the workbench
  ["stool", 8.2, 0, 1.4, 0.7], // by the stalls
  ["bucket", 7.0, 0, 0.4],
  ["sack", 7.2, 0, -10.5],
  ["wheelbarrow", 18.0, 0, 1.6, 1.2],

  // --- Yard, backyard and paddock ---
  ["drum", -6.5, 0, 3.0], // by the farmhouse
  ["barrel", 13.4, 0, 5.2], // along the barn's south side
  ["tire", 4.6, 0, -11.6], // against the barn
  ["tire", -9.5, 0, -9.0],
  ["wheelbarrow", -5.4, 0, 13.9, 0.4], // by the woodpile
  ["watering_can", -26.2, 0, 17.6, 1.2], // garden beds
  ["wooden_box", -14.0, 0, 20.0, 0.3], // by the outhouse
  ["sack", -4.4, 0, -16.2, 0.5], // by the well

  // --- Silo yard ---
  ["drum", 33.5, 0, -24.5],
  ["drum", 34.4, 0, -25.0, 0.7],
  ["drum", 33.7, 0, -25.5, 1.9],
  ["tire", 28.6, 0, -31.6],
  ["barrel", 23.6, 0, -45.2], // lean-to shed
  ["barrel", 22.7, 0, -45.3, 1.0],
  ["barrel", 23.6, 0, -44.3, 2.0],
  ["sack", 19.6, 0, -42.9, 0.4],
  ["stool", 18.4, 0, -43.0],
  ["wooden_box", 24.2, 0, -43.0, -0.4],
  ["crate", 38.4, 0, -40.8, 0.25],

  // --- Cornfield clearings ---
  ["hay_bale", -37.0, 0, -20.75, 0.2], // cart clearing
  ["sack", -37.2, 0, -24.8, 2.2],
  ["bucket", -22.6, 0, -33.4], // scarecrow clearing

  // --- Root cellar (room 1) ---
  ["barrel", -28.0, CF, -3.6],
  ["barrel", -28.9, CF, -3.6, 0.6],
  ["barrel", -28.0, CF, -8.4, 1.3],
  ["sack", -32.6, CF, -3.5, 1.0],
  ["wooden_box", -29.5, CF, -8.5, 0.5],
];

export const FARM_PROPS: PropInstance[] = placements.map(([type, x, y, z, yaw = 0], id) => ({ id, type, pos: [x, y, z], yaw }));
