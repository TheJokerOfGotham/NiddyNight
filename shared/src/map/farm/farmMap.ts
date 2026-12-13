import { rect } from "../geometry.js";
import type { MapDefinition, Vec3 } from "../types.js";
import { buildBarn } from "./barn.js";
import { buildCornfield } from "./cornfield.js";
import { buildFarmhouse } from "./farmhouse.js";
import { BARN, BOUNDS, CELLAR, CORNFIELD, HOUSE, SILO_AREA, SPAWN_CENTER } from "./layout.js";
import { buildSiloArea } from "./silo.js";
import { buildCellar, buildTerrain } from "./terrain.js";
import { FARM_PROPS } from "./props.js";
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

function buildFarmMap(): MapDefinition {
  const house = buildFarmhouse();
  const barn = buildBarn();
  const silo = buildSiloArea();
  const cellar = buildCellar();
  const corn = buildCornfield();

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
      ...buildYard(),
      ...buildRoundSites(),
      ...buildInteractiveShapes(),
      ...buildDressing(),
    ],
    lights: [...house.lights, ...barn.lights, ...silo.lights, ...cellar.lights],
    decor: {
      corn: corn.cornCells,
      cornHeight: CORNFIELD.cornHeight,
      grassAreas: [BOUNDS],
      grassCount: 3600,
      weedCount: 700,
      bushCount: 110,
      deadTreeCount: 34,
      treeRing: { outer: rect(BOUNDS.minX - 30, BOUNDS.maxX + 30, BOUNDS.minZ - 30, BOUNDS.maxZ + 30), inner: rect(BOUNDS.minX - 2, BOUNDS.maxX + 2, BOUNDS.minZ - 2, BOUNDS.maxZ + 2), count: 220 },
      dirtPaths: [
        { points: [[-19.6, 0.8], [-10, -3], [-1, -5], [6, -5.5], [16, -5.5]], halfWidth: 1.3 },
        { points: [[-1, -5], [8, -18], [9.5, -17]], halfWidth: 1.1 },
        { points: [[8, -18], [20, -26], [30, -31]], halfWidth: 1.2 },
        { points: [[-1, -5], [-4, -14], [-6, -25]], halfWidth: 1.0 },
        { points: [[-19.6, 0.8], [-26, 4.5], [-30.25, 4.6]], halfWidth: 1.0 },
        { points: [[-26, 4.5], [-28.5, -10], [-31.3, -16.2]], halfWidth: 0.9 },
        { points: [[-7.3, 6.5], [-4, 2], [-1, -5]], halfWidth: 0.9 },
      ],
      groundPatches: [
        { rect: BARN.area, color: 0x5b4a33 },
        // Worn, muddy ground: in front of the barn's big doors, by the trough, at the porch steps, around the well.
        { rect: rect(2.5, 6, -10, -1), color: 0x4f3f2c },
        { rect: rect(25.5, 30.5, -26, -23.5), color: 0x463a2c },
        { rect: rect(-21.5, -17.5, -0.2, 1.4), color: 0x4f3f2c },
        { rect: rect(-7.6, -4.4, -18.6, -15.4), color: 0x4a3c2d },
        { rect: rect(17, 25, -46, -42.5), color: 0x4e4436 },
      ],
      grassExclusions: [BARN.area, HOUSE.area, rect(17, 25, -46, -42.5)],
    },
    props: FARM_PROPS,
    spawnPoints: spawnRing(6, 2.6),
    round: ROUND_SITES,
    interactives: FARM_INTERACTIVES,
    roleSpawns: {
      // The hunter starts in the silo yard, the far north-east corner of the farm.
      hunter: [[30.0, 0, -26.5]],
      // Survivors start spread out: yard, farmhouse living room, barn, corn clearing, root cellar, backyard.
      survivor: [
        [-2.0, 0, -3.0],
        [-21.0, HOUSE.floorY, 6.5],
        [18.6, 0, -4.5],
        [-39.0, 0, -21.0],
        [-31.0, CELLAR.floorY, -6.0],
        [-18.5, 0, 18.5],
      ],
    },
    areas: [
      { name: "Farmhouse", rect: HOUSE.area },
      { name: "Barn", rect: BARN.area },
      { name: "Cornfield", rect: rect(-46, -6, -48, -16) },
      { name: "Silo yard", rect: SILO_AREA },
      { name: "Root cellar", rect: rect(CELLAR.room1.minX, CELLAR.shaftC.maxX, CELLAR.shaftB.minZ, CELLAR.shaftC.maxZ) },
      { name: "Yard", rect: rect(-7, 5, -15, 13) },
    ],
    killY: -12,
  };
}

/** The farm map. Built once at module load; identical on every client and the server. */
export const FARM_MAP: MapDefinition = buildFarmMap();
