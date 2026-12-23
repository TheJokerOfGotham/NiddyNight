import * as THREE from "three";
import type { Rect } from "@niddynight/shared";
import { hash } from "./shading.js";

/**
 * What the air needs to know about the farm, in one small texture seen from above:
 *  - R: the height of the highest surface over each spot. Whatever is well below it has a roof over it:
 *       it stays dry (detailTextures.ts) and no rain falls there (Rain.ts), without a list of buildings;
 *  - G: how open the ground is, falling off softly towards walls and zero under roofs: where mist gathers;
 *  - B: tiling noise, for drifting mist (heightFog.ts) and puddles.
 * The mist itself is a term of the fog, so it costs no transparent layers and treats every object the same.
 */
const SIZE = 512;
/** Margin around the map (m), and the range of heights stored in R. */
const MARGIN = 8, LOW = -4, RANGE = 20;
/** Higher than this above the ground is not open; nor is the inside of the cellar. */
const OPEN = 0.9, SUNK = -0.4;
/** Blur of the openness, in texels, applied twice. */
const SOFT = 7;

let area = { x: 0, z: 0, sx: 1, sz: 1 };

/** GLSL: `airAt(xz)` turns a world position into texture coordinates; `roofAt(sample)` decodes R. Fixed once the map is built. */
export function airGlsl(): string {
  const f = (v: number) => v.toFixed(6);
  return `
vec2 airAt(vec2 p) { return clamp((p - vec2(${f(area.x)}, ${f(area.z)})) * vec2(${f(1 / area.sx)}, ${f(1 / area.sz)}), 0.001, 0.999); }
float roofAt(float r) { return r * ${RANGE.toFixed(1)} + ${LOW.toFixed(1)}; }`;
}

export function buildAirMap(bounds: Rect, chunks: readonly THREE.BufferGeometry[]): THREE.DataTexture {
  area = { x: bounds.minX - MARGIN, z: bounds.minZ - MARGIN, sx: bounds.maxX - bounds.minX + 2 * MARGIN, sz: bounds.maxZ - bounds.minZ + 2 * MARGIN };
  const heights = new Float32Array(SIZE * SIZE).fill(LOW);
  for (const g of chunks) drawHeights(g, heights);

  let open = Float32Array.from(heights, (h) => (h < OPEN && h > SUNK ? 1 : 0));
  for (let pass = 0; pass < 2; pass++) open = blurRows(blurRows(open)); // blurRows also transposes

  const data = new Uint8Array(SIZE * SIZE * 4);
  for (let i = 0; i < SIZE * SIZE; i++) {
    const x = (i % SIZE) / SIZE, y = Math.floor(i / SIZE) / SIZE;
    data[i * 4] = THREE.MathUtils.clamp(((heights[i]! - LOW) / RANGE) * 255, 0, 255);
    // Half open is the foot of a wall: none there, so none on the other side of it either.
    data[i * 4 + 1] = THREE.MathUtils.smoothstep(open[i]!, 0.55, 1) * 255;
    data[i * 4 + 2] = tilingNoise(x, y) * 255;
    data[i * 4 + 3] = 255;
  }
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping; // the noise tiles; airAt() keeps the rest inside
  tex.minFilter = tex.magFilter = THREE.LinearFilter;
  tex.needsUpdate = true;
  // three.js clones the uniform textures of built-in materials, once per material. One is enough.
  tex.clone = () => tex;
  return tex;
}

/** Highest surface over the middle of each texel. Tree crowns don't count: rain and mist get under them. */
function drawHeights(g: THREE.BufferGeometry, out: Float32Array): void {
  const p = g.getAttribute("position"), layer = g.getAttribute("detailLayer"), index = g.getIndex();
  const n = index ? index.count : p.count;
  for (let i = 0; i < n; i += 3) {
    const [a, b, c] = index ? [index.getX(i), index.getX(i + 1), index.getX(i + 2)] : [i, i + 1, i + 2];
    if (layer.getX(a) % 1 > 0 || layer.getX(b) % 1 > 0 || layer.getX(c) % 1 > 0) continue;
    const ax = ((p.getX(a) - area.x) / area.sx) * SIZE - 0.5, az = ((p.getZ(a) - area.z) / area.sz) * SIZE - 0.5;
    const bx = ((p.getX(b) - area.x) / area.sx) * SIZE - 0.5, bz = ((p.getZ(b) - area.z) / area.sz) * SIZE - 0.5;
    const cx = ((p.getX(c) - area.x) / area.sx) * SIZE - 0.5, cz = ((p.getZ(c) - area.z) / area.sz) * SIZE - 0.5;
    const d = (bx - ax) * (cz - az) - (cx - ax) * (bz - az);
    if (Math.abs(d) < 1e-6) continue; // a wall
    const ay = p.getY(a), by = p.getY(b), cy = p.getY(c);
    const x0 = Math.max(0, Math.ceil(Math.min(ax, bx, cx))), x1 = Math.min(SIZE - 1, Math.floor(Math.max(ax, bx, cx)));
    const z0 = Math.max(0, Math.ceil(Math.min(az, bz, cz))), z1 = Math.min(SIZE - 1, Math.floor(Math.max(az, bz, cz)));
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const v = ((x - ax) * (cz - az) - (cx - ax) * (z - az)) / d, w = ((bx - ax) * (z - az) - (x - ax) * (bz - az)) / d;
      if (v < -1e-4 || w < -1e-4 || v + w > 1.0001) continue;
      const y = ay + (by - ay) * v + (cy - ay) * w, o = z * SIZE + x;
      if (y > out[o]!) out[o] = y;
    }
  }
}

/** Box blur along rows, written transposed: twice is a blur both ways. */
function blurRows(src: Float32Array<ArrayBuffer>): Float32Array<ArrayBuffer> {
  const out = new Float32Array(src.length);
  for (let y = 0; y < SIZE; y++) {
    const at = (x: number) => src[y * SIZE + THREE.MathUtils.clamp(x, 0, SIZE - 1)]!;
    let sum = 0;
    for (let x = -SOFT; x <= SOFT; x++) sum += at(x);
    for (let x = 0; x < SIZE; x++) {
      out[x * SIZE + y] = sum / (2 * SOFT + 1);
      sum += at(x + SOFT + 1) - at(x - SOFT);
    }
  }
  return out;
}

/** Octaves of the noise: how many lattice points across, and their values (asked for a million times, so written down once). */
const LATTICE = [5, 10, 20, 40].map((n, o) => ({ n, at: Float32Array.from({ length: n * n }, (_, k) => hash((k % n) + o * 57, Math.floor(k / n), 91)) }));

/** Four octaves of value noise that repeat at 0 and 1, stretched to about 0..1. */
function tilingNoise(u: number, v: number): number {
  let sum = 0, amp = 0.5;
  for (const { n, at } of LATTICE) {
    const x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), i1 = (i + 1) % n, j0 = j * n, j1 = ((j + 1) % n) * n;
    let s = x - i, t = y - j;
    s *= s * (3 - 2 * s); t *= t * (3 - 2 * t);
    const a = at[j0 + i]! + (at[j0 + i1]! - at[j0 + i]!) * s, b = at[j1 + i]! + (at[j1 + i1]! - at[j1 + i]!) * s;
    sum += amp * (a + (b - a) * t);
    amp *= 0.5;
  }
  return THREE.MathUtils.clamp((sum / 0.9375 - 0.5) * 1.7 + 0.5, 0, 1);
}
