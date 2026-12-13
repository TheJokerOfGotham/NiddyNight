import { block, box, cylinder } from "../builders.js";
import { C } from "../furniture.js";
import type { MapShape, Rect } from "../types.js";
import { CORNFIELD } from "./layout.js";

/**
 * Cornfield, x -46..-6, z -80..-16 (Milestone 8 doubled it to the north),
 * authored as a grid of 2 m cells:
 *   '#' corn (blocks movement and sight), '.' path, 'o' clearing,
 *   'S' scarecrow, 'K' broken cart, 'W' the irrigation pump (machine) — each
 *   occupying a clearing cell.
 * Row 0 is the north edge. Rows 0-15 are the north field, rows 16-31 the
 * original one (its old north edge, row 16, now has four gaps).
 * Openings: east edge rows 5, 11 (to the orchard), 21 and 27 (to the yard);
 * south edge cols 2, 7 (cellar stairwell B) and 16.
 *
 * Collision: each horizontal run of corn cells becomes one invisible box,
 * 2.4 m tall (too tall to jump, even for a prop). Visuals: stalks instanced inside the same cells.
 */
export const CORN_GRID = [
  "####################",
  "#......#.....#.....#",
  "#.####.#.###.#.###.#",
  "#.#....#...#...#...#",
  "#.#.######.#####.#.#",
  "#...#........#...#..",
  "###.#.##ooo#.#.###.#",
  "#...#.##oWo..#.....#",
  "#.###.##ooo#.###.#.#",
  "#.....##.#.....#.#.#",
  "####.###.#.###.#.#.#",
  "#....#...#.#.....#..",
  "#.##.#.###.#.###.#.#",
  "#.##...###...###...#",
  "#.#######.#######.##",
  "#..................#",
  "#.######.####.####.#",
  "#........#.........#",
  "#.###.##.#.###.###.#",
  "#.###.##...###.###.#",
  "#.....##.#.....#...#",
  "###.#....#.ooo.#.#..",
  "###.#.####.oSo...#.#",
  "#...#.####.ooo.###.#",
  "#.###......###.#...#",
  "#.###.####.....#.###",
  "#.....####.###.#...#",
  "#.ooo.#....###.###..",
  "#.oKo.#.##.......#.#",
  "#.ooo...##.#####.#.#",
  "#..##......#####...#",
  "##.####.########.###",
] as const;

export function cornCellRect(col: number, row: number): Rect {
  const { origin, cell } = CORNFIELD;
  return {
    minX: origin.x + col * cell,
    maxX: origin.x + (col + 1) * cell,
    minZ: origin.z + row * cell,
    maxZ: origin.z + (row + 1) * cell,
  };
}

/** Centre of a grid cell, in world x/z. */
export function cornCellCenter(col: number, row: number): { x: number; z: number } {
  const r = cornCellRect(col, row);
  return { x: (r.minX + r.maxX) / 2, z: (r.minZ + r.maxZ) / 2 };
}

export function buildCornfield(): { shapes: MapShape[]; cornCells: Rect[] } {
  const shapes: MapShape[] = [];
  const cornCells: Rect[] = [];
  CORN_GRID.forEach((line, row) => {
    let col = 0;
    while (col < line.length) {
      if (line[col] !== "#") { col++; continue; }
      const start = col;
      while (col < line.length && line[col] === "#") col++;
      const a = cornCellRect(start, row), b = cornCellRect(col - 1, row);
      shapes.push(block(a.minX, 0, a.minZ, b.maxX, CORNFIELD.cornHeight, a.maxZ, 0, { visible: false }));
      for (let c = start; c < col; c++) cornCells.push(cornCellRect(c, row));
    }
  });

  const find = (ch: string): { x: number; z: number } => {
    const row = CORN_GRID.findIndex((l) => l.includes(ch));
    return cornCellCenter(CORN_GRID[row]!.indexOf(ch), row);
  };
  // Scarecrow with a glowing jack-o'-lantern head in the north-east clearing.
  const s = find("S");
  shapes.push(
    cylinder(s.x, 1.2, s.z, 0.08, 2.4, C.plankDark, { segments: 6 }),
    box(s.x, 1.85, s.z, 1.6, 0.1, 0.1, C.plankDark, { collide: false }),
    box(s.x, 1.4, s.z, 0.6, 0.9, 0.35, C.fabricRed),
    cylinder(s.x, 2.45, s.z, 0.26, 0.42, 0xd2691e, { segments: 8, emissive: true, collide: false }),
  );
  // Broken cart in the south-west clearing.
  const k = find("K");
  shapes.push(
    block(k.x - 1.1, 0.5, k.z - 0.7, k.x + 1.1, 0.9, k.z + 0.7, C.plank),
    cylinder(k.x - 0.6, 0.45, k.z + 0.8, 0.45, 0.12, C.plankDark, { segments: 10, rot: [Math.PI / 2, 0, 0] }),
    block(k.x + 0.6, 0, k.z - 0.85, k.x + 0.8, 0.5, k.z - 0.65, C.plankDark),
  );
  return { shapes, cornCells };
}
