import * as THREE from "three";
import { SURFACES, SWAY_IN_LAYER, type Surface } from "../render/detailTextures.js";
import type { Builder } from "./staticGeometry.js";
import type { Occluders } from "./occlusion.js";

/** Triangles of the builder that came from one shape. */
export interface BakeRange {
  start: number;
  end: number;
  /** Index of the shape in the map (it never shades itself); -1 for trim. */
  own: number;
  /** full: contact shading, weathering, extra vertices. light: shading only where it changes. */
  mode: "full" | "light";
}

/** A model standing in the map. Its shading is baked already. */
export interface Placed { geometry: THREE.BufferGeometry; pos: readonly [number, number, number]; yaw: number; scale: number; /** Its crown moves in the wind (SWAY_IN_LAYER). */ leafy: boolean }

/** No edge of a weathered surface is longer than this (m), so the weathering has vertices to live in. */
const MAX_EDGE: Partial<Record<Surface, number>> = {
  wallpaper: 1.2, siding: 1.6, boards: 1.6, shingles: 1.8, corrugated: 1.8, concrete: 1.8, planks: 2, metal: 2, tile: 1.6, soil: 2.2, grass: 3.2,
};

/** How finely the light is followed: shortest edge (m), largest error between two vertices, and how far apart plain vertices may be. */
const DETAIL = {
  coarse: { shortest: 0.75, bend: 0.15, reach: 4, spread: 2.4 },
  medium: { shortest: 0.5, bend: 0.09, reach: 2.2, spread: 1.4 },
  fine: { shortest: 0.36, bend: 0.065, reach: 1.5, spread: 1 },
} as const;
export type MapDetail = keyof typeof DETAIL;


interface Vert { x: number; y: number; z: number; u: number; v: number; r: number; g: number; b: number; light: number; /** What its place on an outside wall has weathered to: a colour multiplier. */ wr: number; wg: number; wb: number; /** Its number in the chunk, once written. */ id: number; face: number }

/** Chunk borders on the ground plane: they follow the gaps between the farm's areas. */
const SPLIT_X = [-4, 28, 44], SPLIT_Z = [-52, -17];

/**
 * Turns the plain triangles of the map into what the client draws: contact shading and weathering in
 * the vertex colours, with vertices added only where the light bends, indexed, and cut into chunks
 * the camera can skip. All of it happens once at start-up; every new vertex lies on the triangle it
 * splits, and an edge is split by rules that only look at the edge, so neighbours never come apart.
 */
export function bakeChunks(b: Builder, ranges: readonly BakeRange[], placed: readonly Placed[], solids: Occluders, detail: MapDetail): THREE.BufferGeometry[] {
  const { shortest, bend, reach, spread } = DETAIL[detail];
  const chunks = Array.from({ length: (SPLIT_X.length + 1) * (SPLIT_Z.length + 1) }, () => new ChunkWriter());
  const chunkAt = (x: number, z: number) => {
    let i = 0, k = 0;
    while (i < SPLIT_X.length && x > SPLIT_X[i]!) i++;
    while (k < SPLIT_Z.length && z > SPLIT_Z[k]!) k++;
    return chunks[i + k * (SPLIT_X.length + 1)]!;
  };
  for (const p of placed) chunkAt(p.pos[0], p.pos[2]).place(p);
  const { pos, nrm, col, uv, layer } = b;
  let surface: Surface = "flat", own = -1, maxEdge = 9, light = false, nx = 0, ny = 0, nz = 0, layerId = 0;
  let out = chunks[0]!;

  const wear = noted.get(solids);
  /** The outside wall this face is on, with what stains it. */
  let site: Site | null = null;
  // Neighbouring triangles of a face ask for the same points: remember the latest ones.
  const cache: Array<Vert | undefined> = new Array(8192);
  let face = 0, lastOwn: BakeRange | null = null;
  const vert = (x: number, y: number, z: number, u: number, v: number, r: number, g: number, bl: number): Vert => {
    const slot = hashOf(x, y, z, 0, 0, 0, 0, 0) & 8191, old = cache[slot];
    if (old && old.face === face && old.x === x && old.y === y && old.z === z && old.r === r && old.g === g && old.b === bl) return old;
    const w = site ? age(site, x, y, z, g < r * 0.25) : PLAIN;
    return (cache[slot] = { x, y, z, u, v, r, g, b: bl, light: solids.light(x, y, z, nx, ny, nz, own), wr: w[0]!, wg: w[1]!, wb: w[2]!, id: -1, face });
  };
  /** The vertex to add in the middle of an edge, or null when the edge stays whole. */
  const split = (a: Vert, c: Vert): Vert | null => {
    const len = Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z);
    if (len < shortest * (light ? 3 : 2)) return null;
    const m = vert((a.x + c.x) / 2, (a.y + c.y) / 2, (a.z + c.z) / 2, (a.u + c.u) / 2, (a.v + c.v) / 2, (a.r + c.r) / 2, (a.g + c.g) / 2, (a.b + c.b) / 2);
    if (Math.abs(m.light - (a.light + c.light) / 2) > (light ? 0.12 : bend)) return m;
    if (light) return null;
    if (site && Math.abs(m.wg - (a.wg + c.wg) / 2) > bend) return m;
    if (len > maxEdge * spread) return m;
    return len > reach && solids.near(m.x, m.y, m.z, nx, ny, nz, own, len / 2 + 0.15) ? m : null;
  };
  const emit = (p: Vert): number => {
    if (p.id >= 0) return p.id;
    const t = light ? PLAIN : weather(surface, p.x, p.y, p.z, nx, ny, nz);
    return p.id = out.vertex(p.x, p.y, p.z, nx, ny, nz, p.r * p.light * t[0]! * p.wr, p.g * p.light * t[1]! * p.wg, p.b * p.light * t[2]! * p.wb, p.u, p.v, layerId);
  };
  const probe = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  /** Pressed against one other solid all over: nobody can ever see it. */
  const hidden = (a: Vert, c: Vert, d: Vert): boolean => {
    if (a.light > 0.62 || c.light > 0.62 || d.light > 0.62) return false;
    const ox = nx * 0.01, oy = ny * 0.01, oz = nz * 0.01;
    // A touch inside the corners, so an edge that only meets the solid's own edge still counts.
    const mx = (a.x + c.x + d.x) / 3, my = (a.y + c.y + d.y) / 3, mz = (a.z + c.z + d.z) / 3, t = 0.004;
    let i = 0;
    for (const q of [a, c, d]) { probe[i++] = q.x + (mx - q.x) * t + ox; probe[i++] = q.y + (my - q.y) * t + oy; probe[i++] = q.z + (mz - q.z) * t + oz; }
    if (solids.buried(probe, own)) return true;
    // Or against several: the sides of the ground blocks. Small pieces only, so no gap slips between the samples.
    if (Math.max(Math.hypot(a.x - c.x, a.y - c.y, a.z - c.z), Math.hypot(d.x - c.x, d.y - c.y, d.z - c.z), Math.hypot(a.x - d.x, a.y - d.y, a.z - d.z)) > 2.3) return false;
    if (!solids.inside(mx + ox, my + oy, mz + oz, own)) return false;
    for (let j = 0; j < 9; j += 3) {
      const k = (j + 3) % 9;
      if (!solids.inside(probe[j]!, probe[j + 1]!, probe[j + 2]!, own)) return false;
      if (!solids.inside((probe[j]! + probe[k]!) / 2, (probe[j + 1]! + probe[k + 1]!) / 2, (probe[j + 2]! + probe[k + 2]!) / 2, own)) return false;
    }
    return true;
  };
  const tri = (a: Vert, c: Vert, d: Vert, depth: number): void => {
    if (hidden(a, c, d)) return;
    const m = depth > 0 ? split(a, c) : null, n = depth > 0 ? split(c, d) : null, o = depth > 0 ? split(d, a) : null;
    const k = depth - 1;
    if (m && n && o) { tri(a, m, o, k); tri(m, c, n, k); tri(o, n, d, k); tri(m, n, o, k); }
    else if (m && n) { tri(m, c, n, k); quad(a, m, n, d, k); }
    else if (n && o) { tri(n, d, o, k); quad(c, n, o, a, k); }
    else if (o && m) { tri(o, a, m, k); quad(d, o, m, c, k); }
    else if (m) { tri(a, m, d, k); tri(m, c, d, k); }
    else if (n) { tri(c, n, a, k); tri(n, d, a, k); }
    else if (o) { tri(d, o, c, k); tri(o, a, c, k); }
    else out.index.push(emit(a), emit(c), emit(d));
  };
  /** Cut along the diagonal whose ends are more alike: shading then follows the corner instead of crossing it. */
  const quad = (a: Vert, c: Vert, d: Vert, e: Vert, k: number): void => {
    const p = Math.hypot(a.x - d.x, a.y - d.y, a.z - d.z), q = Math.hypot(c.x - e.x, c.y - e.y, c.z - e.z);
    if (p <= q) { tri(a, c, d, k); tri(a, d, e, k); }
    else { tri(a, c, e, k); tri(c, d, e, k); }
  };

  for (const range of ranges) {
    own = range.own;
    light = range.mode === "light";
    for (let i = range.start; i < range.end; i += 3) {
      const cx = (pos[i * 3]! + pos[i * 3 + 3]! + pos[i * 3 + 6]!) / 3, cz = (pos[i * 3 + 2]! + pos[i * 3 + 5]! + pos[i * 3 + 8]!) / 3;
      const chunk = chunkAt(cx, cz);
      // Same face as the last triangle (shape, plane, pattern, chunk)? Then its points can be shared.
      if (chunk !== out || lastOwn !== range || nx !== nrm[i * 3] || ny !== nrm[i * 3 + 1] || nz !== nrm[i * 3 + 2] || layerId !== layer[i]) {
        face++;
        site = wear && !light ? siteOf(wear, nrm[i * 3]!, nrm[i * 3 + 2]!, cx, cz) : null;
      }
      out = chunk;
      lastOwn = range;
      if (nrm[i * 3 + 1]! < -0.9 && SURFACES[Math.floor(layer[i]!)] === "soil") continue; // the underside of the ground
      if (Math.abs(nrm[i * 3 + 1]!) < 0.1 && SURFACES[Math.floor(layer[i]!)] === "soil" && (cx < -46 || cx > 60 || cz < -40 || cz > 23.9)) continue; // and its outer edges
      nx = nrm[i * 3]!; ny = nrm[i * 3 + 1]!; nz = nrm[i * 3 + 2]!;
      layerId = layer[i]!;
      surface = SURFACES[layerId]!;
      maxEdge = surface === "soil" && ny > 0.5 ? 3.2 : MAX_EDGE[surface] ?? 4;
      const [a, c, d] = [i, i + 1, i + 2].map((k) =>
        vert(pos[k * 3]!, pos[k * 3 + 1]!, pos[k * 3 + 2]!, uv[k * 2]!, uv[k * 2 + 1]!, col[k * 3]!, col[k * 3 + 1]!, col[k * 3 + 2]!)) as [Vert, Vert, Vert];
      tri(a, c, d, light ? (own < 0 ? 0 : 2) : 7);
    }
  }
  return chunks.filter((c) => c.index.length > 0).map((c) => c.geometry());
}

// ------------------------------------------------------------------ weathering

const PLAIN = [1, 1, 1] as const;

/** An outside wall: runs along `axis` from a to b at `at` on the other one, and looks towards `out`. */
export interface WornWall { axis: "x" | "z"; at: number; out: 1 | -1; a: number; b: number; foot: number; /** Rain runs down from this height: how much of it, 0..1. */ eave: number; rain: number }
/** A stain on a wall below (soot: above) the point (u, y): half its width, how far it goes, how strong it is. */
export interface Run { kind: "rain" | "rust" | "soot"; axis: "x" | "z"; at: number; out: 1 | -1; u: number; y: number; w: number; len: number; much: number }
export interface Wear { walls: readonly WornWall[]; runs: readonly Run[] }
interface Site { alongX: boolean; wall: WornWall | null; runs: Run[] }

/** By the map's solids, which are what the map's trim and its baking have in common. */
const noted = new WeakMap<Occluders, Wear>();
/** Says where the weather gets at the walls. Before bakeChunks(). */
export function noteWear(solids: Occluders, wear: Wear): void {
  noted.set(solids, wear);
}

/** What weathers an upright face, or null. Trim up to a hand's breadth in front of the wall ages with it. */
function siteOf(wear: Wear, nx: number, nz: number, x: number, z: number): Site | null {
  const alongX = Math.abs(nz) > 0.999;
  if (!alongX && Math.abs(nx) < 0.999) return null;
  const out = alongX ? nz : nx, u = alongX ? x : z, at = alongX ? z : x;
  const here = (w: { axis: "x" | "z"; at: number; out: number }) => (w.axis === "x") === alongX && w.out * out > 0 && (at - w.at) * w.out > -0.03 && (at - w.at) * w.out < 0.13;
  const wall = wear.walls.find((w) => here(w) && u > w.a - 0.3 && u < w.b + 0.3) ?? null, runs = wear.runs.filter(here);
  return wall || runs.length ? { alongX, wall, runs } : null;
}

const aged = [1, 1, 1];
/** Colour multiplier for a place on a weathered wall (`red`: of barn paint, which wears off down to the wood). The answer is only good until the next call. */
function age(s: Site, x: number, y: number, z: number, red: boolean): readonly number[] {
  const u = s.alongX ? x : z, w = s.wall;
  let r = 1, g = 1, b = 1;
  if (w) {
    // Dry, sun-bleached boards make up for what the dirt takes.
    const bleach = 1.12 + 0.06 * step(1, 3, y - w.foot) * (w.out > 0 || w.axis === "z" ? 1 : 0);
    r = g = b = bleach;
    const at = w.at * 3.7, h = y - w.foot;
    if (red) {
      const bare = step(0.48, 0.78, noise(u * 1.5, y * 0.32, at + 11) + 0.2 * step(1.8, 0, h)) * 0.62;
      r *= 1 - 0.3 * bare; g *= 1 + 1.35 * bare; b *= 1 + 1.7 * bare;
    }
    if (y < w.eave + 0.2) {
      const run = step(0.45, 0.72, noise(u * 1.25, 0.5, at) * 0.65 + noise(u * 2.9, 7.5, at) * 0.35) * Math.exp(-Math.max(0, w.eave - y) / 2.3) * w.rain;
      r *= 1 - 0.6 * run; g *= 1 - 0.54 * run; b *= 1 - 0.55 * run;
    }
    if (h < 1.7) {
      const splash = step(0.4 + 0.7 * noise(u * 0.9, 2.5, at), 0, h), damp = step(1.6, 0.1, h) * step(0.38, 0.7, noise(u * 0.45, 4.5, at)) * (w.axis === "x" && w.out < 0 ? 1 : 0.45);
      r *= (1 - 0.42 * splash) * (1 - 0.5 * damp); g *= (1 - 0.48 * splash) * (1 - 0.14 * damp); b *= (1 - 0.6 * splash) * (1 - 0.46 * damp);
    }
  }
  for (const q of s.runs) {
    const d = (q.kind === "soot" ? y - q.y : q.y - y) / q.len;
    if (d < -0.12 || d > 1) continue;
    // Wavy sides; a little wider where it starts, or higher up for smoke.
    const side = Math.abs(u - q.u + (noise(y * 1.7, q.u, 3) - 0.5) * 0.3) / q.w, k = q.much * step(1.15, 0.45, side) * step(1, 0.05, d) * step(-0.12, 0.03, d);
    if (q.kind === "rain") { r *= 1 - 0.55 * k; g *= 1 - 0.5 * k; b *= 1 - 0.53 * k; }
    else if (q.kind === "rust") { r *= 1 - 0.1 * k; g *= 1 - 0.46 * k; b *= 1 - 0.68 * k; }
    else { r *= 1 - 0.58 * k; g *= 1 - 0.6 * k; b *= 1 - 0.6 * k; }
  }
  aged[0] = r; aged[1] = g; aged[2] = b;
  return aged;
}

function rnd(x: number, y: number, z: number): number {
  let h = Math.imul(x, 0x165667b1) ^ Math.imul(y, 0x85ebca6b) ^ Math.imul(z, 0x27d4eb2d);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/** Smooth 3D value noise, 0..1. */
function noise(x: number, y: number, z: number): number {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  let fx = x - i, fy = y - j, fz = z - k;
  fx *= fx * (3 - 2 * fx); fy *= fy * (3 - 2 * fy); fz *= fz * (3 - 2 * fz);
  const mix = (a: number, b: number, t: number) => a + (b - a) * t;
  return mix(
    mix(mix(rnd(i, j, k), rnd(i + 1, j, k), fx), mix(rnd(i, j + 1, k), rnd(i + 1, j + 1, k), fx), fy),
    mix(mix(rnd(i, j, k + 1), rnd(i + 1, j, k + 1), fx), mix(rnd(i, j + 1, k + 1), rnd(i + 1, j + 1, k + 1), fx), fy), fz);
}
const step = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * Large-scale age of a surface as a colour multiplier: what a small repeating tile can't show without
 * showing its repeat. Averages about 1, so nothing gets brighter or darker overall.
 */
function weather(surface: Surface, x: number, y: number, z: number, nx: number, ny: number, nz: number): readonly number[] {
  switch (surface) {
    case "wallpaper": {
      const damp = step(0.55, 0.85, noise(x * 0.55, y * 0.8, z * 0.55)), fade = noise(x * 0.23 + 9, y * 0.3, z * 0.23) - 0.5;
      const k = 1.04 + fade * 0.2 - damp * 0.26;
      return [k * (1 + damp * 0.04), k, k * (1 - damp * 0.1)];
    }
    case "siding": case "boards": {
      const grime = step(1.6, 0, y) * (0.5 + noise(x * 0.7, 3, z * 0.7)) * 0.22, fade = noise(x * 0.3, y * 0.25, z * 0.3) - 0.5;
      const k = 1.05 + fade * 0.26 - grime;
      return [k * (1 - grime * 0.25), k, k * (1 - grime * 0.3)];
    }
    case "shingles": {
      // Moss keeps to the side the sun never reaches.
      const north = nz < -0.2, moss = step(north ? 0.36 : 0.58, north ? 0.66 : 0.85, noise(x * 0.45, y * 0.45, z * 0.45)) * (ny > 0.2 ? 1 : 0), k = 1.01 + (noise(x * 0.9, y, z * 0.9 + 5) - 0.5) * 0.3;
      return [k * (1 - moss * 0.2), k * (1 + moss * 0.2), k * (1 - moss * 0.3)];
    }
    case "corrugated": case "metal": {
      // On a roof it runs down the slope.
      const steep = ny > 0.2 && ny < 0.99, alongX = Math.abs(nx) > Math.abs(nz);
      const rust = steep ? step(0.5, 0.82, alongX ? noise(x * 0.16 + 3, 1, z * 0.6) : noise(x * 0.6 + 3, 1, z * 0.16)) : step(0.55, 0.85, noise(x * 0.5 + 3, y * 0.35, z * 0.5)), k = 1.02 + (noise(x * 0.3, y * 0.3, z * 0.3 + 7) - 0.5) * 0.16;
      return [k * (1 + rust * 0.05), k * (1 - rust * 0.2), k * (1 - rust * 0.36)];
    }
    case "concrete": case "stone": case "tile": {
      const k = 1 + (noise(x * 0.5, y * 0.5, z * 0.5 + 2) - 0.5) * 0.24;
      return [k, k, k * 0.985];
    }
    case "planks": {
      const k = 1 + (noise(x * 0.4, y * 0.6, z * 0.4 + 4) - 0.5) * 0.24;
      return [k, k, k];
    }
    default: return PLAIN;
  }
}

// ------------------------------------------------------------------ output

const STRIDE = 12;

/** Vertices of one chunk, shared between triangles. Normals and colours are packed: they need no more. */
class ChunkWriter {
  readonly index: number[] = [];
  /** Position, normal, colour, pattern UV, layer. */
  private data = new Float64Array(STRIDE * 4096);
  private count = 0;
  private table = new Int32Array(1 << 13).fill(-1);
  /** Vertices of placed models come first and are never looked up. */
  private hashed = 0;

  vertex(x: number, y: number, z: number, nx: number, ny: number, nz: number, r: number, g: number, b: number, u: number, v: number, layer: number): number {
    if (this.count * STRIDE === this.data.length) this.room(1);
    const d = this.data;
    const h = hashOf(x, y, z, nx, ny, nz, r, u);
    const mask = this.table.length - 1;
    for (let slot = h & mask; ; slot = (slot + 1) & mask) {
      const i = this.table[slot]!;
      if (i < 0) {
        this.table[slot] = this.count;
        const k = this.count * STRIDE;
        d[k] = x; d[k + 1] = y; d[k + 2] = z; d[k + 3] = nx; d[k + 4] = ny; d[k + 5] = nz; d[k + 6] = r; d[k + 7] = g; d[k + 8] = b; d[k + 9] = u; d[k + 10] = v; d[k + 11] = layer;
        this.count++;
        if (++this.hashed * 2 > this.table.length) this.grow();
        return this.count - 1;
      }
      const k = i * STRIDE;
      if (d[k] === x && d[k + 1] === y && d[k + 2] === z && d[k + 3] === nx && d[k + 4] === ny && d[k + 5] === nz && d[k + 6] === r && d[k + 7] === g && d[k + 8] === b
        && d[k + 9] === u && d[k + 10] === v && d[k + 11] === layer) return i;
    }
  }

  /** Copies a model in. Call before the first vertex(). */
  place(p: Placed): void {
    const { data: from, index } = compact(p.geometry), n = from.length / STRIDE, first = this.count, c = Math.cos(p.yaw), s = Math.sin(p.yaw), [x, y, z] = p.pos, k = p.scale;
    this.room(n);
    const d = this.data;
    for (let i = 0, a = 0, o = first * STRIDE; i < n; i++, a += STRIDE, o += STRIDE) {
      const px = from[a]! * k, py = from[a + 1]!, pz = from[a + 2]! * k, nx = from[a + 3]!, nz = from[a + 5]!;
      d[o] = x + px * c + pz * s; d[o + 1] = y + py * k; d[o + 2] = z - px * s + pz * c;
      d[o + 3] = nx * c + nz * s; d[o + 4] = from[a + 4]!; d[o + 5] = -nx * s + nz * c;
      d[o + 6] = from[a + 6]!; d[o + 7] = from[a + 7]!; d[o + 8] = from[a + 8]!;
      d[o + 9] = from[a + 9]! * k; d[o + 10] = from[a + 10]! * k;
      // A tree's crown moves in the wind, more towards its top.
      d[o + 11] = from[a + 11]! + (p.leafy ? SWAY_IN_LAYER * Math.min(1, Math.max(0, (py - 1.5) / 2.5)) : 0);
    }
    this.count += n;
    for (let i = 0; i < index.length; i++) this.index.push(first + index[i]!);
  }

  private room(more: number): void {
    let size = this.data.length;
    while ((this.count + more) * STRIDE > size) size *= 2;
    if (size === this.data.length) return;
    const data = new Float64Array(size);
    data.set(this.data);
    this.data = data;
  }

  private grow(): void {
    const table = new Int32Array(this.table.length * 4).fill(-1), mask = table.length - 1, d = this.data;
    for (const i of this.table) {
      if (i < 0) continue;
      const k = i * STRIDE;
      let slot = hashOf(d[k]!, d[k + 1]!, d[k + 2]!, d[k + 3]!, d[k + 4]!, d[k + 5]!, d[k + 6]!, d[k + 9]!) & mask;
      while (table[slot]! >= 0) slot = (slot + 1) & mask;
      table[slot] = i;
    }
    this.table = table;
  }

  geometry(): THREE.BufferGeometry {
    const n = this.count, d = this.data;
    const p = new Float32Array(n * 3), nr = new Int8Array(n * 4), c = new Uint16Array(n * 4), uv = new Float32Array(n * 2), l = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const k = i * STRIDE;
      for (let j = 0; j < 3; j++) {
        p[i * 3 + j] = d[k + j]!;
        nr[i * 4 + j] = Math.round(d[k + 3 + j]! * 127);
        c[i * 4 + j] = Math.round(Math.min(1, Math.max(0, d[k + 6 + j]!)) * 65535);
      }
      c[i * 4 + 3] = 65535;
      uv[i * 2] = d[k + 9]!;
      uv[i * 2 + 1] = d[k + 10]!;
      l[i] = d[k + 11]!;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(p, 3));
    g.setAttribute("normal", new THREE.BufferAttribute(nr, 4, true));
    // Three components at a four-component stride: a 4-component colour would be another shader variant of the shared material.
    g.setAttribute("color", new THREE.InterleavedBufferAttribute(new THREE.InterleavedBuffer(c, 4), 3, 0, true));
    g.setAttribute("detailUv", new THREE.BufferAttribute(uv, 2));
    g.setAttribute("detailLayer", new THREE.BufferAttribute(l, 1));
    g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(this.index, 1) : new THREE.Uint16BufferAttribute(this.index, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** A loaded model with its corners shared again (the library keeps them apart), worked out once per model. */
const compacted = new WeakMap<THREE.BufferGeometry, { data: Float32Array; index: Uint32Array }>();
function compact(g: THREE.BufferGeometry): { data: Float32Array; index: Uint32Array } {
  let out = compacted.get(g);
  if (out) return out;
  const { position, normal, color, detailUv, detailLayer } = g.attributes as Record<string, THREE.BufferAttribute>;
  const n = position!.count, data = new Float32Array(n * STRIDE), index = new Uint32Array(n);
  let size = 64;
  while (size < n * 2) size *= 2;
  const table = new Int32Array(size).fill(-1), mask = size - 1;
  let count = 0;
  for (let i = 0; i < n; i++) {
    const k = count * STRIDE;
    data[k] = position!.getX(i); data[k + 1] = position!.getY(i); data[k + 2] = position!.getZ(i);
    data[k + 3] = normal!.getX(i); data[k + 4] = normal!.getY(i); data[k + 5] = normal!.getZ(i);
    data[k + 6] = color!.getX(i); data[k + 7] = color!.getY(i); data[k + 8] = color!.getZ(i);
    data[k + 9] = detailUv!.getX(i); data[k + 10] = detailUv!.getY(i); data[k + 11] = detailLayer!.getX(i);
    for (let slot = hashOf(data[k]!, data[k + 1]!, data[k + 2]!, data[k + 3]!, data[k + 4]!, data[k + 5]!, data[k + 6]!, data[k + 9]!) & mask; ; slot = (slot + 1) & mask) {
      const o = table[slot]!;
      if (o < 0) { table[slot] = index[i] = count++; break; }
      let same = true;
      for (let j = 0; j < STRIDE && same; j++) same = data[o * STRIDE + j] === data[k + j];
      if (same) { index[i] = o; break; }
    }
  }
  compacted.set(g, (out = { data: data.slice(0, count * STRIDE), index }));
  return out;
}

const f32 = new Float32Array(1), i32 = new Int32Array(f32.buffer);
function hashOf(a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number): number {
  let t = 0;
  f32[0] = a; t = Math.imul(t ^ i32[0]!, 0x9e3779b1); t ^= t >>> 15;
  f32[0] = b; t = Math.imul(t ^ i32[0]!, 0x9e3779b1); t ^= t >>> 15;
  f32[0] = c; t = Math.imul(t ^ i32[0]!, 0x9e3779b1); t ^= t >>> 15;
  f32[0] = d + e * 3 + f * 7; t = Math.imul(t ^ i32[0]!, 0x9e3779b1); t ^= t >>> 15;
  f32[0] = g; t = Math.imul(t ^ i32[0]!, 0x9e3779b1); t ^= t >>> 15;
  f32[0] = h; t = Math.imul(t ^ i32[0]!, 0x9e3779b1); t ^= t >>> 13;
  return t;
}
