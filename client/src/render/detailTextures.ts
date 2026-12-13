import * as THREE from "three";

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
] as const;
export type Surface = (typeof SURFACES)[number];

/** World metres covered by one repeat of each pattern. */
export const SURFACE_TILE: Record<Surface, number> = {
  flat: 4, planks: 1.4, boards: 1.8, siding: 1.4, shingles: 1.1, corrugated: 1.2, stone: 1.6, concrete: 2.5,
  soil: 3, grass: 3, fabric: 0.7, bark: 1.2, metal: 1.4, hay: 0.9, tile: 0.8, wallpaper: 1.2,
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
const smooth = (t: number) => t * t * (3 - 2 * t);

/** Value noise on a lattice that wraps every `period` cells (so the texture tiles). */
function noise(x: number, y: number, period: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = smooth(x - x0), fy = smooth(y - y0);
  const a = hash(mod(x0, period), mod(y0, period), seed), b = hash(mod(x0 + 1, period), mod(y0, period), seed);
  const c = hash(mod(x0, period), mod(y0 + 1, period), seed), d = hash(mod(x0 + 1, period), mod(y0 + 1, period), seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

/** Fractal noise, 0..1, tileable over the unit square (u, v in 0..1). */
function fbm(u: number, v: number, freqX: number, freqY: number, octaves: number, seed: number): number {
  let sum = 0, amp = 0.5, norm = 0, fx = freqX, fy = freqY;
  for (let o = 0; o < octaves; o++) {
    // Different x/y frequencies need a common period per axis: wrap each at its own frequency.
    sum += amp * noise2(u * fx, v * fy, fx, fy, seed + o * 17);
    norm += amp;
    amp *= 0.5;
    fx *= 2;
    fy *= 2;
  }
  return sum / norm;
}
function noise2(x: number, y: number, px: number, py: number, seed: number): number {
  const x0 = Math.floor(x), y0 = Math.floor(y);
  const fx = smooth(x - x0), fy = smooth(y - y0);
  const h = (i: number, j: number) => hash(mod(i, px), mod(j, py), seed);
  const a = h(x0, y0), b = h(x0 + 1, y0), c = h(x0, y0 + 1), d = h(x0 + 1, y0 + 1);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
void noise;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

// ------------------------------------------------------------------ patterns (u, v in 0..1 -> 0..1, 0.5 neutral)

type Pattern = (u: number, v: number) => number;

const PATTERNS: Record<Surface, Pattern> = {
  flat: (u, v) => 0.5 + (fbm(u, v, 4, 4, 3, 1) - 0.5) * 0.12,
  planks: (u, v) => {
    const rows = 6, r = Math.floor(v * rows), f = v * rows - r;
    const tint = (hash(r, 3, 11) - 0.5) * 0.18;
    const grain = (fbm(u + hash(r, 1, 12), v, 2, 24, 3, 13) - 0.5) * 0.35;
    const gap = f < 0.06 || f > 0.96 ? -0.32 : 0;
    const knot = fbm(u, v, 6, 6, 2, 14) > 0.78 ? -0.12 : 0;
    return clamp01(0.52 + tint + grain + gap + knot);
  },
  boards: (u, v) => {
    const cols = 5, c = Math.floor(u * cols), f = u * cols - c;
    const tint = (hash(c, 5, 21) - 0.5) * 0.2;
    const grain = (fbm(u, v + hash(c, 2, 22), 24, 2, 3, 23) - 0.5) * 0.35;
    const batten = f < 0.08 ? 0.12 : f < 0.11 ? -0.28 : 0;
    const weather = (fbm(u, v, 3, 3, 3, 24) - 0.5) * 0.3;
    return clamp01(0.5 + tint + grain + batten + weather);
  },
  siding: (u, v) => {
    const rows = 7, r = Math.floor(v * rows), f = v * rows - r;
    const lap = (f - 0.5) * 0.28 + (f < 0.07 ? -0.25 : 0);
    const peel = fbm(u, v, 5, 5, 4, 31) > 0.62 ? 0.18 : 0;
    const dirt = (fbm(u, v, 2, 6, 3, 32) - 0.5) * 0.25 + (1 - v) * 0.0;
    return clamp01(0.5 + lap + peel + dirt);
  },
  shingles: (u, v) => {
    const rows = 7, r = Math.floor(v * rows), f = v * rows - r;
    const off = (r % 2) * 0.5;
    const cols = 5, cu = u * cols + off, c = Math.floor(cu), fc = cu - c;
    const tint = (hash(mod(c, cols), r, 41) - 0.5) * 0.25;
    const gap = f < 0.08 || fc < 0.04 ? -0.3 : 0;
    const moss = fbm(u, v, 4, 4, 4, 42) > 0.66 ? 0.1 : 0;
    return clamp01(0.5 + tint + gap + (f - 0.5) * 0.15 + moss + (fbm(u, v, 16, 16, 2, 43) - 0.5) * 0.12);
  },
  corrugated: (u, v) => {
    const wave = Math.sin(u * Math.PI * 2 * 12) * 0.16;
    const rust = (fbm(u, v, 6, 2, 4, 51) - 0.5) * 0.45;
    const streak = (fbm(u, v, 20, 1, 2, 52) - 0.5) * 0.25;
    return clamp01(0.52 + wave + rust * (rust < 0 ? 1.3 : 0.6) + streak);
  },
  stone: (u, v) => {
    const n = 4;
    let best = 9, second = 9, id = 0;
    for (let i = -1; i <= n; i++) for (let j = -1; j <= n; j++) {
      const px = (i + hash(mod(i, n), mod(j, n), 61)) / n, py = (j + hash(mod(i, n), mod(j, n), 62)) / n;
      const d = Math.hypot(u - px, v - py);
      if (d < best) { second = best; best = d; id = mod(i, n) * 7 + mod(j, n); }
      else if (d < second) second = d;
    }
    const mortar = second - best < 0.025 ? -0.3 : 0;
    return clamp01(0.5 + (hash(id, 1, 63) - 0.5) * 0.3 + mortar + (fbm(u, v, 8, 8, 3, 64) - 0.5) * 0.25);
  },
  concrete: (u, v) => clamp01(0.5 + (fbm(u, v, 3, 3, 5, 71) - 0.5) * 0.35 + (fbm(u, v, 1, 8, 2, 72) > 0.7 ? -0.1 : 0)),
  soil: (u, v) => clamp01(0.5 + (fbm(u, v, 6, 6, 5, 81) - 0.5) * 0.55 + (hash(Math.floor(u * 64), Math.floor(v * 64), 82) > 0.97 ? 0.2 : 0)),
  grass: (u, v) => clamp01(0.5 + (fbm(u, v, 12, 8, 3, 91) - 0.5) * 0.3 + (fbm(u, v, 3, 3, 3, 92) - 0.5) * 0.3),
  fabric: (u, v) => clamp01(0.5 + Math.sin(u * Math.PI * 2 * 24) * Math.sin(v * Math.PI * 2 * 24) * 0.08 + (fbm(u, v, 4, 4, 3, 101) - 0.5) * 0.25),
  bark: (u, v) => clamp01(0.5 + (fbm(u, v, 10, 1, 4, 111) - 0.5) * 0.6 + (fbm(u, v, 3, 3, 2, 112) - 0.5) * 0.2),
  metal: (u, v) => {
    const brushed = (fbm(u, v, 1, 48, 2, 121) - 0.5) * 0.12;
    const rust = fbm(u, v, 4, 4, 5, 122);
    return clamp01(0.55 + brushed + (rust > 0.6 ? -(rust - 0.6) * 1.2 : 0) + (fbm(u, v, 2, 2, 2, 123) - 0.5) * 0.2);
  },
  hay: (u, v) => {
    const straw = Math.sin((u * 30 + v * 6 + fbm(u, v, 4, 4, 2, 131) * 3) * Math.PI * 2) * 0.12;
    return clamp01(0.52 + straw + (fbm(u, v, 12, 12, 3, 132) - 0.5) * 0.35);
  },
  tile: (u, v) => {
    const n = 4, fu = u * n - Math.floor(u * n), fv = v * n - Math.floor(v * n);
    const grout = fu < 0.05 || fv < 0.05 ? -0.3 : 0;
    return clamp01(0.55 + grout + (hash(Math.floor(u * n), Math.floor(v * n), 141) - 0.5) * 0.12 + (fbm(u, v, 4, 4, 3, 142) - 0.5) * 0.18);
  },
  wallpaper: (u, v) => {
    const stripe = Math.sin(u * Math.PI * 2 * 8) > 0.6 ? 0.06 : 0;
    const stain = fbm(u, v, 2, 3, 4, 151) > 0.66 ? -0.18 : 0;
    return clamp01(0.5 + stripe + stain + (fbm(u, v, 8, 8, 2, 152) - 0.5) * 0.12);
  },
};

/** Generates the detail texture array (size per layer: 64 / 128 / 256 by quality). */
export function buildDetailTexture(size: number, anisotropy = 1): THREE.DataArrayTexture {
  const n = SURFACES.length;
  const data = new Uint8Array(size * size * n);
  SURFACES.forEach((s, layer) => {
    const pat = PATTERNS[s];
    const off = layer * size * size;
    for (let y = 0; y < size; y++) {
      const v = (y + 0.5) / size;
      for (let x = 0; x < size; x++) data[off + y * size + x] = Math.round(pat((x + 0.5) / size, v) * 255);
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

export function applyDetail(material: THREE.Material): void {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.detailMap = detailUniforms.detailMap;
    shader.uniforms.detailStrength = detailUniforms.detailStrength;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute vec2 detailUv;\nattribute float detailLayer;\nvarying vec2 vDetailUv;\nflat varying float vDetailLayer;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvDetailUv = detailUv;\nvDetailLayer = detailLayer;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nuniform highp sampler2DArray detailMap;\nuniform float detailStrength;\nvarying vec2 vDetailUv;\nflat varying float vDetailLayer;")
      .replace("#include <color_fragment>", "#include <color_fragment>\n{ float d = texture(detailMap, vec3(vDetailUv, vDetailLayer)).r;\n  diffuseColor.rgb *= 1.0 + (d - 0.5) * 2.0 * detailStrength; }");
  };
  material.customProgramCacheKey = () => "niddy-detail";
}
