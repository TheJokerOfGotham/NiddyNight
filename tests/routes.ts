/**
 * Walking routes through every area of the farm, shared by the offline map
 * validation (tests/map-validation.ts) and the networked 6-bot exploration
 * test (tests/explore-bots.ts).
 *
 * A waypoint is [x, z] or [x, z, floorY]; with a floor height the walker must
 * be standing on that floor when it arrives (proves stairs/levels work).
 */
import { BARN, CELLAR, CORN_GRID, DAIRY, FARM_MAP, HOUSE, STABLE, cornCellCenter, cornCellRect, propType } from "@niddynight/shared";

export type Waypoint = [number, number] | [number, number, number];
export interface Route {
  name: string;
  start: { x: number; z: number; floor: number };
  points: Waypoint[];
}

const F = HOUSE.floorY, ATTIC = HOUSE.atticFloor, CF = CELLAR.floorY;
const spawn = FARM_MAP.spawnPoints[0]!;

/** Cornfield: BFS over the grid, cell centre to cell centre, visiting both clearings and every exit. */
export function cornfieldRoute(positions: ReadonlyArray<readonly [number, number, number]> = FARM_MAP.props.map((p) => p.pos)): Waypoint[] {
  const H = CORN_GRID.length, W = CORN_GRID[0]!.length;
  // Walkable: paths and clearings. '#' is corn, 'S'/'K' are scenery standing in a clearing,
  // and cells a transformable prop stands in (or next to) are walked around.
  const nearProp = (c: number, r: number) => {
    const cell = cornCellRect(c, r);
    return FARM_MAP.props.some((p, i) => {
      const pos = positions[i]!;
      const reach = propType(p.type).collision.radius + 0.5;
      return pos[0] > cell.minX - reach && pos[0] < cell.maxX + reach && pos[2] > cell.minZ - reach && pos[2] < cell.maxZ + reach &&
        Math.hypot(pos[0] - (cell.minX + cell.maxX) / 2, pos[2] - (cell.minZ + cell.maxZ) / 2) < reach + 0.6;
    });
  };
  const open = (c: number, r: number) => r >= 0 && r < H && c >= 0 && c < W && ".o".includes(CORN_GRID[r]![c]!) && !nearProp(c, r);
  const key = (c: number, r: number) => `${c},${r}`;
  const path = (from: [number, number], to: [number, number]): Array<[number, number]> => {
    const prev = new Map<string, string>();
    const q: Array<[number, number]> = [from];
    prev.set(key(...from), "");
    while (q.length) {
      const [c, r] = q.shift()!;
      if (c === to[0] && r === to[1]) break;
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        if (open(c + dc, r + dr) && !prev.has(key(c + dc, r + dr))) {
          prev.set(key(c + dc, r + dr), key(c, r));
          q.push([c + dc, r + dr]);
        }
      }
    }
    if (!prev.has(key(...to))) throw new Error(`cornfield: no path ${from} -> ${to}`);
    const out: Array<[number, number]> = [];
    for (let k = key(...to); k; k = prev.get(k) ?? "") out.unshift(k.split(",").map(Number) as [number, number]);
    return out;
  };
  const points: Waypoint[] = [];
  // Rows 16-31 are the original field (both clearings, its four exits); rows 0-15 the Milestone 8 north field
  // (the irrigation-pump clearing, both corners, both exits to the orchard).
  let cur: [number, number] = [7, 31];
  for (const target of [[11, 22], [19, 21], [2, 28], [19, 27], [2, 31], [16, 31], [8, 16], [11, 7], [19, 5], [1, 1], [18, 1], [19, 11]] as Array<[number, number]>) {
    for (const [c, r] of path(cur, target)) {
      const p = cornCellCenter(c, r);
      points.push([p.x, p.z]);
    }
    cur = target;
  }
  const exit = cornCellCenter(19, 11); // out to the orchard
  points.push([-3, exit.z, 0]);
  return points;
}

export const ROUTES: Route[] = [
  {
    name: "Farmhouse: porch, living room, kitchen, hallway, bedrooms, bathroom",
    start: { x: spawn[0], z: spawn[2], floor: 0 },
    points: [
      [-17, -1], [-19.6, 0.3], [-19.6, 2.6, F], [-19.6, 5.0, F], [-17.8, 6.5], [-15.8, 6.5, F], [-12.5, 7.68],
      [-8.6, 7.68], [-8.75, 9.0], [-8.75, 10.6], [-8.75, 11.7, F],
      [-16, 11.7], [-16, 13.6, F], [-16, 11.7], [-10.5, 11.7], [-10.5, 13.4, F], [-10.5, 11.7],
      [-22.5, 11.7], [-22.5, 13.4, F], [-22.5, 11.7],
    ],
  },
  {
    name: "Farmhouse: hallway stairs up to the attic and back down, out the west door",
    start: { x: -9.0, z: 11.7, floor: F },
    points: [
      [-9.4, 10.55], [-16.6, 10.55, ATTIC], [-19.5, 10.0, ATTIC], [-24, 10.6, ATTIC], [-16.6, 10.55, ATTIC],
      [-9.3, 10.55, F], [-12, 11.7], [-25.3, 11.2], [-27.5, 11.2, 0],
    ],
  },
  {
    name: "Root cellar: yard stairwell A -> room 1 -> room 2 -> corridor -> kitchen stairs (exit C)",
    start: { x: -27.5, z: 11.2, floor: 0 },
    points: [
      [-30.25, 6], [-30.25, 4.6, 0], [-30.25, -2.2], [-30.25, -5.5, CF], [-26, -6.3, CF], [-21.5, -6.3],
      [-18.5, -6.3, CF], [-16.7, -3.5], [-16.7, 7.5, CF], [-16.7, 8.9], [-9.2, 8.9, F], [-8.6, 6.5, F],
      [-7.0, 6.5], [-5.0, 6.5, 0],
    ],
  },
  {
    name: "Root cellar: room 1 -> stairwell B up into the cornfield",
    start: { x: -30.25, z: -5.5, floor: CF },
    points: [[-31.3, -8.4, CF], [-31.3, -16.4, 0], [-31.0, -17.2, 0]],
  },
  {
    name: "Cornfield (south and north fields): all three clearings and the exits (BFS through the corn paths)",
    start: { x: -31.0, z: -17.2, floor: 0 },
    points: cornfieldRoute(),
  },
  {
    name: "Barn: big doors, stairs to the hayloft, back door",
    start: { x: spawn[0], z: spawn[2], floor: 0 },
    points: [
      [3, -5.5], [10, -5.5, 0], [11.3, -15.3], [20.7, -15.3, BARN.loftY], [21.5, -9, BARN.loftY],
      [20.7, -15.3], [11.3, -15.3, 0], [9.5, -15], [9.5, -18.5, 0],
    ],
  },
  {
    name: "Silo yard: machinery, lean-to shed, around both silos, back to the yard",
    start: { x: 9.5, z: -18.5, floor: 0 },
    points: [
      [14, -24], [16.5, -36.5], [21.4, -43.3, 0], [21.4, -41.6], [28, -41.6], [34, -40.5], [37.8, -33],
      [30.5, -23], [12, -19], [4, -18], [3, -12], [spawn[0], spawn[2], 0],
    ],
  },
  {
    name: "Orchard (Milestone 8): press shed, the lane to the north gate, pickers' hut, the pen, back to the silo yard",
    start: { x: -3, z: cornCellCenter(19, 11).z, floor: 0 },
    points: [
      [4, -56], [10.5, -62.8], [20, -64], [20, -81.5, 0], [26, -76], [33, -76], [33, -79.5, 0], [33, -76], [35.8, -73],
      [30, -60], [22, -48], [27, -47], [28, -41.6, 0],
    ],
  },
  {
    name: "Pasture (Milestone 8): stable (west doors, loft stairs, east doors), water tower, east gate, machine shed, stable side door",
    start: { x: 28, z: 2, floor: 0 },
    points: [
      [40, -1.5], [50, 0], [53, 0, 0], [58.5, -3], [59, -7.3], [64.6, -7.3, STABLE.loftY], [66, -3, STABLE.loftY],
      [64.6, -7.3, STABLE.loftY], [59, -7.3, 0], [62, -2], [68, 4.8], [72, 4.8, 0], [79, -4], [82, -16], [80, -24],
      [86.5, -30, 0], [86, -40], [72, -41], [66.5, -47, 0], [60, -40], [58, -25], [58, -12], [50, -6], [50, 10],
      [60.2, 10], [60.2, 6.5, 0],
    ],
  },
  {
    name: "Dairy barn: big doorway, loft stairs, feed room and its platform, cattle pen, milking room, lean-to, round the back",
    start: { x: 66.5, z: -42, floor: 0 },
    points: [
      [57.5, -42], [57.5, -58], [66, -63], [66, -66.2, 0], [66, -72], [75.3, -69.2], [75.3, -76.6, DAIRY.loftY], [60, -76.6, DAIRY.loftY],
      [75.3, -76.6, DAIRY.loftY], [75.3, -69.2, 0], [77.6, -69.1], [80.2, -71], [83.25, -72.3], [83.25, -77.8, DAIRY.platformY],
      [78.4, -77.6, DAIRY.platformY], [83.25, -77.8, DAIRY.platformY], [83.25, -72.3, 0], [80.2, -71], [80.2, -66.8, 0], [79, -62],
      [78.5, -58.4], [66, -63], [66, -72, 0], [56, -72.7], [51, -73.2], [44.5, -73.7, 0], [51, -73.2], [51, -66.6, 0], [55.5, -61],
      [44.5, -61], [44.5, -81.5], [65, -81.8], [65, -78.6, 0], [63.5, -75.2], [66, -72, 0],
    ],
  },
];

/** The routes with the props at other positions (a seeded layout): only the cornfield route depends on them. */
export function routesFor(positions: ReadonlyArray<readonly [number, number, number]>): Route[] {
  return ROUTES.map((r) => (r.name.startsWith("Cornfield") ? { ...r, points: cornfieldRoute(positions) } : r));
}
