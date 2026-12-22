/**
 * Finds z-fighting: faces that lie in one plane, face the same way, overlap and look different. The GPU picks
 * one of them per pixel, and picks again whenever the camera moves, so they flicker.
 */
import * as THREE from "three";

/** A cell as one number. Two cells may share it: that costs a few comparisons, never a wrong result. */
const cellOf = (...v: number[]): number => { let h = 17; for (const x of v) h = Math.imul(h ^ (x + 0x9e37), 0x2c1b3c6d) ^ (h >>> 13); return h; };

export interface Clash { at: [number, number, number]; normal: [number, number, number]; area: number; gap: number; a: number; b: number; diff: number }

/** What the detector compares, as plain numbers per triangle: 3 corners, 3 linear colours, 3 detail UVs, one detail layer. */
export class Faces {
  readonly tris: number[][] = [];
  readonly normals: number[][] = [];
  readonly owner: number[] = [];

  add(g: THREE.BufferGeometry, owner = 0): this {
    const p = g.attributes.position!, c = g.attributes.color!, u = g.attributes.detailUv, l = g.attributes.detailLayer, idx = g.index;
    const n = idx ? idx.count : p.count;
    for (let i = 0; i < n; i += 3) {
      const t: number[] = [], k = [0, 1, 2].map((j) => (idx ? idx.getX(i + j) : i + j));
      for (const v of k) t.push(p.getX(v), p.getY(v), p.getZ(v));
      for (const v of k) t.push(c.getX(v), c.getY(v), c.getZ(v));
      for (const v of k) t.push(u ? u.getX(v) : 0, u ? u.getY(v) : 0);
      t.push(l ? Math.floor(l.getX(k[0]!) + 1e-4) : -1);
      const ax = t[3]! - t[0]!, ay = t[4]! - t[1]!, az = t[5]! - t[2]!, bx = t[6]! - t[0]!, by = t[7]! - t[1]!, bz = t[8]! - t[2]!;
      const nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx, len = Math.hypot(nx, ny, nz);
      if (len < 2e-6) continue; // under 1 mm²
      this.tris.push(t);
      this.normals.push([nx / len, ny / len, nz / len]);
      this.owner.push(owner);
    }
    return this;
  }

  /** Pairs closer than `gap` (m) that overlap by more than `minArea` (m²) and differ by more than `minDiff` in colour or have another pattern. */
  clashes(gap = 0.0004, minArea = 0.0004, minDiff = 0.06): Clash[] {
    const cells = new Map<number, number[]>(), N = 0.05, D = 0.02, S = 1.5, out: Clash[] = [];
    const span = (v: number, tol: number, size: number) => { const a = Math.floor((v - tol) / size), b = Math.floor((v + tol) / size); return a === b ? [a] : [a, b]; };
    const { tris, normals } = this;
    tris.forEach((t, i) => {
      const [nx, ny, nz] = normals[i] as [number, number, number], d = nx * t[0]! + ny * t[1]! + nz * t[2]!;
      const axis = Math.abs(nx) > 0.6 ? 0 : Math.abs(ny) > 0.6 ? 1 : 2, u = axis === 0 ? 1 : 0, v = axis === 2 ? 1 : 2;
      const lo = (k: number) => Math.floor(Math.min(t[k]!, t[k + 3]!, t[k + 6]!) / S), hi = (k: number) => Math.floor(Math.max(t[k]!, t[k + 3]!, t[k + 6]!) / S);
      for (const a of span(nx, 0.002, N)) for (const b of span(ny, 0.002, N)) for (const c of span(nz, 0.002, N)) for (const e of span(d, gap + 0.002, D)) {
        for (let p = lo(u); p <= hi(u); p++) for (let q = lo(v); q <= hi(v); q++) {
          const key = cellOf(a, b, c, e, p, q), list = cells.get(key);
          if (list) list.push(i); else cells.set(key, [i]);
        }
      }
    });
    const seen = new Set<number>();
    for (const list of cells.values()) for (let x = 0; x < list.length; x++) for (let y = x + 1; y < list.length; y++) {
      const i = list[x]!, j = list[y]!, n = normals[i]!, m = normals[j]!;
      if (n[0]! * m[0]! + n[1]! * m[1]! + n[2]! * m[2]! < 0.99999 || i === j) continue;
      const s = tris[i]!, t = tris[j]!, id = i * tris.length + j;
      if (seen.has(id)) continue;
      seen.add(id);
      const poly = overlap(s, t, n);
      if (!poly || poly.area < minArea) continue;
      const [cx, cy, cz] = poly.mid, off = Math.abs((cx - t[0]!) * m[0]! + (cy - t[1]!) * m[1]! + (cz - t[2]!) * m[2]!);
      if (off > gap) continue;
      const A = sample(s, n, poly.mid), B = sample(t, n, poly.mid);
      const diff = Math.max(...[0, 1, 2].map((k) => Math.abs(A[k]! - B[k]!) / Math.max(0.02, (A[k]! + B[k]!) / 2)));
      const far = (p: number, q: number) => { const f = Math.abs(p - q) % 1; return Math.min(f, 1 - f) > 0.02; };
      const pattern = s[24] !== t[24] || (s[24]! > 0 && (far(A[3]!, B[3]!) || far(A[4]!, B[4]!)));
      if (diff > minDiff || pattern) out.push({ at: poly.mid, normal: n as [number, number, number], area: poly.area, gap: off, a: i, b: j, diff });
    }
    return out;
  }
}

/**
 * Leaves out clashes inside something solid: there, whatever most rays from the surface meet first shows its back.
 * `faces` is everything that is drawn.
 */
export function visible(clashes: Clash[], faces: Faces): Clash[] {
  const S = 1, R = 2, cells = new Map<number, number[]>();
  const wanted = new Set<number>();
  const key = cellOf;
  for (const c of clashes) for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) wanted.add(key(Math.floor(c.at[0] / S) + i, Math.floor(c.at[1] / S) + j, Math.floor(c.at[2] / S) + k));
  faces.tris.forEach((t, n) => {
    const lo = [0, 1, 2].map((k) => Math.floor(Math.min(t[k]!, t[k + 3]!, t[k + 6]!) / S)), hi = [0, 1, 2].map((k) => Math.floor(Math.max(t[k]!, t[k + 3]!, t[k + 6]!) / S));
    for (let i = lo[0]!; i <= hi[0]!; i++) for (let j = lo[1]!; j <= hi[1]!; j++) for (let k = lo[2]!; k <= hi[2]!; k++) {
      const id = key(i, j, k);
      if (!wanted.has(id)) continue;
      const list = cells.get(id);
      if (list) list.push(n); else cells.set(id, [n]);
    }
  });
  return clashes.filter((c) => {
    const near = new Set<number>(), [nx, ny, nz] = c.normal;
    for (let i = -R; i <= R; i++) for (let j = -R; j <= R; j++) for (let k = -R; k <= R; k++) for (const n of cells.get(key(Math.floor(c.at[0] / S) + i, Math.floor(c.at[1] / S) + j, Math.floor(c.at[2] / S) + k)) ?? []) near.add(n);
    const o = [c.at[0] + nx * 0.001, c.at[1] + ny * 0.001, c.at[2] + nz * 0.001];
    let seen = 0;
    for (let r = 0; r < 24; r++) {
      const y = 1 - (2 * (r + 0.5)) / 24, a = r * 2.39996, q = Math.sqrt(1 - y * y);
      let d = [Math.cos(a) * q, y, Math.sin(a) * q];
      const w = d[0]! * nx + d[1]! * ny + d[2]! * nz;
      if (Math.abs(w) < 0.05) continue;
      if (w < 0) d = d.map((v) => -v);
      let first = Infinity, back = false;
      for (const n of near) {
        const t = faces.tris[n]!, m = faces.normals[n]!, dn = d[0]! * m[0]! + d[1]! * m[1]! + d[2]! * m[2]!;
        if (Math.abs(dn) < 1e-6) continue;
        const l = ((t[0]! - o[0]!) * m[0]! + (t[1]! - o[1]!) * m[1]! + (t[2]! - o[2]!) * m[2]!) / dn;
        if (l < 1e-4 || l >= first) continue;
        const p = [o[0]! + d[0]! * l, o[1]! + d[1]! * l, o[2]! + d[2]! * l];
        let inside = true;
        for (let e = 0; e < 3 && inside; e++) {
          const s = e * 3, f = ((e + 1) % 3) * 3, ex = t[f]! - t[s]!, ey = t[f + 1]! - t[s + 1]!, ez = t[f + 2]! - t[s + 2]!, px = p[0]! - t[s]!, py = p[1]! - t[s + 1]!, pz = p[2]! - t[s + 2]!;
          inside = (ey * pz - ez * py) * m[0]! + (ez * px - ex * pz) * m[1]! + (ex * py - ey * px) * m[2]! >= -1e-9;
        }
        if (inside) { first = l; back = dn > 0; }
      }
      if (!back) seen++;
    }
    return seen > 5;
  });
}

/** Overlap of two triangles of one plane: its area and centre, or null. */
function overlap(s: number[], t: number[], n: number[]): { area: number; mid: [number, number, number] } | null {
  // Drop the axis the plane faces most.
  const k = [0, 1, 2].sort((a, b) => Math.abs(n[b]!) - Math.abs(n[a]!))[0]!, u = (k + 1) % 3, v = (k + 2) % 3, flip = n[k]! < 0 ? -1 : 1;
  let poly = [0, 3, 6].map((o) => [s[o + u]!, s[o + v]!]);
  for (let e = 0; e < 3; e++) {
    const a = e * 3, b = ((e + 1) % 3) * 3, ax = t[a + u]!, ay = t[a + v]!, dx = t[b + u]! - ax, dy = t[b + v]! - ay;
    const side = (p: number[]) => (dx * (p[1]! - ay) - dy * (p[0]! - ax)) * flip;
    const next: number[][] = [];
    poly.forEach((p, i) => {
      const q = poly[(i + 1) % poly.length]!, dp = side(p), dq = side(q);
      if (dp >= 0) next.push(p);
      if (dp * dq < 0) next.push([p[0]! + ((q[0]! - p[0]!) * dp) / (dp - dq), p[1]! + ((q[1]! - p[1]!) * dp) / (dp - dq)]);
    });
    if (next.length < 3) return null;
    poly = next;
  }
  let area = 0, x = 0, y = 0;
  for (let i = 0; i < poly.length; i++) {
    const p = poly[i]!, q = poly[(i + 1) % poly.length]!, c = p[0]! * q[1]! - q[0]! * p[1]!;
    area += c; x += p[0]!; y += p[1]!;
  }
  x /= poly.length; y /= poly.length;
  const mid: [number, number, number] = [0, 0, 0], d = n[0]! * s[0]! + n[1]! * s[1]! + n[2]! * s[2]!;
  mid[u] = x; mid[v] = y; mid[k] = (d - n[u]! * x - n[v]! * y) / n[k]!;
  return { area: Math.abs(area) / 2 / Math.abs(n[k]!), mid };
}

/** Colour and pattern UV of a triangle at a point in its plane. */
function sample(t: number[], n: number[], p: readonly number[]): number[] {
  const w = [0, 1, 2].map((i) => {
    const a = ((i + 1) % 3) * 3, b = ((i + 2) % 3) * 3;
    const ux = t[b]! - t[a]!, uy = t[b + 1]! - t[a + 1]!, uz = t[b + 2]! - t[a + 2]!, vx = p[0]! - t[a]!, vy = p[1]! - t[a + 1]!, vz = p[2]! - t[a + 2]!;
    return (uy * vz - uz * vy) * n[0]! + (uz * vx - ux * vz) * n[1]! + (ux * vy - uy * vx) * n[2]!;
  });
  const sum = w[0]! + w[1]! + w[2]! || 1, out: number[] = [];
  for (let k = 0; k < 3; k++) out.push((t[9 + k]! * w[0]! + t[12 + k]! * w[1]! + t[15 + k]! * w[2]!) / sum);
  for (let k = 0; k < 2; k++) out.push((t[18 + k]! * w[0]! + t[20 + k]! * w[1]! + t[22 + k]! * w[2]!) / sum);
  return out;
}
