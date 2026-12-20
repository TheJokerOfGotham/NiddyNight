import * as THREE from "three";
import {
  cylinderPoints, hipPoints,
  eulerToQuat,
  prismPoints,
  rampPoints,
  type BoxShape,
  type DecorDefinition,
  type MapDefinition,
  type MapShape,
} from "@niddynight/shared";
import { SURFACE_TILE, surfaceIndex, type Surface } from "../render/detailTextures.js";
import { surfaceOf } from "../render/surfaces.js";

/**
 * Turns the shared map's shapes into merged, flat-shaded, vertex-coloured
 * geometry: one buffer for lit surfaces and one for emissive ones. Every
 * static object in the map ends up in ~2 draw calls.
 *
 * Pure Three.js (no DOM, no renderer), so tests can build the exact same
 * geometry in Node and compare it with the physics colliders.
 */
export interface StaticGeometry {
  opaque: THREE.BufferGeometry;
  emissive: THREE.BufferGeometry;
  /** Emissive shapes of switchable light groups, one geometry per group. */
  groups: Map<string, THREE.BufferGeometry>;
}

/** Max ground cell size; ground tops are subdivided for colour variation and dirt paths. */
const GROUND_CELL = 2;
const DIRT = new THREE.Color(0x5a4630);

class Builder {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  /** Surface detail (Milestone 7): planar UVs in pattern repeats and the detail layer, per vertex. */
  readonly uv: number[] = [];
  readonly layer: number[] = [];
  /** Surface of the shape being added (set by addShape). */
  surface: Surface = "flat";

  /**
   * Adds a triangle with a flat normal, wound to face away from `center` (all
   * shapes are convex). Detail UVs are planar from the face normal: horizontal
   * faces map x/z, others map along the face (horizontal tangent) and up the
   * face, so patterns run along walls and down roof slopes, and continue
   * across neighbouring pieces of the same wall.
   */
  tri(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color, center: THREE.Vector3, surface: Surface = this.surface): void {
    const n = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(c, a));
    if (n.lengthSq() < 1e-14) return;
    n.normalize();
    const mid = new THREE.Vector3().add(a).add(b).add(c).multiplyScalar(1 / 3);
    if (n.dot(mid.sub(center)) < 0) {
      [b, c] = [c, b];
      n.negate();
    }
    const tile = SURFACE_TILE[surface];
    const layer = surfaceIndex(surface);
    let ux = 1, uy = 0, uz = 0, vx = 0, vy = 0, vz = 1;
    if (Math.abs(n.y) < 0.7) {
      const l = Math.hypot(n.z, n.x) || 1;
      ux = n.z / l; uy = 0; uz = -n.x / l;
      // v = n × u (up the face for walls, along the slope for roofs)
      vx = n.y * uz - n.z * uy; vy = n.z * ux - n.x * uz; vz = n.x * uy - n.y * ux;
    }
    for (const v of [a, b, c]) {
      this.pos.push(v.x, v.y, v.z);
      this.nrm.push(n.x, n.y, n.z);
      this.col.push(color.r, color.g, color.b);
      this.uv.push((v.x * ux + v.y * uy + v.z * uz) / tile, (v.x * vx + v.y * vy + v.z * vz) / tile);
      this.layer.push(layer);
    }
  }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setAttribute("detailUv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute("detailLayer", new THREE.Float32BufferAttribute(this.layer, 1));
    g.computeBoundingSphere();
    g.computeBoundingBox();
    return g;
  }
}

/** Deterministic hash -> [0, 1). Same on every client, so the map looks identical everywhere. */
function hash(...n: number[]): number {
  let h = 2166136261;
  for (const v of n) {
    h ^= Math.round(v * 1000);
    h = Math.imul(h, 16777619);
  }
  return ((h >>> 0) % 100000) / 100000;
}

function shade(base: THREE.Color, seed: number, amount = 0.07): THREE.Color {
  return base.clone().multiplyScalar(1 + (seed - 0.5) * 2 * amount);
}

export function buildStaticGeometry(
  map: MapDefinition,
  include: (s: MapShape) => boolean = (s) => s.visible !== false,
): StaticGeometry {
  const opaque = new Builder();
  const emissive = new Builder();
  const groups = new Map<string, Builder>();
  map.shapes.forEach((shape, index) => {
    if (!include(shape)) return;
    let target = shape.emissive ? emissive : opaque;
    // Lamps and lit windows of a switchable light group get their own mesh (it dims with the group).
    if (shape.emissive && shape.lightGroup) {
      let g = groups.get(shape.lightGroup);
      if (!g) groups.set(shape.lightGroup, (g = new Builder()));
      target = g;
    }
    addShape(target, shape, index, map.decor);
  });
  return { opaque: opaque.toGeometry(), emissive: emissive.toGeometry(), groups: new Map([...groups].map(([k, b]) => [k, b.toGeometry()])) };
}

const NO_DECOR: DecorDefinition = {
  corn: [], cornHeight: 0, grassAreas: [], grassCount: 0,
  treeRing: { outer: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }, inner: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }, count: 0 },
  dirtPaths: [], groundPatches: [], grassExclusions: [],
};

/**
 * One object's shapes (e.g. a prop type, in its local space) as a single
 * geometry, built exactly like the static map: same triangulation, flat
 * normals and vertex-colour shading. A chair prop and a chair built into the
 * map are therefore pixel-identical.
 */
export function buildShapesGeometry(shapes: readonly MapShape[]): THREE.BufferGeometry {
  const b = new Builder();
  shapes.forEach((shape, index) => addShape(b, shape, index, NO_DECOR));
  return b.toGeometry();
}

function transformFor(shape: MapShape): THREE.Matrix4 {
  const q = eulerToQuat(shape.rot);
  return new THREE.Matrix4().compose(
    new THREE.Vector3(...shape.pos),
    new THREE.Quaternion(q.x, q.y, q.z, q.w),
    new THREE.Vector3(1, 1, 1),
  );
}

function addShape(b: Builder, shape: MapShape, index: number, decor: DecorDefinition): void {
  b.surface = surfaceOf(shape);
  const m = transformFor(shape);
  const center = new THREE.Vector3(...shape.pos);
  const base = new THREE.Color(shape.color);
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);

  if (shape.kind === "box") {
    addBox(b, shape, index, m, center, base, decor);
    return;
  }

  const pts = shape.kind === "cylinder" ? cylinderPoints(shape) : shape.kind === "ramp" ? rampPoints(shape) : shape.kind === "hip" ? hipPoints(shape) : prismPoints(shape);
  const v = (i: number) => P(pts[i * 3]!, pts[i * 3 + 1]!, pts[i * 3 + 2]!);
  if (shape.kind === "ramp") {
    // Vertices 0..3 are the -Z side (base, base, top high, top low), 4..7 the +Z side.
    const mid = new THREE.Vector3();
    for (let i = 0; i < 8; i++) mid.add(v(i));
    mid.multiplyScalar(1 / 8);
    const quad = (a: number, bb: number, cc: number, d: number, s: number) => {
      const col = shade(base, hash(index, s));
      b.tri(v(a), v(bb), v(cc), col, mid);
      b.tri(v(a), v(cc), v(d), col, mid);
    };
    quad(0, 1, 5, 4, 1); // bottom
    quad(3, 2, 6, 7, 2); // top slope
    quad(0, 1, 2, 3, 3); // -Z side
    quad(4, 5, 6, 7, 4); // +Z side
    quad(1, 2, 6, 5, 5); // high end
    quad(0, 3, 7, 4, 6); // low end
    return;
  }
  if (shape.kind === "hip") {
    // Corners 0..3 at the base, 4..7 above them, then the ends of the ridge (towards -x/-z, +x/+z).
    const mid = new THREE.Vector3();
    for (let i = 0; i < 8; i++) mid.add(v(i));
    mid.multiplyScalar(1 / 8);
    const alongX = shape.length >= shape.width;
    const face = (s: number, ...c: number[]) => {
      const col = shade(base, hash(index, s));
      for (let i = 2; i < c.length; i++) b.tri(v(c[0]!), v(c[i - 1]!), v(c[i]!), col, mid);
    };
    face(1, 0, 1, 2, 3);
    for (let i = 0; i < 4; i++) face(2 + i, i, (i + 1) % 4, 4 + (i + 1) % 4, 4 + i);
    // The roof: -z, +x, +z, -x.
    face(6, 4, 5, ...(alongX ? [9, 8] : [8]));
    face(7, 5, 6, ...(alongX ? [9] : [9, 8]));
    face(8, 6, 7, ...(alongX ? [8, 9] : [9]));
    face(9, 7, 4, ...(alongX ? [8] : [8, 9]));
    return;
  }
  if (shape.kind === "prism") {
    // pos is on the base edge, so use the vertex centroid as the interior reference point.
    const mid = new THREE.Vector3();
    for (let i = 0; i < 6; i++) mid.add(v(i));
    mid.multiplyScalar(1 / 6);
    const c = shade(base, hash(index, 1));
    b.tri(v(0), v(1), v(2), c, mid);
    b.tri(v(3), v(4), v(5), c, mid);
    const quad = (a: number, bb: number, cc: number, d: number, s: number) => {
      const col = shade(base, hash(index, s));
      b.tri(v(a), v(bb), v(cc), col, mid);
      b.tri(v(a), v(cc), v(d), col, mid);
    };
    quad(0, 1, 4, 3, 2);
    quad(1, 2, 5, 4, 3);
    quad(2, 0, 3, 5, 4);
    return;
  }

  // Cylinder / cone: ring vertices interleaved [bottom_i, top_i] (or bottom_i + apex for cones).
  const n = shape.segments;
  const cone = (shape.radiusTop ?? shape.radius) <= 0;
  const bottom = (i: number) => v(cone ? i : i * 2);
  const top = (i: number) => v(i * 2 + 1);
  const apex = cone ? v(n) : null;
  const capBottom = P(0, -shape.height / 2, 0);
  const capTop = P(0, shape.height / 2, 0);
  const capCol = shade(base, hash(index, 99), 0.04);
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    const col = shade(base, hash(index, i), 0.05);
    if (apex) {
      b.tri(bottom(i), bottom(j), apex, col, center);
    } else {
      b.tri(bottom(i), bottom(j), top(j), col, center);
      b.tri(bottom(i), top(j), top(i), col, center);
      b.tri(capTop, top(i), top(j), capCol, center);
    }
    b.tri(capBottom, bottom(j), bottom(i), capCol, center);
  }
}

function addBox(
  b: Builder, shape: BoxShape, index: number, m: THREE.Matrix4, center: THREE.Vector3, base: THREE.Color,
  decor: DecorDefinition,
): void {
  const [sx, sy, sz] = shape.size.map((s) => s / 2) as [number, number, number];
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);
  const top = new THREE.Color(shape.topColor ?? shape.color);

  // Faces as [corner list in local space, colour seed]. Top is handled separately for ground.
  const faces: Array<[number[][], number]> = [
    [[[-sx, -sy, -sz], [sx, -sy, -sz], [sx, -sy, sz], [-sx, -sy, sz]], 1], // bottom
    [[[-sx, -sy, sz], [sx, -sy, sz], [sx, sy, sz], [-sx, sy, sz]], 2], // +z
    [[[-sx, -sy, -sz], [-sx, sy, -sz], [sx, sy, -sz], [sx, -sy, -sz]], 3], // -z
    [[[sx, -sy, -sz], [sx, sy, -sz], [sx, sy, sz], [sx, -sy, sz]], 4], // +x
    [[[-sx, -sy, -sz], [-sx, -sy, sz], [-sx, sy, sz], [-sx, sy, -sz]], 5], // -x
  ];
  for (const [corners, seed] of faces) {
    const [a, bb, c, d] = corners.map((p) => P(p[0]!, p[1]!, p[2]!)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const col = shade(base, hash(index, seed));
    b.tri(a, bb, c, col, center);
    b.tri(a, c, d, col, center);
  }

  if (shape.surface !== "ground") {
    const [a, bb, c, d] = [[-sx, sy, -sz], [sx, sy, -sz], [sx, sy, sz], [-sx, sy, sz]].map((p) => P(p[0]!, p[1]!, p[2]!)) as [THREE.Vector3, THREE.Vector3, THREE.Vector3, THREE.Vector3];
    const col = shade(top, hash(index, 6));
    b.tri(a, bb, c, col, center);
    b.tri(a, c, d, col, center);
    return;
  }

  // Ground top: subdivided into <= 2 m cells, each triangle coloured by position
  // (grass variation + dirt paths). Same vertices as the flat face, just more of them.
  const nx = Math.max(1, Math.ceil((sx * 2) / GROUND_CELL));
  const nz = Math.max(1, Math.ceil((sz * 2) / GROUND_CELL));
  for (let i = 0; i < nx; i++) {
    for (let j = 0; j < nz; j++) {
      const x0 = -sx + (2 * sx * i) / nx, x1 = -sx + (2 * sx * (i + 1)) / nx;
      const z0 = -sz + (2 * sz * j) / nz, z1 = -sz + (2 * sz * (j + 1)) / nz;
      const a = P(x0, sy, z0), bb = P(x1, sy, z0), c = P(x1, sy, z1), d = P(x0, sy, z1);
      const g1 = groundColor(top, (a.x + bb.x + c.x) / 3, (a.z + bb.z + c.z) / 3, decor);
      const g2 = groundColor(top, (a.x + c.x + d.x) / 3, (a.z + c.z + d.z) / 3, decor);
      b.tri(a, bb, c, g1, center, groundSurface(g1, top));
      b.tri(a, c, d, g2, center, groundSurface(g2, top));
    }
  }
}

function groundColor(grass: THREE.Color, x: number, z: number, decor: DecorDefinition): THREE.Color {
  const patch = decor.groundPatches.find((p) => x > p.rect.minX && x < p.rect.maxX && z > p.rect.minZ && z < p.rect.maxZ);
  if (patch) return shade(new THREE.Color(patch.color), hash(x, z), 0.08);
  const c = shade(grass, hash(x, z), 0.09);
  let dirt = 0;
  for (const path of decor.dirtPaths) {
    for (let i = 0; i < path.points.length - 1; i++) {
      const [ax, az] = path.points[i]!, [bx, bz] = path.points[i + 1]!;
      const d = distToSegment(x, z, ax, az, bx, bz);
      dirt = Math.max(dirt, 1 - THREE.MathUtils.smoothstep(d, path.halfWidth * 0.6, path.halfWidth * 1.4));
    }
  }
  return dirt > 0 ? c.lerp(shade(DIRT, hash(z, x), 0.1), dirt) : c;
}

function distToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / (dx * dx + dz * dz || 1)));
  return Math.hypot(px - (ax + t * dx), pz - (az + t * dz));
}

/** Grass texture where the ground is green, soil where paths and patches made it brown. */
function groundSurface(c: THREE.Color, grass: THREE.Color): Surface {
  return c.g > c.r * 1.05 && Math.abs(c.g - grass.g) < 0.12 ? "grass" : "soil";
}
