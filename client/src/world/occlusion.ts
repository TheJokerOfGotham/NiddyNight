import { eulerToQuat, prismPoints, type MapShape } from "@niddynight/shared";

/** Probe distances (m) from the surface and how much each may darken it: contact, corner, room, overhang. */
const P0 = 0.05, P1 = 0.2, P2 = 0.55, P3 = 1.2;
const W0 = 0.12, W1 = 0.18, W2 = 0.2, W3 = 0.13;
/** A solid can only matter this close to the point. */
const R = 2 * P3;
/** Every solid within this distance of a cell is in the cell's list. */
const REACH = 1.3; // less than R: what is left of the longest probe out there is too faint to miss
const CELL = 1.5;
/** The lowest layer of cells: under the cellar floor. */
const J0 = -3;

interface Solid {
  index: number;
  /** Drawn as a model, which seldom fills its collision shape: it darkens what is near, but hides nothing. */
  open: boolean;
  kind: 0 | 1 | 2;
  x: number; y: number; z: number;
  /** Rotation (rows of the world-to-local matrix); null when axis-aligned. */
  r: number[] | null;
  /** Box: half extents. Cylinder: bottom radius, half height, top radius. */
  a: number; b: number; c: number;
  /** Prism: planes (nx, ny, nz, offset), world space. */
  planes: number[] | null;
  /** Bounds. */
  x0: number; y0: number; z0: number; x1: number; y1: number; z1: number;
}

/**
 * The map's solid shapes as signed distances in a spatial grid, for baking contact shading into the
 * vertex colours at start-up. No rays: the space in front of a surface point is probed at four
 * distances, and whatever is nearer than the surface itself darkens it. Smooth, noise-free, and the
 * same on every client.
 */
export class Occluders {
  /** Lists of solids per cell of a plain 3D grid over the map. */
  private readonly cells: Array<Solid[] | undefined>;
  private readonly solids: Solid[] = [];
  /** Last answer of facing() per cell. */
  private readonly asked: Array<{ own: number; nx: number; ny: number; nz: number; plane: number; list: Solid[] } | undefined>;
  private readonly i0: number; private readonly k0: number;
  private readonly ni: number; private readonly nj: number; private readonly nk: number;

  constructor(shapes: readonly MapShape[], modelled: (s: MapShape) => boolean = () => false) {
    shapes.forEach((s, i) => {
      if (s.visible === false || s.emissive || s.kind === "ramp" || s.kind === "hip") return;
      const solid = solidOf(s, i);
      solid.open = modelled(s);
      this.solids.push(solid);
    });
    const cell = (v: number) => Math.floor(v / CELL);
    let x0 = 0, x1 = 0, y1 = 0, z0 = 0, z1 = 0;
    for (const s of this.solids) { x0 = Math.min(x0, s.x0); x1 = Math.max(x1, s.x1); y1 = Math.max(y1, s.y1); z0 = Math.min(z0, s.z0); z1 = Math.max(z1, s.z1); }
    this.i0 = cell(x0 - REACH); this.k0 = cell(z0 - REACH);
    this.ni = cell(x1 + REACH) - this.i0 + 1; this.nj = cell(y1 + REACH) - J0 + 1; this.nk = cell(z1 + REACH) - this.k0 + 1;
    this.cells = new Array<Solid[] | undefined>(this.ni * this.nj * this.nk).fill(undefined);
    this.asked = new Array(this.cells.length).fill(undefined);
    for (const s of this.solids) {
      const i1 = cell(s.x1 + REACH) - this.i0, j1 = cell(s.y1 + REACH) - J0, k1 = cell(s.z1 + REACH) - this.k0;
      for (let i = cell(s.x0 - REACH) - this.i0; i <= i1; i++) for (let k = cell(s.z0 - REACH) - this.k0; k <= k1; k++) for (let j = Math.max(0, cell(s.y0 - REACH) - J0); j <= j1; j++) {
        const at = (i * this.nk + k) * this.nj + j, list = this.cells[at];
        if (list) list.push(s);
        else this.cells[at] = [s];
      }
    }
  }

  private at(x: number, y: number, z: number): Solid[] {
    const i = Math.floor(x / CELL) - this.i0, j = Math.floor(y / CELL) - J0, k = Math.floor(z / CELL) - this.k0;
    if (i < 0 || j < 0 || k < 0 || i >= this.ni || j >= this.nj || k >= this.nk) return NONE;
    return this.cells[(i * this.nk + k) * this.nj + j] ?? NONE;
  }

  /** The solids of a cell that stand out of the plane through the point: the only ones that can shade it. Points of one face ask in a row, so the last answer of every cell is kept. */
  private facing(x: number, y: number, z: number, nx: number, ny: number, nz: number, own: number): readonly Solid[] {
    const i = Math.floor(x / CELL) - this.i0, j = Math.floor(y / CELL) - J0, k = Math.floor(z / CELL) - this.k0;
    if (i < 0 || j < 0 || k < 0 || i >= this.ni || j >= this.nj || k >= this.nk) return NONE;
    const at = (i * this.nk + k) * this.nj + j, all = this.cells[at], plane = x * nx + y * ny + z * nz + 0.004;
    if (!all) return NONE;
    let m = this.asked[at];
    if (m && m.own === own && m.nx === nx && m.ny === ny && m.nz === nz && Math.abs(m.plane - plane) < 1e-6) return m.list;
    if (!m) this.asked[at] = m = { own, nx, ny, nz, plane, list: [] };
    m.own = own; m.nx = nx; m.ny = ny; m.nz = nz; m.plane = plane;
    const list = m.list;
    list.length = 0;
    for (let n = 0; n < all.length; n++) {
      const s = all[n]!;
      if (s.index !== own && (nx > 0 ? s.x1 : s.x0) * nx + (ny > 0 ? s.y1 : s.y0) * ny + (nz > 0 ? s.z1 : s.z0) * nz >= plane) list.push(s);
    }
    return list;
  }

  /** Light reaching a surface point with normal n: 1 = open, about 0.4 in a tight corner. `own` is the point's shape. */
  light(x: number, y: number, z: number, nx: number, ny: number, nz: number, own: number): number {
    const list = this.facing(x, y, z, nx, ny, nz, own);
    let d0 = P0, d1 = P1, d2 = P2, d3 = P3;
    for (let i = 0; i < list.length; i++) {
      const s = list[i]!;
      // Too far?
      if (s.x1 < x - R || s.x0 > x + R || s.y1 < y - R || s.y0 > y + R || s.z1 < z - R || s.z0 > z + R) continue;
      if (s.planes) {
        d3 = Math.min(d3, distance(s, x + nx * P3, y + ny * P3, z + nz * P3)); d2 = Math.min(d2, distance(s, x + nx * P2, y + ny * P2, z + nz * P2));
        d1 = Math.min(d1, distance(s, x + nx * P1, y + ny * P1, z + nz * P1)); d0 = Math.min(d0, distance(s, x + nx * P0, y + ny * P0, z + nz * P0));
        continue;
      }
      // Into the solid's own space once, then walk along the normal there.
      let px = x - s.x, py = y - s.y, pz = z - s.z, mx = nx, my = ny, mz = nz;
      const r = s.r;
      if (r) {
        const ax = px, ay = py, az = pz;
        px = r[0]! * ax + r[1]! * ay + r[2]! * az; py = r[3]! * ax + r[4]! * ay + r[5]! * az; pz = r[6]! * ax + r[7]! * ay + r[8]! * az;
        mx = r[0]! * nx + r[1]! * ny + r[2]! * nz; my = r[3]! * nx + r[4]! * ny + r[5]! * nz; mz = r[6]! * nx + r[7]! * ny + r[8]! * nz;
      }
      const near = local(s, px, py, pz);
      if (near >= 2 * P3) continue;
      let d = local(s, px + mx * P3, py + my * P3, pz + mz * P3);
      if (d < d3) d3 = d;
      if (near >= 2 * P2) continue;
      d = local(s, px + mx * P2, py + my * P2, pz + mz * P2);
      if (d < d2) d2 = d;
      if (near >= 2 * P1) continue;
      d = local(s, px + mx * P1, py + my * P1, pz + mz * P1);
      if (d < d1) d1 = d;
      if (near >= 2 * P0) continue;
      d = local(s, px + mx * P0, py + my * P0, pz + mz * P0);
      if (d < d0) d0 = d;
    }
    return 1 - W0 * (1 - (d0 > 0 ? d0 : 0) / P0) - W1 * (1 - (d1 > 0 ? d1 : 0) / P1) - W2 * (1 - (d2 > 0 ? d2 : 0) / P2) - W3 * (1 - (d3 > 0 ? d3 : 0) / P3);
  }

  /** Is something other than `own` standing out of the plane (point, normal) within `radius` of the point? */
  near(x: number, y: number, z: number, nx: number, ny: number, nz: number, own: number, radius: number): boolean {
    for (const s of this.facing(x, y, z, nx, ny, nz, own)) {
      const top = (nx > 0 ? s.x1 : s.x0) * nx + (ny > 0 ? s.y1 : s.y0) * ny + (nz > 0 ? s.z1 : s.z0) * nz;
      if (top - (x * nx + y * ny + z * nz) > 0.02 && distance(s, x, y, z) < radius && distance(s, x + nx * 0.01, y + ny * 0.01, z + nz * 0.01) > 0) return true;
    }
    return false;
  }

  /** Is the point inside a solid (deeper than `depth`), ignoring one shape? */
  inside(x: number, y: number, z: number, own = -1, depth = 0.001): boolean {
    for (const s of this.at(x, y, z)) if (s.index !== own && !s.open && x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1 && z >= s.z0 && z <= s.z1 && distance(s, x, y, z) < -depth) return true;
    return false;
  }

  /** Does ONE other solid contain every point (x, y, z triples)? Solids are convex, so the hull is buried. */
  buried(points: readonly number[], own: number): boolean {
    next: for (const s of this.at(points[0]!, points[1]!, points[2]!)) {
      if (s.index === own || s.open || points[0]! < s.x0 || points[0]! > s.x1 || points[1]! < s.y0 || points[1]! > s.y1 || points[2]! < s.z0 || points[2]! > s.z1) continue;
      for (let i = 0; i < points.length; i += 3) if (distance(s, points[i]!, points[i + 1]!, points[i + 2]!) > -0.0005) continue next;
      return true;
    }
    return false;
  }
}

const NONE: Solid[] = [];

function distance(s: Solid, px: number, py: number, pz: number): number {
  if (s.planes) {
    let d = -Infinity;
    const p = s.planes;
    for (let i = 0; i < p.length; i += 4) d = Math.max(d, p[i]! * px + p[i + 1]! * py + p[i + 2]! * pz - p[i + 3]!);
    return d;
  }
  let x = px - s.x, y = py - s.y, z = pz - s.z;
  const r = s.r;
  if (r) {
    const lx = r[0]! * x + r[1]! * y + r[2]! * z, ly = r[3]! * x + r[4]! * y + r[5]! * z;
    z = r[6]! * x + r[7]! * y + r[8]! * z;
    x = lx; y = ly;
  }
  return local(s, x, y, z);
}

/** Distance to a box or cylinder from a point in its own space. */
function local(s: Solid, x: number, y: number, z: number): number {
  if (s.kind === 0) {
    x = Math.abs(x) - s.a; y = Math.abs(y) - s.b; z = Math.abs(z) - s.c;
    if (x <= 0 && y <= 0 && z <= 0) return Math.max(x, y, z);
    if (x < 0) x = 0;
    if (y < 0) y = 0;
    if (z < 0) z = 0;
    return Math.sqrt(x * x + y * y + z * z);
  }
  const t = Math.min(1, Math.max(0, y / (2 * s.b) + 0.5));
  const q = Math.sqrt(x * x + z * z) - (s.a + (s.c - s.a) * t), h = Math.abs(y) - s.b;
  if (q <= 0 || h <= 0) return Math.max(q, h);
  return Math.sqrt(q * q + h * h);
}

function solidOf(s: MapShape, index: number): Solid {
  const [x, y, z] = s.pos;
  const q = eulerToQuat(s.rot);
  const m = [
    1 - 2 * (q.y * q.y + q.z * q.z), 2 * (q.x * q.y - q.z * q.w), 2 * (q.x * q.z + q.y * q.w),
    2 * (q.x * q.y + q.z * q.w), 1 - 2 * (q.x * q.x + q.z * q.z), 2 * (q.y * q.z - q.x * q.w),
    2 * (q.x * q.z - q.y * q.w), 2 * (q.y * q.z + q.x * q.w), 1 - 2 * (q.x * q.x + q.y * q.y),
  ];
  const turned = !!s.rot && s.rot.some((v) => v !== 0);
  const inv = turned ? [m[0]!, m[3]!, m[6]!, m[1]!, m[4]!, m[7]!, m[2]!, m[5]!, m[8]!] : null;
  const out: Solid = { index, open: false, kind: 0, x, y, z, r: inv, a: 0, b: 0, c: 0, planes: null, x0: 0, y0: 0, z0: 0, x1: 0, y1: 0, z1: 0 };
  const bounds = (lo: number[], hi: number[]) => { [out.x0, out.y0, out.z0] = lo as [number, number, number]; [out.x1, out.y1, out.z1] = hi as [number, number, number]; };
  let ext: [number, number, number] = [0, 0, 0];
  if (s.kind === "box") {
    ext = [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2];
    [out.a, out.b, out.c] = ext;
  } else if (s.kind === "cylinder") {
    // The drawn polygon lies between its inner and outer circle: use the middle.
    const k = (1 + Math.cos(Math.PI / s.segments)) / 2;
    out.kind = 1;
    out.a = s.radius * k; out.b = s.height / 2; out.c = (s.radiusTop ?? s.radius) * k;
    const r = Math.max(s.radius, s.radiusTop ?? s.radius);
    ext = [r, s.height / 2, r];
  } else {
    const p = prismPoints(s as Extract<MapShape, { kind: "prism" }>);
    const world: number[][] = [];
    for (let i = 0; i < 6; i++) {
      const [a, b, c] = [p[i * 3]!, p[i * 3 + 1]!, p[i * 3 + 2]!];
      world.push([x + m[0]! * a + m[1]! * b + m[2]! * c, y + m[3]! * a + m[4]! * b + m[5]! * c, z + m[6]! * a + m[7]! * b + m[8]! * c]);
    }
    const mid = [0, 1, 2].map((k) => world.reduce((t, w) => t + w[k]!, 0) / 6);
    out.kind = 2;
    out.planes = [];
    for (const [i, j, k] of [[0, 1, 2], [3, 4, 5], [0, 1, 4], [1, 2, 5], [2, 0, 3]] as const) {
      const a = world[i]!, u = world[j]!.map((v, n) => v - a[n]!), w = world[k]!.map((v, n) => v - a[n]!);
      let n = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
      const l = Math.hypot(...n) || 1;
      n = n.map((v) => v / l);
      let d = n[0]! * a[0]! + n[1]! * a[1]! + n[2]! * a[2]!;
      if (n[0]! * mid[0]! + n[1]! * mid[1]! + n[2]! * mid[2]! > d) { n = n.map((v) => -v); d = -d; }
      out.planes.push(n[0]!, n[1]!, n[2]!, d);
    }
    bounds([0, 1, 2].map((k) => Math.min(...world.map((w) => w[k]!))), [0, 1, 2].map((k) => Math.max(...world.map((w) => w[k]!))));
    return out;
  }
  const e = turned
    ? [0, 1, 2].map((k) => Math.abs(m[k * 3]!) * ext[0] + Math.abs(m[k * 3 + 1]!) * ext[1] + Math.abs(m[k * 3 + 2]!) * ext[2])
    : ext;
  bounds([x - e[0]!, y - e[1]!, z - e[2]!], [x + e[0]!, y + e[1]!, z + e[2]!]);
  return out;
}
