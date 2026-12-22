import * as THREE from "three";
import {
  cylinderPoints, hipPoints,
  eulerToQuat, insideRect,
  prismPoints,
  rampPoints,
  type BoxShape,
  type DecorDefinition,
  type MapDefinition,
  type MapShape,
} from "@niddynight/shared";
import { SURFACE_TILE, SWAY_IN_LAYER, surfaceIndex, type Surface } from "../render/detailTextures.js";
import { surfaceOf } from "../render/surfaces.js";
import { addGroundTop } from "./ground.js";
import { hash, shade } from "./shading.js";
import { bakeChunks, type BakeRange, type MapDetail, type Placed } from "./bake.js";
import { Occluders } from "./occlusion.js";
import { architecture, isRoof, redrawn } from "./architecture.js";
import { chamferedBox } from "./chamfer.js";
import { addPatch, patchKind } from "./patches.js";
import { Cover, separate } from "./flush.js";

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

export class Builder {
  readonly pos: number[] = [];
  readonly nrm: number[] = [];
  readonly col: number[] = [];
  /** Surface detail (Milestone 7): planar UVs in pattern repeats and the detail layer, per vertex. */
  readonly uv: number[] = [];
  readonly layer: number[] = [];
  /** Surface of the shape being added (set by addShape). */
  surface: Surface = "flat";
  /** Turns the pattern by 90 degrees: the grain of an upright post runs up it (client map only). */
  turned = false;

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
      const s = (v.x * ux + v.y * uy + v.z * uz) / tile, t = (v.x * vx + v.y * vy + v.z * vz) / tile;
      if (this.turned) this.uv.push(t, s);
      else this.uv.push(s, t);
      this.layer.push(layer);
    }
  }

  /** Appends a loaded model (non-indexed, with the shared attributes) at a place in the map. */
  model(g: THREE.BufferGeometry, pos: readonly [number, number, number], yaw: number, scale: number, leafy = false): void {
    const m = new THREE.Matrix4().compose(new THREE.Vector3(...pos), new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw), new THREE.Vector3(scale, scale, scale));
    const turn = new THREE.Matrix3().setFromMatrix4(new THREE.Matrix4().makeRotationY(yaw));
    const { position, normal, color, detailUv, detailLayer } = g.attributes as Record<string, THREE.BufferAttribute>;
    const v = new THREE.Vector3();
    for (let i = 0; i < position!.count; i++) {
      v.fromBufferAttribute(position!, i).applyMatrix4(m);
      this.pos.push(v.x, v.y, v.z);
      v.fromBufferAttribute(normal!, i).applyMatrix3(turn);
      this.nrm.push(v.x, v.y, v.z);
      this.col.push(color!.getX(i), color!.getY(i), color!.getZ(i));
      this.uv.push(detailUv!.getX(i) * scale, detailUv!.getY(i) * scale);
      // A tree's crown moves in the wind, more towards its top (SWAY_IN_LAYER).
      const sway = leafy ? SWAY_IN_LAYER * Math.min(1, Math.max(0, (position!.getY(i) - 1.5) / 2.5)) : 0;
      this.layer.push(detailLayer!.getX(i) + sway);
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

export function buildStaticGeometry(
  map: MapDefinition,
  include: (s: MapShape) => boolean = (s) => s.visible !== false,
  /** Models that replace the shapes tagged with them (skinned()); null for any that isn't loaded: the shapes are drawn. */
  models: (name: string) => THREE.BufferGeometry | null = () => null,
): StaticGeometry {
  const opaque = new Builder();
  const emissive = new Builder();
  const groups = new Map<string, Builder>();
  const placed = new Set<string>();
  map.shapes.forEach((shape, index) => {
    if (!include(shape)) return;
    if (shape.skin) {
      const model = models(shape.skin.model);
      if (model) {
        const { pos, yaw, scale } = shape.skin;
        const key = `${shape.skin.model}@${pos.join()}@${yaw}`;
        if (!placed.has(key)) opaque.model(model, pos, yaw, scale, shape.skin.model.startsWith("apple_tree"));
        placed.add(key);
        return;
      }
    }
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

/**
 * The map as the client draws it: the same shapes, with everything that is only for the eye. Edges
 * that stand free are bevelled (cut into the shape by up to 2 cm), faces buried in another shape are
 * dropped, trim and roof timbers are added (architecture.ts), and contact shading, weathering and
 * culling chunks are baked in (bake.ts). Collision never sees any of it, and the parity test in
 * tests/map-validation.ts runs on buildStaticGeometry(), which stays plain.
 */
export function buildMapView(map: MapDefinition, models: (name: string) => THREE.BufferGeometry | null, detail: MapDetail): { chunks: THREE.BufferGeometry[]; emissive: THREE.BufferGeometry; groups: Map<string, THREE.BufferGeometry> } {
  const modelled = (s: MapShape) => !!s.skin && !!models(s.skin.model);
  // Puddles and straw have their own outline: they hide and shade nothing.
  const patches = new Map<number, MapShape>();
  const plain = redrawn(map.shapes).map((s, i) => (patchKind(s) ? (patches.set(i, s), { ...s, visible: false }) : s)), solids = new Occluders(plain, modelled);
  const extra = architecture(plain, solids);
  const drawn = [...plain, ...extra.trim], cover = new Cover(drawn.filter((s) => !modelled(s)));
  const separated = separate(drawn, cover), shapes = separated.slice(0, plain.length), trim = separated.slice(plain.length);
  const b = new Builder();
  const ranges: BakeRange[] = [];
  const placed = new Map<string, Placed>();
  const range = (own: number, mode: BakeRange["mode"], add: () => void) => {
    const start = b.layer.length;
    add();
    if (b.layer.length > start) ranges.push({ start, end: b.layer.length, own, mode });
  };
  const place = (name: string, pos: readonly [number, number, number], yaw: number, scale: number) => {
    const geometry = models(name);
    if (geometry) placed.set(`${name}@${pos.join()}@${yaw}`, { geometry, pos, yaw, scale, leafy: name.startsWith("apple_tree") });
  };
  shapes.forEach((shape, index) => {
    if (shape.visible === false || shape.emissive) return;
    if (modelled(shape)) {
      const { model, pos, yaw, scale } = shape.skin!;
      place(model, pos, yaw, scale);
      return;
    }
    range(index, isSlender(shape) ? "light" : "full", () => addShape(b, shape, index, map.decor, solids, cover.hidden(drawn[index]!), detail !== "coarse"));
  });
  trim.forEach((shape, i) => range(-1, isSlender(shape) ? "light" : "full", () => addShape(b, shape, 5000 + i, map.decor, solids, cover.hidden(drawn[plain.length + i]!))));
  for (const [i, s] of patches) range(i, "light", () => addPatch(b, s, i, floorColor(map, plain, s)));
  for (const m of extra.models) place(m.model, m.pos, m.yaw, m.scale);
  const glow = buildStaticGeometry({ ...map, shapes }, (s) => s.visible !== false && !!s.emissive);
  return { chunks: bakeChunks(b, ranges, [...placed.values()], solids, detail), emissive: glow.emissive, groups: glow.groups };
}

/** Colour of what lies under the middle of a thin shape on a floor. */
function floorColor(map: MapDefinition, shapes: readonly MapShape[], s: MapShape): THREE.Color {
  let best = -Infinity, color = map.decor.groundPatches.find((p) => insideRect(p.rect, s.pos[0], s.pos[2]))?.color ?? 0x352b20;
  for (const o of shapes) {
    if (o.kind !== "box" || o.visible === false || o.surface === "ground") continue;
    const top = o.pos[1] + o.size[1] / 2;
    if (top <= best || top > s.pos[1] + 0.02 || top < s.pos[1] - 0.1 || Math.abs(o.pos[0] - s.pos[0]) > o.size[0] / 2 || Math.abs(o.pos[2] - s.pos[2]) > o.size[2] / 2) continue;
    best = top;
    color = o.color;
  }
  return new THREE.Color(color);
}

/** Rails, posts, bars, boards and leaves: nothing for weathering to show on, and there are thousands of them. */
function isSlender(s: MapShape): boolean {
  if (s.kind === "cylinder") return s.radius < 0.3 || !!s.slippery; // slippery: tree canopies
  if (s.kind !== "box") return false;
  const [a, m] = [...s.size].sort((p, q) => p - q);
  return a! < 0.35 && m! < 0.45;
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

/** `solids` is only given for the client's map view: it turns the grain of posts and bevels free edges (`bevel`; without it, the ground is coarser too). */
function addShape(b: Builder, shape: MapShape, index: number, decor: DecorDefinition, solids?: Occluders, hidden: readonly boolean[] = [], bevel = true): void {
  b.surface = surfaceOf(shape);
  b.turned = false;
  const m = transformFor(shape);
  const center = new THREE.Vector3(...shape.pos);
  const base = new THREE.Color(shape.color);
  const P = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix4(m);

  if (shape.kind === "box") {
    if (solids && shape.surface !== "ground") chamferedBox(b, shape, index, m, solids, hidden, isRoof(shape), bevel);
    else addBox(b, shape, index, m, center, base, decor, bevel ? undefined : 1.3);
    return;
  }
  // Tree trunks and round posts: the grain runs up them.
  if (solids && shape.kind === "cylinder" && b.surface === "planks" && shape.radius < 0.35) b.turned = true;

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
  decor: DecorDefinition, finest?: number,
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

  addGroundTop(b, shape, P, center, top, decor, finest);
}
