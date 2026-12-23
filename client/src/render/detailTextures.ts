import * as THREE from "three";
import { weather } from "./weather.js";
import { WIND_GLSL, wind } from "./wind.js";

/**
 * Procedural surface detail (Milestone 7). Every surface kind is a tileable
 * grayscale pattern (0.5 = neutral) generated at start-up into one
 * DataArrayTexture, one layer per kind. The map and prop shaders multiply the
 * vertex colour by the layer the vertex asks for, so colour stays in the map
 * data and the texture only adds weathered detail: wood grain and gaps,
 * peeling siding, shingles, corrugated metal and rust, stone, soil, straw...
 *
 * Everything is generated from fixed seeds: identical on every client and
 * resolution-independent in look (the quality setting picks the size). No
 * image files, so nothing to license.
 */
export const SURFACES = [
  "flat", "planks", "boards", "siding", "shingles", "corrugated", "stone", "concrete",
  "soil", "grass", "fabric", "bark", "metal", "hay", "tile", "wallpaper",
  // Of people and animals (flesh.ts).
  "fur", "skin", "leather", "cloth", "hair",
] as const;
export type Surface = (typeof SURFACES)[number];

/** World metres covered by one repeat of each pattern. */
export const SURFACE_TILE: Record<Surface, number> = {
  flat: 4, planks: 1.4, boards: 1.8, siding: 1.4, shingles: 1.1, corrugated: 1.2, stone: 1.6, concrete: 2.5,
  soil: 3, grass: 3, fabric: 0.7, bark: 1.2, metal: 1.4, hay: 0.9, tile: 0.8, wallpaper: 1.2,
  fur: 0.5, skin: 0.2, leather: 0.16, cloth: 0.22, hair: 0.3,
};

export function surfaceIndex(s: Surface): number {
  return SURFACES.indexOf(s);
}

// ------------------------------------------------------------------ noise (tileable)

function hash(x: number, y: number, seed: number): number {
  let h = Math.imul(x ^ 0x27d4eb2d, 0x165667b1) ^ Math.imul(y + seed * 0x9e3779b9, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return ((h >>> 0) % 100000) / 100000;
}
const mod = (a: number, n: number) => ((a % n) + n) % n;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 0 below a, 1 above b, smooth between. */
const ramp = (a: number, b: number, v: number) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Every pattern is drawn at this size; smaller textures are averaged down from it, so all levels show the same thing. */
const SIZE = 256;

/**
 * Fractal value noise over the whole tile, -0.5..0.5, tileable, as one array. (Whole fields at a time,
 * with the lattice values looked up once per cell, cost a tenth of asking pixel by pixel.)
 */
function field(freqX: number, freqY: number, octaves: number, seed: number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  let amp = 0.5, norm = 0;
  for (let o = 0; o < octaves; o++, amp *= 0.5) norm += amp;
  amp = 0.5 / norm;
  for (let o = 0, fx = freqX, fy = freqY; o < octaves; o++, fx *= 2, fy *= 2, amp *= 0.5) {
    const cell = new Int32Array(SIZE), weight = new Float32Array(SIZE);
    for (let x = 0; x < SIZE; x++) {
      const p = ((x + 0.5) / SIZE) * fx, i = Math.floor(p), t = p - i;
      cell[x] = i; weight[x] = t * t * (3 - 2 * t);
    }
    const row = new Float32Array(fx + 1), next = new Float32Array(fx + 1);
    let at = -1;
    for (let y = 0; y < SIZE; y++) {
      const p = ((y + 0.5) / SIZE) * fy, j = Math.floor(p), t = p - j, w = t * t * (3 - 2 * t);
      if (j !== at) {
        at = j;
        for (let i = 0; i <= fx; i++) { row[i] = hash(i % fx, j % fy, seed + o * 17) - 0.5; next[i] = hash(i % fx, (j + 1) % fy, seed + o * 17) - 0.5; }
      }
      for (let x = 0, k = y * SIZE; x < SIZE; x++, k++) {
        const i = cell[x]!, f = weight[x]!;
        const a = row[i]! + (row[i + 1]! - row[i]!) * f, b = next[i]! + (next[i + 1]! - next[i]!) * f;
        out[k] = out[k]! + amp * (a + (b - a) * w);
      }
    }
  }
  return out;
}

/**
 * Uneven cells, `n` to a side, tileable: for each pixel the distance to the middle of its cell and to the border
 * with the next one (both in cells), a number that names the cell, and how far up (v) in the cell it lies.
 */
function cells(n: number, seed: number): { middle: Float32Array; border: Float32Array; id: Float32Array; up: Float32Array } {
  const middle = new Float32Array(SIZE * SIZE), border = new Float32Array(SIZE * SIZE), id = new Float32Array(SIZE * SIZE), up = new Float32Array(SIZE * SIZE);
  for (let y = 0, k = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++, k++) {
    const u = ((x + 0.5) / SIZE) * n, v = ((y + 0.5) / SIZE) * n, a = Math.floor(u), b = Math.floor(v);
    let best = 9, second = 9;
    for (let j = b - 1; j <= b + 1; j++) for (let i = a - 1; i <= a + 1; i++) {
      const mi = mod(i, n), mj = mod(j, n), dx = u - i - 0.15 - 0.7 * hash(mi, mj, seed), dy = v - j - 0.15 - 0.7 * hash(mi, mj, seed + 1), d = Math.hypot(dx, dy);
      if (d < best) { second = best; best = d; id[k] = hash(mi, mj, seed + 2); up[k] = dy; } else if (d < second) second = d;
    }
    middle[k] = best; border[k] = (second - best) / 2;
  }
  return { middle, border, id, up };
}

/**
 * Blades or straws lying over each other: `count` thin strokes, each its own tone, light along one side, with a
 * shadow under it. 0 = nothing there, otherwise about -1..1. `along`: the way they lie (radians) and how far they stray from it.
 */
function strokes(count: number, length: number, along: readonly [number, number], seed: number): Float32Array {
  const out = new Float32Array(SIZE * SIZE);
  for (let s = 0; s < count; s++) {
    const h = (k: number) => hash(s, k, seed), a = along[0] + (h(1) - 0.5) * 2 * along[1], c = Math.cos(a), n = Math.sin(a), l = length * (0.5 + h(2)), tone = h(3) * 1.3 - 0.45;
    const x0 = h(4) * SIZE, y0 = h(5) * SIZE, bend = (h(6) - 0.5) * 0.5;
    for (let d = 0; d < l; d += 0.7) {
      const t = d / l, off = bend * d * t, x = x0 + c * d - n * off, y = y0 + n * d + c * off;
      // Darker towards the root, a pixel of shadow beside it.
      const at = (dx: number, dy: number) => mod(Math.floor(y + dy), SIZE) * SIZE + mod(Math.floor(x + dx), SIZE);
      out[at(1, 1)] = -0.75;
      out[at(0, 0)] = tone * (0.45 + 0.55 * t) - 0.25 * (1 - t);
    }
  }
  return out;
}

// ------------------------------------------------------------------ patterns

/** Value of the pattern at (u, v), pixel i: 0..1, 0.5 = the vertex colour as it is. v points up a wall. */
type Pattern = (u: number, v: number, i: number) => number;
/** Prepares its noise fields, then draws. `mean` keeps every surface as bright on average as the map's colours were chosen for. */
interface Recipe { mean: number; make: () => Pattern }

const PATTERNS: Record<Surface, Recipe> = {
  flat: { mean: 0.51, make: () => { const n = field(4, 4, 3, 1); return (_u, _v, i) => 0.5 + n[i]! * 0.12; } },
  // Floorboards: each its own tone, long grain that bends round a knot, a soft gap with a worn edge, butt joints with nails.
  planks: {
    mean: 0.486,
    make: () => {
      const rows = 6, grain = field(3, 48, 3, 13), wave = field(2, 6, 2, 14), wear = field(4, 4, 3, 15);
      return (u, v, i) => {
        const r = Math.floor(v * rows), f = v * rows - r;
        const joint = Math.abs(mod(u - r * 0.382 - hash(r, 7, 12) * 0.2 + 0.5, 1) - 0.5);
        const kx = mod(u - hash(r, 2, 16) + 0.5, 1) - 0.5, ky = (f - 0.3 - hash(r, 3, 16) * 0.4) / 6;
        const knot = r % 2 ? 9 : Math.hypot(kx * 0.6, ky) * 60;
        const rings = Math.sin((f * 5 + wave[i]! * 7 + hash(r, 4, 16) * 9 + 1.6 / (0.6 + knot * 0.35)) * 4) * 0.035;
        const gap = -0.34 * (1 - ramp(0.015, 0.06, f)) - 0.28 * (1 - ramp(0.002, 0.007, joint)) + 0.07 * ramp(0.84, 0.95, f) * (1 - ramp(0.97, 1, f));
        const nail = Math.abs(joint - 0.018) < 0.004 && (Math.abs(f - 0.25) < 0.035 || Math.abs(f - 0.75) < 0.035) ? -0.2 : 0;
        return 0.5 + (hash(r, 3, 11) - 0.5) * 0.2 + grain[i]! * 0.26 + rings + gap + nail - 0.2 * (1 - ramp(0.5, 1.5, knot)) + wear[i]! * 0.16;
      };
    },
  },
  // Board and batten: raised strips with a lit and a shaded side.
  boards: {
    mean: 0.466,
    make: () => {
      const cols = 5, grain = field(40, 3, 3, 23), streak = field(12, 1, 3, 25), old = field(3, 4, 3, 24);
      return (u, v, i) => {
        const p = u * cols, c = Math.floor(p), f = p - c;
        const batten = f < 0.15, shade = batten ? 0.1 + 0.09 * (1 - ramp(0.0, 0.03, f)) : -0.34 * (1 - ramp(0.15, 0.2, f)) - 0.12 * ramp(0.965, 1, f);
        const tone = (hash(c, batten ? 9 : 5, 21) - 0.5) * 0.18;
        const nail = batten && Math.abs(f - 0.075) < 0.014 && Math.abs(mod(v * 3, 1) - 0.5) < 0.012 ? -0.25 : 0;
        return 0.5 + tone + shade + grain[i]! * 0.26 + streak[i]! * 0.2 + old[i]! * 0.16 + nail;
      };
    },
  },
  // Clapboards: each lies over the one below (light lower edge, shadow under it), end joints, thin old paint.
  siding: {
    mean: 0.549,
    make: () => {
      const rows = 7, grain = field(4, 56, 2, 31), dirt = field(3, 5, 3, 32), chip = field(10, 28, 3, 33);
      return (u, v, i) => {
        const r = Math.floor(v * rows), f = v * rows - r;
        const joint = Math.abs(mod(u - hash(r, 1, 34) + 0.5, 1) - 0.5);
        const lap = 0.1 - f * 0.17 + 0.07 * (1 - ramp(0.02, 0.09, f)) - 0.36 * ramp(0.915, 0.965, f);
        const chips = -0.13 * ramp(0.16, 0.2, chip[i]! + (1 - ramp(0, 0.3, f)) * 0.06);
        return 0.5 + lap + chips + (hash(r, 5, 35) - 0.5) * 0.07 - 0.22 * (1 - ramp(0.0015, 0.005, joint)) + grain[i]! * 0.12 + dirt[i]! * 0.16;
      };
    },
  },
  // Wooden shingles of uneven width and length, split and curled.
  shingles: {
    mean: 0.455,
    make: () => {
      const rows = 7, cols = 6, grain = field(48, 6, 2, 43), moss = field(4, 4, 4, 42);
      return (u, v, i) => {
        const r = Math.floor(v * rows), fr = v * rows - r;
        const p = u * cols + (r % 2) * 0.5, c0 = Math.floor(p), edge = 0.16 * (hash(mod(c0, cols), r, 44) - 0.5), late = p - c0 < edge ? 1 : 0;
        const c = mod(c0 - late, cols), left = p - c0 + late - (late ? 0.16 * (hash(c, r, 44) - 0.5) : edge);
        const drop = hash(c, r, 45) * 0.1, f = fr - drop;
        const tone = (hash(c, r, 41) - 0.5) * 0.3, gap = -0.3 * (1 - ramp(0.02, 0.06, left));
        const lap = f < 0 ? -0.24 : 0.12 * (1 - ramp(0.02, 0.12, f)) - 0.2 * ramp(0.55, 1, fr);
        return 0.52 + tone + gap + lap + grain[i]! * 0.22 + 0.1 * ramp(0.1, 0.25, moss[i]!);
      };
    },
  },
  // Corrugated sheet: even waves, a sheet lap with a row of nails, rust running down from it.
  corrugated: {
    mean: 0.48,
    make: () => {
      const waves = 12, rust = field(6, 3, 4, 51), run = field(36, 1, 2, 52);
      return (u, v, i) => {
        const w = Math.sin(u * Math.PI * 2 * waves), down = 1 - v;
        const lap = -0.2 * (1 - ramp(0.0, 0.012, down)) + 0.08 * ramp(0.985, 1, down);
        const nail = Math.abs(down - 0.05) < 0.012 && Math.abs(mod(u * waves / 2 - 0.125, 1) - 0.5) < 0.07 ? -0.24 : 0;
        const stain = Math.max(0, run[i]! + 0.12) * (1 - ramp(0.05, 0.75, down)) * -0.4;
        return 0.52 + w * 0.13 + 0.05 * Math.max(0, w) ** 6 + lap + nail + stain + rust[i]! * (rust[i]! < 0 ? 0.5 : 0.2);
      };
    },
  },
  // Rounded field stones in recessed mortar, lit from above.
  stone: {
    mean: 0.424,
    make: () => {
      const n = 4, rough = field(8, 8, 4, 64), px: number[] = [], py: number[] = [], id: number[] = [];
      for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) {
        px.push((i + 0.15 + 0.7 * hash(mod(i, n), mod(j, n), 61)) / n); py.push((j + 0.15 + 0.7 * hash(mod(i, n), mod(j, n), 62)) / n); id.push(mod(i, n) * 7 + mod(j, n));
      }
      return (u, v, i) => {
        let best = 9, second = 9, k = 0, m = 0;
        for (let q = 0; q < px.length; q++) {
          const d = (u - px[q]!) ** 2 + (v - py[q]!) ** 2;
          if (d < best) { second = best; m = k; best = d; k = q; } else if (d < second) { second = d; m = q; }
        }
        // Distance to the border with the nearest neighbour.
        const e = (second - best) / (2 * (Math.hypot(px[k]! - px[m]!, py[k]! - py[m]!) || 1)) + rough[i]! * 0.012;
        const body = ramp(0.006, 0.03, e), slope = 1 - ramp(0.012, 0.05, e);
        return 0.22 + body * (0.3 + (hash(id[k]!, 1, 63) - 0.5) * 0.24 + Math.sign(v - py[k]!) * slope * 0.07) + rough[i]! * 0.28;
      };
    },
  },
  // Concrete: cloudy, the sweeps of a trowel, grit and round pits, cracks that come and go, a stain with a darker rim.
  concrete: {
    mean: 0.523,
    make: () => {
      const cloud = field(3, 3, 5, 71), bend = field(4, 4, 4, 72), grit = field(64, 64, 1, 74), sweep = field(3, 3, 2, 75), spill = field(2, 2, 4, 76);
      return (u, v, i) => {
        const a = Math.floor(u * 34), b = Math.floor(v * 34), h = hash(a, b, 73);
        const d = Math.hypot(u * 34 - a - 0.3 - 0.4 * hash(a, b, 77), v * 34 - b - 0.3 - 0.4 * hash(a, b, 78));
        const pit = h > 0.93 ? -0.17 * (1 - ramp(0.08, 0.1 + (h - 0.93) * 2.6, d)) : h < 0.05 ? 0.08 * (1 - ramp(0.1, 0.24, d)) : 0;
        const crack = (at: number, open: number) => -0.2 * (1 - ramp(0.0008, 0.0045, Math.abs(at))) * ramp(-0.06, 0.05, open);
        const cracks = crack(mod(v + bend[i]! * 0.35, 1) - 0.42, cloud[i]!) + crack(mod(u + bend[i]! * 0.5 + sweep[i]! * 0.2, 1) - 0.63, -cloud[i]!);
        const trowel = Math.sin((sweep[i]! * 9 + v * 3) * Math.PI * 2) * 0.022, s = spill[i]!, stain = -0.06 * ramp(0.09, 0.12, s) - 0.05 * ramp(0.075, 0.1, s) * (1 - ramp(0.1, 0.13, s));
        return 0.52 + cloud[i]! * 0.36 + grit[i]! * 0.09 + trowel + stain + pit + cracks;
      };
    },
  },
  // Trodden clods with cracks between them where it has dried, grit, and pebbles lit from one side.
  soil: {
    mean: 0.495,
    make: () => {
      const rough = field(6, 6, 5, 81), fine = field(64, 64, 2, 83), dry = field(3, 3, 2, 86), clod = cells(13, 84), stone = cells(26, 87);
      return (_u, _v, i) => {
        const patch = ramp(-0.12, 0.1, dry[i]!), edge = clod.border[i]! + rough[i]! * 0.5;
        const crack = -0.17 * patch * (1 - ramp(0, 0.09, edge)), body = patch * ((clod.id[i]! - 0.5) * 0.1 + 0.14 * clod.up[i]! * (1 - ramp(0.05, 0.35, edge)));
        let v = 0.5 + rough[i]! * 0.5 + fine[i]! * 0.3 + crack + body;
        if (stone.id[i]! > 0.84) {
          const r = 0.16 + (stone.id[i]! - 0.84) * 1.1, d = stone.middle[i]!;
          v = d < r ? 0.66 + stone.up[i]! * 0.9 + fine[i]! * 0.2 : v - 0.24 * (1 - ramp(r, r + 0.14, d));
        }
        return v;
      };
    },
  },
  // Short blades lying every way over darker ground, thicker in tufts.
  grass: {
    mean: 0.498,
    make: () => {
      const blade = strokes(4200, 15, [0, Math.PI], 91), patch = field(4, 4, 3, 92), tuft = field(14, 14, 3, 93), fine = field(64, 64, 1, 94);
      return (_u, _v, i) => 0.5 + blade[i]! * 0.24 * (0.7 + tuft[i]! * 1.4) + patch[i]! * 0.2 + tuft[i]! * 0.42 + fine[i]! * 0.12;
    },
  },
  fabric: {
    mean: 0.507,
    make: () => { const worn = field(4, 4, 3, 101); return (u, v, i) => 0.5 + Math.sin(u * Math.PI * 48) * Math.sin(v * Math.PI * 48) * 0.08 + worn[i]! * 0.25; },
  },
  // Bark, and the upright grain of old joinery (doors, cupboards, chair legs): long fibres in darker and lighter bands,
  // with drying cracks that open and close along them.
  bark: {
    mean: 0.473,
    make: () => {
      const cols = 9, wind = field(3, 2, 2, 111), band = field(14, 1, 3, 112), fibre = field(56, 3, 2, 113), open = field(9, 4, 2, 114), old = field(3, 3, 2, 116);
      return (u, v, i) => {
        const p = u * cols + wind[i]! * 1.1, c = mod(Math.floor(p), cols), f = p - Math.floor(p), at = f - 0.3 - 0.4 * hash(c, 1, 115), gap = 0.1 * ramp(0.0, 0.22, open[i]!);
        const crack = gap > 0 ? -0.26 * (1 - ramp(gap * 0.25, gap, Math.abs(at))) * ramp(0, 0.05, gap) + 0.06 * ramp(gap, gap * 1.4, at) * (1 - ramp(gap * 1.4, gap * 2.6, at)) : 0;
        return 0.52 + band[i]! * 0.4 + fibre[i]! * 0.26 + old[i]! * 0.14 + crack;
      };
    },
  },
  // Sheet metal: faintly brushed, scuffed, with blisters and flakes at the edge of old patches. (Its rust blooms in the vertex colours.)
  metal: {
    mean: 0.53,
    make: () => {
      const brush = field(2, 64, 2, 121), rust = field(4, 4, 5, 122), dull = field(2, 2, 3, 123), scratch = field(5, 90, 1, 124);
      return (u, v, i) => {
        const a = Math.floor(u * 22), b = Math.floor(v * 22), h = hash(a, b, 125), d = Math.hypot(u * 22 - a - 0.3 - 0.4 * hash(a, b, 126), v * 22 - b - 0.3 - 0.4 * hash(a, b, 127));
        const blister = h > 0.88 ? -0.16 * (1 - ramp(0.06, 0.08 + (h - 0.88) * 1.6, d)) : 0, w = rust[i]!;
        const flake = -0.05 * ramp(0.12, 0.15, w) + 0.04 * ramp(0.1, 0.12, w) * (1 - ramp(0.12, 0.14, w));
        return 0.55 + brush[i]! * 0.09 + dull[i]! * 0.2 + w * 0.16 + flake + blister + (scratch[i]! > 0.42 ? 0.06 : 0);
      };
    },
  },
  // Straws pressed together, most of them lying one way, with dark gaps between the wads.
  hay: {
    mean: 0.518,
    make: () => {
      const lain = strokes(1700, 34, [0.25, 0.4], 131), across = strokes(500, 24, [1.7, 0.7], 133), tuft = field(12, 12, 3, 132), wad = field(4, 7, 2, 134);
      return (_u, _v, i) => 0.52 + (across[i]! || lain[i]!) * 0.22 + tuft[i]! * 0.26 + wad[i]! * 0.2;
    },
  },
  // Glazed tiles: each a shade off the next, a lit upper edge, dirty grout.
  tile: {
    mean: 0.515,
    make: () => {
      const n = 4, dirt = field(4, 4, 3, 142);
      return (u, v, i) => {
        const a = Math.floor(u * n), b = Math.floor(v * n), fu = u * n - a, fv = v * n - b, e = Math.min(fu, 1 - fu, fv, 1 - fv);
        return 0.55 + (hash(a, b, 141) - 0.5) * 0.13 + dirt[i]! * 0.14 - 0.3 * (1 - ramp(0.018, 0.04, e)) + 0.06 * ramp(0.86, 0.94, fv) * ramp(0.03, 0.05, e);
      };
    },
  },
  // Old wallpaper: pairs of thin stripes with a sprig between them. Damp and fading are vertex colours (bake.ts): a stain in a tile repeats.
  wallpaper: {
    mean: 0.502,
    make: () => {
      const cols = 5, paper = field(8, 8, 3, 152);
      return (u, v, i) => {
        const p = u * cols, c = Math.floor(p), f = p - c;
        const stripe = 0.1 * (1 - ramp(0.012, 0.03, Math.abs(f - 0.06))) + 0.1 * (1 - ramp(0.012, 0.03, Math.abs(f - 0.94)));
        const x = f - 0.5, y = mod(v * cols + (c % 2) * 0.5, 1) - 0.5;
        const leaf = Math.hypot((Math.abs(x) - 0.1) * 1.1 - y * 0.35, y * 1.1 + 0.02), bud = Math.hypot(x, y - 0.17), stem = Math.abs(x) < 0.013 && Math.abs(y) < 0.2;
        const sprig = -0.15 * Math.max(1 - ramp(0.05, 0.085, leaf), 1 - ramp(0.045, 0.075, bud), stem ? 1 : 0);
        return 0.5 + stripe + sprig + paper[i]! * 0.1;
      };
    },
  },
  // Short coat: fine hairs lying back and down in tufts, with soft whorls.
  fur: {
    mean: 0.5,
    make: () => {
      const lain = strokes(3600, 26, [0.45, 0.3], 161), tuft = field(14, 22, 3, 162), whorl = field(3, 3, 2, 163);
      return (_u, _v, i) => 0.5 + lain[i]! * 0.15 + tuft[i]! * 0.3 + whorl[i]! * 0.22;
    },
  },
  // Skin: pores and faint creases, blotches of blood under it.
  skin: {
    mean: 0.5,
    make: () => {
      const pore = cells(34, 171), blotch = field(4, 4, 3, 173), fine = field(48, 48, 2, 174);
      return (_u, _v, i) => 0.5 + 0.07 * ramp(0.03, 0.16, pore.border[i]!) - 0.05 + fine[i]! * 0.1 + blotch[i]! * 0.2;
    },
  },
  // Worn leather: creases round soft plates, rubbed pale in places.
  leather: {
    mean: 0.5,
    make: () => {
      const plate = cells(15, 181), rub = field(4, 4, 4, 183), grain = field(40, 40, 2, 184);
      return (_u, _v, i) => 0.5 - 0.2 * (1 - ramp(0.0, 0.1, plate.border[i]!)) + rub[i]! * 0.42 + grain[i]! * 0.14;
    },
  },
  // Homespun cloth: a twill whose threads vary, fluff and wear.
  cloth: {
    mean: 0.5,
    make: () => {
      const worn = field(3, 3, 4, 191), slub = field(6, 64, 2, 192), warp = field(64, 6, 2, 193);
      return (u, v, i) => 0.5 + Math.sin((u + v) * Math.PI * 2 * 32) * 0.09 + slub[i]! * 0.2 + warp[i]! * 0.2 + worn[i]! * 0.36;
    },
  },
  // Long hair, mane and tail: strands from top to bottom in locks.
  hair: {
    mean: 0.48,
    make: () => {
      const strand = field(64, 2, 3, 201), locks = field(14, 2, 2, 202), wave = field(3, 3, 2, 203);
      return (u, _v, i) => 0.5 + strand[i]! * 0.5 + locks[i]! * 0.4 + 0.05 * Math.sin((u * 9 + wave[i]! * 1.5) * Math.PI * 2);
    },
  },
};

/** Generates the detail texture array (size per layer: 64 / 128 / 256 by quality). */
export function buildDetailTexture(size: number, anisotropy = 1): THREE.DataArrayTexture {
  const n = SURFACES.length;
  const data = new Uint8Array(size * size * n), full = new Float32Array(SIZE * SIZE), step = SIZE / size;
  SURFACES.forEach((s, layer) => {
    const pattern = PATTERNS[s].make();
    let sum = 0;
    for (let y = 0, i = 0; y < SIZE; y++) {
      const v = (y + 0.5) / SIZE;
      for (let x = 0; x < SIZE; x++, i++) sum += full[i] = clamp01(pattern((x + 0.5) / SIZE, v, i));
    }
    const shift = PATTERNS[s].mean - sum / full.length;
    for (let y = 0, o = layer * size * size; y < size; y++) for (let x = 0; x < size; x++, o++) {
      let t = 0;
      for (let j = 0; j < step; j++) for (let k = 0; k < step; k++) t += full[(y * step + j) * SIZE + x * step + k]!;
      data[o] = Math.round(clamp01(t / (step * step) + shift) * 255);
    }
  });
  const tex = new THREE.DataArrayTexture(data, size, size, n);
  tex.format = THREE.RedFormat;
  tex.type = THREE.UnsignedByteType;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = anisotropy;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Patches a material (Lambert or Basic) to multiply its diffuse colour by the
 * detail layer each vertex names (attributes `detailUv`, `detailLayer`).
 * The uniforms object is shared, so swapping the texture (quality change)
 * updates every patched material at once.
 */
export const detailUniforms = {
  detailMap: { value: null as THREE.DataArrayTexture | null },
  detailStrength: { value: 0.55 },
};

/**
 * Leaves in the map mesh (the orchard crowns) sway: how freely, 0..1, travels in the fraction of the
 * layer number, which costs no attribute. Everything else has whole numbers and stands still.
 */
export const SWAY_IN_LAYER = 0.4;
const CROWN_REACH = 0.16;

/**
 * Rain on the map (High: WET_GROUND, heightFog.ts; it costs an integrated GPU 3% of its frame even when dry): what faces up under the open sky gets darker, more so in
 * patches, and takes on a cold sheen. Only for the map mesh: never props, so originals, copies and decoys can't differ.
 * The dark and the sheen about cancel out: a wet farm is as bright as a dry one.
 */
const WET_SURFACE = /* glsl */ `
#include <normal_fragment_maps>
#ifdef WET_GROUND
float wet = 0.0;
if (airMist.z > 0.0) {
  // Up in view space is the second column of the view matrix.
  wet = airMist.z * smoothstep(0.55, 0.9, dot(normal, viewMatrix[1].xyz));
  if (wet > 0.0) {
    float roof = roofAt(textureLod(airMap, airAt(vAir.xz), 0.0).r);
    wet *= smoothstep(roof - 0.7, roof - 0.3, vAir.y) * (0.45 + 0.55 * smoothstep(0.42, 0.72, textureLod(airMap, vAir.xz * 0.09, 0.0).b));
    diffuseColor.rgb *= 1.0 - 0.34 * wet;
  }
}
#endif`;
const WET_SHEEN = /* glsl */ `
#ifdef WET_GROUND
if (wet > 0.0) {
  vec3 eye = normalize(cameraPosition - vAir);
  // The surface's own grain ripples the reflection.
  vec3 bounce = normalize(vec3(-eye.x, max(eye.y, 0.0), -eye.z) + vec3(detailShade - 0.5, 0.0, 0.5 - detailShade) * 0.35);
  float graze = 1.0 - max(eye.y, 0.0);
  // Rough ground smears the moon into a long path towards it: strict sideways, loose up and down.
  float glint = pow(max(dot(normalize(bounce.xz + 1e-4), normalize(moonDir.xz)), 0.0), 14.0) * (1.0 - 0.75 * abs(bounce.y - moonDir.y));
  vec3 light = reflectedLight.directDiffuse / max(diffuseColor.rgb, 0.03); // keeps the glint out of shadows
  outgoingLight += wet * (vec3(0.010, 0.014, 0.028) * graze * graze * graze + vec3(0.7, 0.85, 1.1) * light * glint * wet * 0.13);
}
#endif
#include <opaque_fragment>`;

/** `outdoors`: the material of the map itself, which gets wet. */
export function applyDetail(material: THREE.Material, outdoors = false): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.detailMap = detailUniforms.detailMap;
    shader.uniforms.detailStrength = detailUniforms.detailStrength;
    shader.uniforms.windTime = wind;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 detailUv;\nattribute float detailLayer;\nvarying vec2 vDetailUv;\nflat varying float vDetailLayer;\n" + WIND_GLSL)
      .replace("#include <begin_vertex>", `#include <begin_vertex>
vDetailUv = detailUv;
vDetailLayer = floor(detailLayer);
float leafSway = fract(detailLayer) * ${(CROWN_REACH / SWAY_IN_LAYER).toFixed(3)};
if (leafSway > 0.0) transformed.xz += windAt(transformed.xz, dot(transformed.xz, vec2(0.9, 1.3))) * leafSway;`);
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform highp sampler2DArray detailMap;\nuniform float detailStrength;\nvarying vec2 vDetailUv;\nflat varying float vDetailLayer;")
      .replace("#include <color_fragment>", "#include <color_fragment>\nfloat detailShade = texture(detailMap, vec3(vDetailUv, vDetailLayer)).r;\ndiffuseColor.rgb *= 1.0 + (detailShade - 0.5) * 2.0 * detailStrength;");
    if (!outdoors) return;
    shader.uniforms.moonDir = weather.moon;
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform vec3 moonDir;")
      .replace("#include <normal_fragment_maps>", WET_SURFACE)
      .replace("#include <opaque_fragment>", WET_SHEEN);
  };
  material.customProgramCacheKey = () => (outdoors ? "niddy-detail-wet" : "niddy-detail");
}
