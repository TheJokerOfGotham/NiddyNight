import { rect } from "../geometry.js";
import type { MapDefinition, Vec3 } from "../types.js";
import { buildBarn } from "./barn.js";
import { buildCornfield } from "./cornfield.js";
import { buildFarmhouse } from "./farmhouse.js";
import { COWS } from "../../cows.js";
import { BARN, BOUNDS, CELLAR, CELLAR_SHAFTS, CELLAR_SPACES, CORNFIELD, DAIRY, HOUSE, MACHINE_SHED, NORTH_CORN, ORCHARD, PASTURE, SILO_AREA, SPAWN_CENTER, STABLE } from "./layout.js";
import { PICKERS_HUT, PRESS_SHED, buildOrchard } from "./orchard.js";
import { COOP, buildPasture } from "./pasture.js";
import { buildDairy } from "./dairy.js";
import { buildSiloArea } from "./silo.js";
import { buildCellar, buildTerrain } from "./terrain.js";
import { FARM_PROPS, FARM_PROP_SLOTS } from "./props.js";
import { buildYard } from "./yard.js";
import { ROUND_SITES, buildRoundSites } from "./objectives.js";
import { FARM_INTERACTIVES, buildInteractiveShapes } from "./interactives.js";
import { buildDressing } from "./dressing.js";

function spawnRing(n: number, radius: number): Vec3[] {
  return Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    return [SPAWN_CENTER.x + Math.sin(a) * radius, 0, SPAWN_CENTER.z + Math.cos(a) * radius] as Vec3;
  });
}

const F = HOUSE.floorY;

/** Stairs, stairwells and doorways: moved props keep clear of these (Milestone 8 seeded placement). */
const PLACEMENT_KEEP_OUT: MapDefinition["placementKeepOut"] = [
  { rect: rect(-16.6, -9.3, 9.6, 11.5), y: F }, { rect: rect(-16.6, -9.3, 9.6, 11.5), y: HOUSE.atticFloor }, // house stairs
  { rect: rect(-21.0, -18.2, 2.0, 5.6), y: F }, // front porch and door
  { rect: rect(-9.4, -6.4, 5.6, 7.4), y: F }, { rect: rect(-9.4, -6.4, 5.6, 7.4), y: 0 }, // east archway
  { rect: rect(11.5, 20.6, -16, -14.4), y: 0 }, { rect: rect(19.6, 21.6, -16, -14.4), y: BARN.loftY }, // barn stairs
  { rect: rect(4.5, 8.5, -8.6, -2.4), y: 0 }, // barn big doors
  { rect: rect(-5.4, -1.6, 14.4, 20.4), y: 0 }, // the broken pickup (TRUCK.home)
  ...CELLAR_SHAFTS.flatMap((r) => [{ rect: rect(r.minX - 0.6, r.maxX + 0.6, r.minZ - 0.6, r.maxZ + 0.6), y: 0 }, { rect: rect(r.minX - 0.6, r.maxX + 0.6, r.minZ - 0.6, r.maxZ + 0.6), y: CELLAR.floorY }]),
  { rect: rect(59.0, 64.8, -7.9, -6.2), y: 0 }, { rect: rect(63.6, 65.6, -7.9, -6.2), y: STABLE.loftY }, // stable stairs
  { rect: rect(50.5, 54.0, -2.8, 2.8), y: 0 }, { rect: rect(68.6, 71.4, 2.8, 6.8), y: 0 }, // stable big doors
  { rect: rect(31.8, 34.2, -78.2, -75.6), y: 0 }, // pickers' hut doorway
  // The cows, with room for a milker beside them and for getting there.
  ...COWS.map((c) => ({ rect: rect(c.x - 0.75, c.x + 1.35, c.z - 1.6, c.z + 1.6), y: 0 })),
  // Dairy barn: both stairs (foot and landing), the doorways between and out of its rooms.
  { rect: rect(74.4, 75.85, -76.2, -68.6), y: 0 }, { rect: rect(74.0, 75.85, -76.6, -75.0), y: DAIRY.loftY },
  { rect: rect(82.4, 83.85, -77.5, -71.9), y: 0 }, { rect: rect(82.0, 83.85, -78.85, -76.3), y: DAIRY.platformY },
  { rect: rect(63.4, 68.6, -68.4, -65.6), y: 0 }, // big doorway
  { rect: rect(54.8, 57.2, -74.0, -71.4), y: 0 }, { rect: rect(75.0, 77.2, -70.4, -67.8), y: 0 }, // milking and feed room doorways
  { rect: rect(44.8, 47.2, -75.0, -72.4), y: 0 }, // milking room west doorway
];

/** The main walking lanes (they follow the routes the map validation walks). */
const NAV_LANES: MapDefinition["navLanes"] = [
  { y: F, halfWidth: 0.45, points: [[-19.6, 2.6], [-19.6, 5], [-17.8, 6.5], [-12.5, 7.68], [-8.6, 7.68], [-8.75, 11.7], [-22.5, 11.7]] },
  { y: F, halfWidth: 0.45, points: [[-16, 11.7], [-16, 13.6]] }, { y: F, halfWidth: 0.45, points: [[-10.5, 11.7], [-10.5, 13.4]] },
  { y: F, halfWidth: 0.45, points: [[-22.5, 11.7], [-22.5, 13.4]] }, { y: F, halfWidth: 0.45, points: [[-12, 11.7], [-25.3, 11.2]] },
  { y: HOUSE.atticFloor, halfWidth: 0.45, points: [[-16.6, 10.55], [-19.5, 10.0], [-24, 10.6]] },
  { y: CELLAR.floorY, halfWidth: 0.45, points: [[-30.25, -2.2], [-30.25, -5.5], [-26, -6.3], [-18.5, -6.3], [-16.7, -3.5], [-16.7, 8.9]] },
  { y: CELLAR.floorY, halfWidth: 0.45, points: [[-30.25, -5.5], [-31.3, -8.4]] },
  { y: 0, halfWidth: 0.5, points: [[3, -5.5], [10, -5.5], [11.3, -15.3]] },
  { y: BARN.loftY, halfWidth: 0.45, points: [[20.7, -15.3], [21.5, -9]] },
  { y: 0, halfWidth: 0.5, points: [[9.5, -15], [9.5, -18.5], [14, -24], [16.5, -36.5], [21.4, -41.6], [28, -41.6], [34, -40.5], [37.8, -33], [30.5, -23], [12, -19], [4, -18], [3, -12]] },
  { y: 0, halfWidth: 0.5, points: [[-3, -57], [4, -56], [10.5, -62.8], [20, -64], [20, -81.5]] },
  { y: 0, halfWidth: 0.5, points: [[20, -81.5], [26, -76], [33, -76], [33, -79.5]] },
  { y: 0, halfWidth: 0.5, points: [[33, -76], [35.8, -73], [30, -60], [22, -48], [27, -47], [28, -41.6]] },
  { y: 0, halfWidth: 0.5, points: [[28, 2], [40, -1.5], [50, 0], [53, 0], [58.5, -3], [59, -7.3]] },
  { y: STABLE.loftY, halfWidth: 0.45, points: [[64.6, -7.3], [66, -3]] },
  { y: 0, halfWidth: 0.5, points: [[59, -7.3], [62, -2], [68, 4.8], [72, 4.8], [79, -4], [82, -16], [80, -24], [86.5, -30], [86, -40], [72, -41], [66.5, -47]] },
  { y: 0, halfWidth: 0.5, points: [[66.5, -47], [60, -40], [58, -25], [58, -12], [50, -6], [50, 10], [60.2, 10], [60.2, 6.5]] },
  // Dairy barn: from the machine shed into the big doorway, through the aisle, both side rooms, out the back.
  { y: 0, halfWidth: 0.5, points: [[66.5, -42], [57.5, -42], [57.5, -58], [66, -63], [66, -72], [75.3, -69.2], [77.6, -69.1], [80.2, -71], [83.25, -72.3]] },
  { y: 0, halfWidth: 0.5, points: [[80.2, -71], [80.2, -66.8], [79, -62], [78.5, -58.4], [66, -63]] },
  { y: 0, halfWidth: 0.5, points: [[66, -72], [56, -72.7], [51, -73.2], [44.5, -73.7]] },
  { y: 0, halfWidth: 0.5, points: [[51, -73.2], [51, -66.6], [55.5, -61]] },
  { y: 0, halfWidth: 0.5, points: [[44.5, -73.7], [44.5, -81.5], [65, -81.8], [65, -78.6], [63.5, -75.2], [66, -72]] },
  { y: DAIRY.loftY, halfWidth: 0.45, points: [[75.3, -76.6], [60, -76.6]] },
  { y: DAIRY.platformY, halfWidth: 0.45, points: [[83.25, -77.8], [78.4, -77.6]] },
];

function buildFarmMap(): MapDefinition {
  const house = buildFarmhouse();
  const barn = buildBarn();
  const silo = buildSiloArea();
  const cellar = buildCellar();
  const corn = buildCornfield();
  const orchard = buildOrchard();
  const pasture = buildPasture();
  const dairy = buildDairy();

  return {
    name: "Niddy Farm",
    bounds: BOUNDS,
    shapes: [
      ...buildTerrain(),
      ...cellar.shapes,
      ...house.shapes,
      ...barn.shapes,
      ...silo.shapes,
      ...corn.shapes,
      ...orchard.shapes,
      ...pasture.shapes,
      ...dairy.shapes,
      ...buildYard(),
      ...buildRoundSites(),
      ...buildInteractiveShapes(),
      ...buildDressing(),
    ],
    lights: [...house.lights, ...barn.lights, ...silo.lights, ...cellar.lights, ...orchard.lights, ...pasture.lights, ...dairy.lights],
    decor: {
      corn: corn.cornCells,
      cornHeight: CORNFIELD.cornHeight,
      grassAreas: [BOUNDS],
      // Milestone 8: the farm is ~2x the area; decoration counts grow less than that (perf budget).
      grassCount: 5600,
      weedCount: 1100,
      fenceGrassCount: 2200,
      deadTreeCount: 48,
      treeRing: { outer: rect(BOUNDS.minX - 30, BOUNDS.maxX + 30, BOUNDS.minZ - 30, BOUNDS.maxZ + 30), inner: rect(BOUNDS.minX - 2, BOUNDS.maxX + 2, BOUNDS.minZ - 2, BOUNDS.maxZ + 2), count: 300 },
      dirtPaths: [
        { points: [[-19.6, 0.8], [-10, -3], [-1, -5], [6, -5.5], [16, -5.5]], halfWidth: 1.3 },
        { points: [[-1, -5], [8, -18], [9.5, -17]], halfWidth: 1.1 },
        { points: [[8, -18], [20, -26], [30, -31]], halfWidth: 1.2 },
        { points: [[-1, -5], [-4, -14], [-6, -25]], halfWidth: 1.0 },
        { points: [[-19.6, 0.8], [-26, 4.5], [-30.25, 4.6]], halfWidth: 1.0 },
        { points: [[-26, 4.5], [-28.5, -10], [-31.3, -16.2]], halfWidth: 0.9 },
        { points: [[-7.3, 6.5], [-4, 2], [-1, -5]], halfWidth: 0.9 },
        // Milestone 8: to the orchard and its north gate, the stable, the machine shed and the east gate.
        { points: [[30, -31], [27.5, -40], [26.5, -47], [21, -52], [20, -56], [20, -82]], halfWidth: 1.4 },
        { points: [[20, -64], [14.5, -65], [10, -64.5]], halfWidth: 1.0 },
        { points: [[-6, -69], [0, -67], [6.5, -65.5]], halfWidth: 0.9 },
        { points: [[-6, -57], [4, -56], [20, -56]], halfWidth: 0.9 },
        { points: [[20, -76], [29, -76.2], [33, -76.4]], halfWidth: 0.9 },
        { points: [[26, -1], [40, -1.5], [52, 0]], halfWidth: 1.4 },
        { points: [[70, 4.8], [79, -4], [84, -22], [86, -30]], halfWidth: 1.2 },
        { points: [[61, -8], [60, -28], [66.5, -43]], halfWidth: 1.2 },
        { points: [[60, 8], [62, 11.5]], halfWidth: 0.9 },
        // The dairy barn: a track from the machine shed, round to the big doorway.
        { points: [[60, -44], [57.5, -50], [57.5, -58], [62, -62], [66, -66.5]], halfWidth: 1.2 },
      ],
      groundPatches: [
        { rect: BARN.area, color: 0x5b4a33 },
        // Worn, muddy ground: in front of the barn's big doors, by the trough, at the porch steps, around the well.
        { rect: rect(2.5, 6, -10, -1), color: 0x4f3f2c },
        { rect: rect(25.5, 30.5, -26, -23.5), color: 0x463a2c },
        { rect: rect(-21.5, -17.5, -0.2, 1.4), color: 0x4f3f2c },
        { rect: rect(-7.6, -4.4, -18.6, -15.4), color: 0x4a3c2d },
        { rect: rect(17, 25, -46, -42.5), color: 0x4e4436 },
        { rect: STABLE.area, color: 0x5b4a33 },
        { rect: rect(48.5, 52, -3, 3), color: 0x4f3f2c },
        { rect: PRESS_SHED, color: 0x4a3c2d },
        { rect: rect(77, 80.5, -21, -19), color: 0x463a2c },
        { rect: DAIRY.barn, color: 0x4f3f2c },
        { rect: DAIRY.yard, color: 0x3f3326 },
        { rect: rect(77, 87, -67.8, -58.6), color: 0x463a2c }, // trampled cattle pen
        { rect: rect(46, 54.2, -67.8, -63.4), color: 0x4a3c2d }, // under the lean-to
      ],
      grassExclusions: [BARN.area, HOUSE.area, rect(17, 25, -46, -42.5), STABLE.area, MACHINE_SHED, PRESS_SHED, PICKERS_HUT, COOP, DAIRY.barn, DAIRY.milking, DAIRY.feed, DAIRY.yard, rect(46, 54.2, -67.8, -63.4)],
    },
    props: FARM_PROPS,
    spawnPoints: spawnRing(6, 2.6),
    round: ROUND_SITES,
    interactives: FARM_INTERACTIVES,
    roleSpawns: {
      // Each match draws one of these for the hunter, and survivors only from the points at least
      // BALANCE.spawn.hunterDistance away from it. Checked by the map validation.
      hunter: [
        [30.0, 0, -26.5], // silo yard
        [3.0, 0, -50.5], // between the orchard and the horses' field
        [-38.0, 0, 16.0], // behind the farmhouse, west
        [82.0, 0, 16.0], // south-east pasture
        [52.0, 0, -30.0], // open pasture, west side
      ],
      // Spread over the farm, more than a full room needs: yard, farmhouse living room, barn, corn clearing, root cellar, stable.
      survivor: [
        [-2.0, 0, -3.0],
        [-21.0, HOUSE.floorY, 6.5],
        [18.6, 0, -4.5],
        [-39.0, 0, -21.0],
        [-31.0, CELLAR.floorY, -6.0],
        // Milestone 8: the stable (the backyard spawn moved east).
        [60.0, 0, 3.5],
        [-16.0, 0, -57.0], // north cornfield, on a lane
        [5.0, 0, -77.0], // orchard, north end
        [62.0, 0, -71.0], // dairy barn
        [75.0, 0, -23.0], // by the chicken coop
        [32.0, 0, 13.0], // open field south of the barn
      ],
    },
    areas: [
      { name: "Farmhouse", rect: HOUSE.area },
      { name: "Barn", rect: BARN.area },
      { name: "Cornfield", rect: rect(-46, -6, -48, -16) },
      { name: "North cornfield", rect: NORTH_CORN },
      { name: "Orchard", rect: ORCHARD },
      { name: "Stable", rect: STABLE.area },
      { name: "Machine shed", rect: MACHINE_SHED },
      { name: "Dairy barn", rect: rect(DAIRY.milking.minX, DAIRY.feed.maxX, DAIRY.barn.minZ, DAIRY.barn.maxZ) },
      { name: "Pasture", rect: PASTURE },
      { name: "Silo yard", rect: SILO_AREA },
      { name: "Root cellar", rect: rect(CELLAR.room1.minX, CELLAR.shaftC.maxX, CELLAR.shaftB.minZ, CELLAR.shaftC.maxZ) },
      { name: "Yard", rect: rect(-7, 5, -15, 13) },
    ],
    underground: { floorY: CELLAR.floorY, spaces: CELLAR_SPACES, stairs: CELLAR_SHAFTS },
    killY: -12,
    propSlots: FARM_PROP_SLOTS,
    placementKeepOut: PLACEMENT_KEEP_OUT,
    navLanes: NAV_LANES,
  };
}

/** The farm map. Built once at module load; identical on every client and the server. */
export const FARM_MAP: MapDefinition = buildFarmMap();
