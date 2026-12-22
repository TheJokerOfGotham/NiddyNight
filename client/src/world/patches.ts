import * as THREE from "three";
import type { MapShape } from "@niddynight/shared";
import { SURFACE_TILE, surfaceIndex, type Surface } from "../render/detailTextures.js";
import type { Builder } from "./staticGeometry.js";
import { hash, shade } from "./shading.js";

const WATER = 0x232c35, HAY = 0xc9a245;
/** What a puddle shows of the night sky, towards its middle. */
const SHALLOW = new THREE.Color(0x3a454d), SKY = new THREE.Color(0x55677a);
const STRAW = [0xc9a245, 0xd9ba6a, 0xa8863a, 0xb8963f].map((c) => new THREE.Color(c));

/** Water and straw the map describes as thin plates on the floor: drawn with a ragged outline that runs out into the floor. */
export function patchKind(s: MapShape): "water" | "hay" | null {
  if (s.collide !== false || s.visible === false || s.emissive) return null;
  if (s.kind === "cylinder" && s.color === WATER && s.height < 0.02) return "water";
  if (s.kind === "box" && s.color === HAY && s.size[1] < 0.03) return "hay";
  return null;
}

type Point = readonly [number, number, number];

/** `floor`: colour of whatever the patch lies on. */
export function addPatch(b: Builder, s: MapShape, index: number, floor: THREE.Color): void {
  const yaw = s.rot?.[1] ?? 0, c = Math.cos(yaw), n = Math.sin(yaw), [px, py, pz] = s.pos;
  const at = (x: number, y: number, z: number): Point => [px + x * c + z * n, py + y, pz - x * n + z * c];
  if (s.kind === "cylinder") {
    // From the outside in: damp floor, wet rim, shallow water, open water. All in one plane, as thin as the shape.
    const N = 28, top = s.height / 2, wet = floor.clone().multiplyScalar(0.66), shallow = SHALLOW.clone().lerp(floor, 0.35);
    const rings: Array<[number, THREE.Color]> = [[1.06, floor.clone().multiplyScalar(0.94)], [0.97, wet], [0.88, shallow.clone().lerp(wet, 0.4)], [0.5, shallow.clone().lerp(SKY, 0.6)]];
    const waves = [hash(index, 1), hash(index, 2), hash(index, 3)].map((v) => v * 6.28);
    const edge = (a: number) => 0.85 + 0.085 * Math.sin(2 * a + waves[0]!) + 0.045 * Math.sin(3 * a + waves[1]!) + 0.02 * Math.sin(7 * a + waves[2]!);
    const ring = (k: number) => Array.from({ length: N }, (_, i): Point => {
      const a = (i / N) * Math.PI * 2, r = s.radius * edge(a) * rings[k]![0];
      return at(Math.cos(a) * r, top, Math.sin(a) * r);
    });
    let outer = ring(0);
    for (let k = 1; k < rings.length; k++) {
      const inner = ring(k), from = rings[k - 1]![1], to = rings[k]![1];
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        tri(b, "flat", [outer[i]!, outer[j]!, inner[j]!], [from, from, to]);
        tri(b, "flat", [outer[i]!, inner[j]!, inner[i]!], [from, to, to]);
      }
      outer = inner;
    }
    const middle = at(0, top, 0), water = rings[rings.length - 1]![1];
    for (let i = 0; i < N; i++) tri(b, "flat", [outer[i]!, outer[(i + 1) % N]!, middle], [water, water, SKY]);
    return;
  }
  if (s.kind !== "box") return;
  // A low, trampled heap with a frayed edge, and loose straws round it. On a trough it stays inside the box.
  const [hx, hy, hz] = [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2], loose = s.size[2] > 0.4, N = 30;
  const thin = STRAW[2]!.clone().lerp(floor, loose ? 0.6 : 0.2), deep = STRAW[0]!.clone().multiplyScalar(0.8);
  const ring = (k: number, y: number, rag: number) => Array.from({ length: N }, (_, i): Point => {
    const a = (i / N) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a), r = k * (1 - rag * hash(index, i, k));
    return at(Math.sign(ca) * Math.sqrt(Math.abs(ca)) * hx * r, y + (hash(index, i, k, 7) - 0.5) * 0.01 * (1 - k), Math.sign(sa) * Math.sqrt(Math.abs(sa)) * hz * r);
  });
  const rings = [ring(1, -hy + 0.008, loose ? 0.3 : 0.12), ring(0.68, hy, 0.16), ring(0.34, hy + 0.018, 0.2)];
  const tone = (k: number, i: number) => (k === 0 ? thin : shade(deep, hash(index, i, k), 0.16));
  for (let k = 1; k < rings.length; k++) for (let i = 0; i < N; i++) {
    const j = (i + 1) % N, o = rings[k - 1]!, q = rings[k]!;
    tri(b, "hay", [o[i]!, o[j]!, q[j]!], [tone(k - 1, i), tone(k - 1, j), tone(k, j)]);
    tri(b, "hay", [o[i]!, q[j]!, q[i]!], [tone(k - 1, i), tone(k, j), tone(k, i)]);
  }
  const middle = at(0, hy + 0.02, 0);
  for (let i = 0; i < N; i++) tri(b, "hay", [rings[2]![i]!, rings[2]![(i + 1) % N]!, middle], [tone(2, i), tone(2, (i + 1) % N), deep]);
  for (let i = 0; i < Math.round(loose ? 26 + 18 * hx * hz * 4 : 12); i++) {
    const h = (k: number) => hash(index, i, k + 20), a = h(1) * Math.PI * 2, out = loose ? 0.6 + 0.6 * h(2) : 0.75 * h(2), dir = h(3) * Math.PI, l = loose ? 0.06 + 0.07 * h(4) : 0.05, w = 0.007;
    const x = Math.cos(a) * hx * out, z = Math.sin(a) * hz * out, y = out > 0.85 ? -hy + 0.012 : hy + 0.022, dx = Math.cos(dir), dz = Math.sin(dir), color = shade(STRAW[i % 4]!, h(5), 0.15);
    const [p, q, r, t] = [at(x - dx * l - dz * w, y, z - dz * l + dx * w), at(x + dx * l - dz * w, y, z + dz * l + dx * w), at(x + dx * l + dz * w, y, z + dz * l - dx * w), at(x - dx * l + dz * w, y, z - dz * l - dx * w)];
    tri(b, "flat", [p, q, r], [color, color, color]);
    tri(b, "flat", [p, r, t], [color, color, color]);
  }
}

/** One triangle facing up, whatever its winding. */
function tri(b: Builder, surface: Surface, p: readonly [Point, Point, Point], colors: readonly [THREE.Color, THREE.Color, THREE.Color]): void {
  const [a, q, r] = p, ux = q[0] - a[0], uy = q[1] - a[1], uz = q[2] - a[2], vx = r[0] - a[0], vy = r[1] - a[1], vz = r[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) * (ny < 0 ? -1 : 1);
  if (Math.abs(len) < 1e-9) return;
  nx /= len; ny /= len; nz /= len;
  const tile = SURFACE_TILE[surface], layer = surfaceIndex(surface);
  for (const i of len < 0 ? [0, 2, 1] : [0, 1, 2]) {
    const v = p[i]!, c = colors[i]!;
    b.pos.push(v[0], v[1], v[2]);
    b.nrm.push(nx, ny, nz);
    b.col.push(c.r, c.g, c.b);
    b.uv.push(v[0] / tile, v[2] / tile);
    b.layer.push(layer);
  }
}
