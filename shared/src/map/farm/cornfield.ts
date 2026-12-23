import { block, cylinder, place } from "../builders.js";
import { C, scarecrow, scarecrowArms } from "../furniture.js";
import type { MapShape, Rect } from "../types.js";
import { CORNFIELD } from "./layout.js";
import { skinnedAt } from "./objectives.js";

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
 * Collision: each largest rectangle of corn cells becomes one invisible block, 2.4 m tall at its
 * edges (too tall to jump, except with a prop's double jump) with a hipped, slippery roof. They overlap, and
 * together the roofs slope down to the nearest path everywhere, so nobody can stay on top of the corn.
 * Visuals: stalks instanced inside the same cells, as tall as that roof.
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

/** Every rectangle of corn cells that can't be made any larger, in metres. */
function largestCornRects(): Rect[] {
  const corn = (col: number, row: number) => CORN_GRID[row]?.[col] === "#";
  const span = (a: number, b: number, test: (i: number) => boolean) => { for (let i = a; i <= b; i++) if (!test(i)) return false; return true; };
  const out: Rect[] = [];
  for (let row0 = 0; row0 < CORN_GRID.length; row0++) {
    for (let col0 = 0; col0 < CORN_GRID[row0]!.length; col0++) {
      let col1 = Infinity;
      for (let row1 = row0; corn(col0, row1); row1++) {
        let c = col0;
        while (c < col1 && corn(c + 1, row1)) c++;
        col1 = c;
        const column = (col: number) => span(row0, row1, (r) => corn(col, r)), line = (row: number) => span(col0, col1, (k) => corn(k, row));
        if (column(col0 - 1) || column(col1 + 1) || line(row0 - 1) || line(row1 + 1)) continue;
        const a = cornCellRect(col0, row0), b = cornCellRect(col1, row1);
        out.push({ minX: a.minX, maxX: b.maxX, minZ: a.minZ, maxZ: b.maxZ });
      }
    }
  }
  return out;
}

export function buildCornfield(): { shapes: MapShape[]; cornCells: Rect[] } {
  const shapes: MapShape[] = [];
  const cornCells: Rect[] = [];
  CORN_GRID.forEach((line, row) => {
    for (let col = 0; col < line.length; col++) if (line[col] === "#") cornCells.push(cornCellRect(col, row));
  });
  for (const r of largestCornRects()) {
    shapes.push({
      kind: "hip", pos: [(r.minX + r.maxX) / 2, 0, (r.minZ + r.maxZ) / 2], length: r.maxX - r.minX, width: r.maxZ - r.minZ,
      wall: CORNFIELD.cornHeight, slope: CORNFIELD.cornSlope, color: 0, visible: false, slippery: true,
    });
  }

  const find = (ch: string): { x: number; z: number } => {
    const row = CORN_GRID.findIndex((l) => l.includes(ch));
    return cornCellCenter(CORN_GRID[row]!.indexOf(ch), row);
  };
  // The old scarecrow in the north-east clearing: the same model as the scarecrow prop,
  // so a disguised survivor standing beside it looks like its twin.
  const s = find("S");
  shapes.push(...place([...scarecrow(), ...scarecrowArms().map((a) => ({ ...a, collide: false }))], s.x, 0, s.z, 0));
  // Broken cart in the south-west clearing.
  const k = find("K");
  shapes.push(...skinnedAt("broken_cart", [k.x, 0, k.z], 0, [
    block(k.x - 1.1, 0.5, k.z - 0.7, k.x + 1.1, 0.9, k.z + 0.7, C.plank),
    cylinder(k.x - 0.6, 0.45, k.z + 0.8, 0.45, 0.12, C.plankDark, { segments: 10, rot: [Math.PI / 2, 0, 0] }),
    block(k.x + 0.6, 0, k.z - 0.85, k.x + 0.8, 0.5, k.z - 0.65, C.plankDark),
  ]));
  return { shapes, cornCells };
}
