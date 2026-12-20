import { block, box, cylinder } from "../builders.js";
import { C } from "../furniture.js";
import type { DeviceDef, DoorDef, Interactives, MapShape, Vec3 } from "../types.js";
import { HOUSE } from "./layout.js";

/**
 * Milestone 6 interactives on the farm: hinged doors, light switches and
 * distraction devices. Plain data, shared by the server (colliders, rules) and
 * the client (meshes, prompts, sounds).
 *
 *   doors      farmhouse front, farmhouse west, bedroom 1, barn east, barn north,
 *              stable side door (Milestone 8), dairy barn back door, milking
 *              room and feed room doors
 *              (the farmhouse east door and the barn's big west doors stay open
 *              archways, so no building can ever be sealed)
 *   switches   farmhouse breaker (porch), barn light (inside the big doors),
 *              silo floodlight (on its pole), pasture lights (inside the
 *              stable's west doors), orchard lantern (on a press-shed post),
 *              dairy lights (inside its big doorway; they flicker)
 *   devices    farm bell (yard), a crate stack (silo yard) (the barn tractor is drivable instead),
 *              the dairy's rusty bell and a second crate stack in its yard
 */
const F = HOUSE.floorY;
const LEAF = 0.06;
const INSET = LEAF / 2 + 0.01;

/** A door in a wall opening: axis of the wall, wall line, opening span, which end the hinge is on, which side it opens to. */
function door(
  id: string, name: string, axis: "x" | "z", at: number, from: number, to: number, floorY: number, height: number,
  hingeAt: "from" | "to", openSide: 1 | -1,
): DoorDef {
  const width = to - from - INSET - 0.02;
  const along = hingeAt === "from" ? 1 : -1;
  const h = hingeAt === "from" ? from + INSET : to - INSET;
  return axis === "x"
    ? { id, name, hinge: [h, floorY, at], closedDir: [along, 0], openDir: [0, openSide], width, height: height - 0.03, thickness: LEAF }
    : { id, name, hinge: [at, floorY, h], closedDir: [0, along], openDir: [openSide, 0], width, height: height - 0.03, thickness: LEAF };
}

/** Collider box of a door leaf in one state: centre and half extents (axis-aligned). */
export function doorLeafBox(d: DoorDef, open: boolean): { center: Vec3; half: Vec3 } {
  const [dx, dz] = open ? d.openDir : d.closedDir;
  const c: Vec3 = [d.hinge[0] + (dx * d.width) / 2, d.hinge[1] + d.height / 2, d.hinge[2] + (dz * d.width) / 2];
  const half: Vec3 = dx !== 0 ? [d.width / 2, d.height / 2, d.thickness / 2] : [d.thickness / 2, d.height / 2, d.width / 2];
  return { center: c, half };
}

/** Where a door is interacted with (centre of the closed leaf). */
export function doorCenter(d: DoorDef): Vec3 {
  return doorLeafBox(d, false).center;
}

const DEVICES: DeviceDef[] = [
  { id: "bell", name: "Farm bell", kind: "bell", stand: [-8.2, 0, 0.6], point: [-8.75, 1.2, 0.6], hearRadius: 80, effectTicks: 3 * 60 },
  { id: "crates", name: "Crate stack", kind: "crates", stand: [29.5, 0, -41.3], point: [29.5, 0.6, -42.25], hearRadius: 28, effectTicks: 30 * 60 },
  { id: "dairy_bell", name: "Rusty bell", kind: "bell", stand: [74.3, 0, -64.6], point: [73.75, 1.2, -64.6], hearRadius: 80, effectTicks: 3 * 60 },
  { id: "dairy_crates", name: "Crate stack", kind: "crates", stand: [58.6, 0, -61.05], point: [58.6, 0.6, -62.0], hearRadius: 28, effectTicks: 30 * 60 },
  { id: "dairy_tap", name: "Wash station tap", kind: "tap", stand: [47.3, 0, -70.5], point: [46.4, 1.3, -70.5], hearRadius: 18, effectTicks: 8 * 60, delayTicks: 0 },
];

export const FARM_INTERACTIVES: Interactives = {
  doors: [
    door("house_front", "Front door", "x", 4, -20.2, -19.0, F, 2.3, "from", 1),
    door("house_west", "West door", "z", -26, 10.6, 11.8, F, 2.3, "from", 1),
    door("bedroom1", "Bedroom door", "x", 12.4, -23.1, -21.9, F, 2.3, "to", 1),
    door("barn_east", "Barn side door", "z", 26, -2, 0, 0, 2.6, "from", -1),
    door("barn_north", "Barn back door", "x", -16, 8.2, 10.8, 0, 3.0, "to", -1),
    door("stable_south", "Stable side door", "x", 8, 59.4, 61.0, 0, 2.4, "from", 1),
    door("dairy_rear", "Dairy back door", "x", -80, 64.4, 65.6, 0, 2.3, "from", -1),
    door("milking_south", "Milking room door", "x", -68, 50.4, 51.6, 0, 2.3, "from", 1),
    door("feed_south", "Feed room door", "x", -68, 79.6, 80.8, 0, 2.3, "to", 1),
  ],
  lightGroups: ["house", "barn", "silo", "stable", "orchard", "dairy"],
  flickery: ["dairy"],
  switches: [
    { id: "breaker", name: "Farmhouse breaker", group: "house", stand: [-16.5, F, 3.1], point: [-16.5, F + 1.3, 3.8] },
    { id: "barn_switch", name: "Barn lights", group: "barn", stand: [6.9, 0, -9.4], point: [6.3, 1.3, -9.4] },
    { id: "silo_switch", name: "Silo floodlight", group: "silo", stand: [26, 0, -27.0], point: [26, 1.3, -27.72] },
    { id: "stable_switch", name: "Pasture lights", group: "stable", stand: [52.9, 0, 3.2], point: [52.28, 1.3, 3.2] },
    { id: "orchard_switch", name: "Orchard lantern", group: "orchard", stand: [6.5, 0, -59.6], point: [6.5, 1.3, -60.24] },
    { id: "dairy_switch", name: "Dairy lights", group: "dairy", stand: [63.4, 0, -67.9], point: [63.4, 1.3, -67.27] },
  ],
  devices: DEVICES,
};

/** Static geometry of switch boxes and device fixtures (solid unless noted). */
export function buildInteractiveShapes(): MapShape[] {
  const out: MapShape[] = [];
  // Breaker box on the porch wall, barn switch inside the big doors, silo switch on the floodlight pole.
  out.push(box(-16.5, F + 1.3, 4 - 0.125 - 0.06, 0.4, 0.5, 0.12, C.metal), box(-16.5, F + 1.3, 4 - 0.125 - 0.125, 0.06, 0.16, 0.02, C.dark, { collide: false }));
  out.push(box(6.21, 1.3, -9.4, 0.12, 0.36, 0.26, C.metal), box(6.28, 1.3, -9.4, 0.02, 0.12, 0.05, C.dark, { collide: false }));
  out.push(box(26, 1.3, -27.82, 0.28, 0.36, 0.12, C.metal), box(26, 1.3, -27.75, 0.05, 0.12, 0.02, C.dark, { collide: false }));
  out.push(box(52.21, 1.3, 3.2, 0.12, 0.36, 0.26, C.metal), box(52.28, 1.3, 3.2, 0.02, 0.12, 0.05, C.dark, { collide: false }));
  out.push(box(6.5, 1.3, -60.3, 0.28, 0.36, 0.12, C.metal), box(6.5, 1.3, -60.23, 0.05, 0.12, 0.02, C.dark, { collide: false }));
  // Farm bell: a post with an arm (the bell itself is drawn and swung by the client).
  out.push(cylinder(-9.0, 1.3, 0.6, 0.08, 2.6, C.plankDark, { segments: 6 }));
  out.push(block(-9.0, 2.48, 0.55, -8.55, 2.58, 0.65, C.plankDark, { collide: false }));
  // Crate stack base: a pallet; the crates on it are drawn (and toppled) by the client.
  out.push(block(28.9, 0, -42.85, 30.1, 0.12, -41.65, C.plankDark));
  // Dairy barn: its light switch inside the doorway, the rusty bell's post, a pallet for its crate stack.
  out.push(box(63.4, 1.3, -67.21, 0.28, 0.36, 0.12, C.metal), box(63.4, 1.3, -67.28, 0.05, 0.12, 0.02, C.dark, { collide: false }));
  out.push(cylinder(73.5, 1.3, -64.6, 0.08, 2.6, C.plankDark, { segments: 6 }));
  out.push(block(73.5, 2.48, -64.65, 73.95, 2.58, -64.55, C.plankDark, { collide: false }));
  out.push(block(58.0, 0, -62.6, 59.2, 0.12, -61.4, C.plankDark));
  return out;
}
