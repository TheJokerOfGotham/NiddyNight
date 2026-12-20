import type { CylinderShape, HipShape, PrismShape, RampShape, Rect, Vec3 } from "./types.js";

/**
 * Rounds to a fixed binary grid (2^-40 ≈ 1e-12). Math.sin/cos are not
 * bit-identical across JavaScript engines (Node's V8 and Chromium's V8 differ
 * in the last bit for some inputs), so every trig-derived number that feeds
 * collision is quantised: the server and every browser then build exactly the
 * same colliders. (Without this, a prop's derived collision radius could round
 * up to a different centimetre on client and server.)
 */
export function quantize(v: number): number {
  const q = Math.round(v * 1099511627776) / 1099511627776;
  return q === 0 ? 0 : q; // no -0
}

/** Euler (XYZ order) to quaternion, identical to THREE.Quaternion.setFromEuler (then quantised). */
export function eulerToQuat(rot: Vec3 | undefined): { x: number; y: number; z: number; w: number } {
  if (!rot) return { x: 0, y: 0, z: 0, w: 1 };
  const [x, y, z] = rot;
  const c1 = Math.cos(x / 2), c2 = Math.cos(y / 2), c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2), s2 = Math.sin(y / 2), s3 = Math.sin(z / 2);
  return {
    x: quantize(s1 * c2 * c3 + c1 * s2 * s3),
    y: quantize(c1 * s2 * c3 - s1 * c2 * s3),
    z: quantize(c1 * c2 * s3 + s1 * s2 * c3),
    w: quantize(c1 * c2 * c3 - s1 * s2 * s3),
  };
}

/** Rotation about +Y by `yaw` (what THREE's setFromAxisAngle(UP, yaw) gives), quantised like eulerToQuat. */
export function yawToQuat(yaw: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: quantize(Math.sin(yaw / 2)), z: 0, w: quantize(Math.cos(yaw / 2)) };
}

/**
 * Local-space vertices of a cylinder/cone, matching THREE.CylinderGeometry's
 * ring layout (x = r·sin θ, z = r·cos θ, θ = 2π·i/N), centred on the origin.
 * Used for both the collider hull and the render mesh.
 */
export function cylinderPoints(s: Pick<CylinderShape, "radius" | "radiusTop" | "height" | "segments">): number[] {
  const out: number[] = [];
  const rTop = s.radiusTop ?? s.radius;
  const h = s.height / 2;
  for (let i = 0; i < s.segments; i++) {
    const t = (i / s.segments) * Math.PI * 2;
    const sin = quantize(Math.sin(t)), cos = quantize(Math.cos(t));
    out.push(quantize(s.radius * sin), -h, quantize(s.radius * cos));
    if (rTop > 0) out.push(quantize(rTop * sin), h, quantize(rTop * cos));
  }
  if (rTop <= 0) out.push(0, h, 0);
  return out;
}

/** Local-space vertices of a triangular prism (see PrismShape). */
export function prismPoints(s: Pick<PrismShape, "width" | "height" | "depth">): number[] {
  const w = s.width / 2, d = s.depth / 2;
  return [-w, 0, -d, w, 0, -d, 0, s.height, -d, -w, 0, d, w, 0, d, 0, s.height, d];
}

/** Local-space vertices of a ramp (see RampShape): the -Z side first, then the +Z side. */
export function rampPoints(s: Pick<RampShape, "length" | "width" | "heightLow" | "heightHigh">): number[] {
  const l = s.length / 2, w = s.width / 2;
  return [
    -l, 0, -w, l, 0, -w, l, s.heightHigh, -w, -l, s.heightLow, -w,
    -l, 0, w, l, 0, w, l, s.heightHigh, w, -l, s.heightLow, w,
  ];
}

/** Local-space vertices of a hipped block (see HipShape): its eight corners, bottom then top, then the ends of its ridge. */
export function hipPoints(s: Pick<HipShape, "length" | "width" | "wall" | "slope">): number[] {
  const l = s.length / 2, w = s.width / 2, m = Math.min(l, w), rx = l - m, rz = w - m, top = s.wall + s.slope * m;
  return [
    -l, 0, -w, l, 0, -w, l, 0, w, -l, 0, w,
    -l, s.wall, -w, l, s.wall, -w, l, s.wall, w, -l, s.wall, w,
    -rx, top, -rz, rx, top, rz,
  ];
}

/** Height of an unrotated hipped block over a point (world x, z), or 0 beside it. */
export function hipHeight(s: HipShape, x: number, z: number): number {
  const inside = Math.min(s.length / 2 - Math.abs(x - s.pos[0]), s.width / 2 - Math.abs(z - s.pos[2]));
  return inside < 0 ? 0 : s.pos[1] + s.wall + s.slope * inside;
}

/**
 * Subtracts axis-aligned holes from a rectangle, returning a small set of
 * non-overlapping rectangles that exactly cover the remainder.
 * Used for terrain with cellar openings and floors with stair holes.
 */
export function subtractRects(outer: Rect, holes: Rect[]): Rect[] {
  const clip = holes
    .map((h) => ({
      minX: Math.max(h.minX, outer.minX),
      maxX: Math.min(h.maxX, outer.maxX),
      minZ: Math.max(h.minZ, outer.minZ),
      maxZ: Math.min(h.maxZ, outer.maxZ),
    }))
    .filter((h) => h.maxX > h.minX && h.maxZ > h.minZ);
  const xs = uniqueSorted([outer.minX, outer.maxX, ...clip.flatMap((h) => [h.minX, h.maxX])]);
  const zs = uniqueSorted([outer.minZ, outer.maxZ, ...clip.flatMap((h) => [h.minZ, h.maxZ])]);
  const filled = (i: number, j: number) => {
    const cx = (xs[i]! + xs[i + 1]!) / 2, cz = (zs[j]! + zs[j + 1]!) / 2;
    return !clip.some((h) => cx > h.minX && cx < h.maxX && cz > h.minZ && cz < h.maxZ);
  };

  // Row-wise runs, then merge runs with identical x-extent in consecutive rows.
  const out: Rect[] = [];
  let open: Rect[] = [];
  for (let j = 0; j < zs.length - 1; j++) {
    const runs: Rect[] = [];
    let i = 0;
    while (i < xs.length - 1) {
      if (!filled(i, j)) { i++; continue; }
      const start = i;
      while (i < xs.length - 1 && filled(i, j)) i++;
      runs.push({ minX: xs[start]!, maxX: xs[i]!, minZ: zs[j]!, maxZ: zs[j + 1]! });
    }
    const next: Rect[] = [];
    for (const r of runs) {
      const prev = open.find((o) => o.minX === r.minX && o.maxX === r.maxX && o.maxZ === r.minZ);
      if (prev) {
        prev.maxZ = r.maxZ;
        next.push(prev);
      } else {
        next.push(r);
      }
    }
    for (const o of open) if (!next.includes(o)) out.push(o);
    open = next;
  }
  out.push(...open);
  return out;
}

function uniqueSorted(v: number[]): number[] {
  return [...new Set(v)].sort((a, b) => a - b);
}

export function rect(minX: number, maxX: number, minZ: number, maxZ: number): Rect {
  return { minX, maxX, minZ, maxZ };
}

export function insideRect(r: Rect, x: number, z: number, margin = 0): boolean {
  return x > r.minX - margin && x < r.maxX + margin && z > r.minZ - margin && z < r.maxZ + margin;
}
