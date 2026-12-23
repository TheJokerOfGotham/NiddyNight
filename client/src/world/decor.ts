import { WIND_GLSL, wind } from "../render/wind.js";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { hipHeight, insideRect, propType, type MapDefinition, type Rect } from "@niddynight/shared";
import { modelGeometry } from "../assets/modelLibrary.js";
import type { QualitySettings } from "../core/quality.js";
import { bareness, dryness, earthDistance } from "./ground.js";

/**
 * Visual-only vegetation, instanced (one draw call per kind, and one per piece of the corn and turf in view). Positions come
 * from a seeded RNG over the map's decor description, so every client
 * generates the identical field. Corn collision is NOT here: it is the
 * invisible blocks in the map (`hip` shapes), covering the same cells the stalks fill and as tall.
 *
 * Lower settings draw the first part of each list (vegetationCount), so lists are in no spatial order.
 */
export function buildDecor(map: MapDefinition): THREE.InstancedMesh[] {
  const blockers = groundBlockers(map);
  return [
    ...buildCorn(map, mulberry32(0x5eed)), ...buildGrass(map, mulberry32(0x6a55), blockers), ...buildFlowers(map, mulberry32(0xf10e), blockers),
    buildWeeds(map, mulberry32(0x3eed), blockers), buildFenceGrass(map, mulberry32(0xfe9ce), blockers),
    ...buildTrees(map, mulberry32(0x73ee)), buildDeadTrees(map, mulberry32(0xdead)),
  ].filter((o): o is THREE.InstancedMesh => o !== null);
}

/** The short turf (see plantTurf), for the settings that draw any: a third of a second of work the others needn't wait for. */
export function buildTurf(map: MapDefinition): THREE.InstancedMesh[] {
  return plantTurf(map, mulberry32(0x7e4f), groundBlockers(map));
}

/** Thins a decor mesh to what a quality level draws. */
export function applyVegetation(mesh: THREE.InstancedMesh, q: QualitySettings): void {
  const { fullCount, baseIndices } = mesh.userData as { fullCount: number; baseIndices?: number };
  mesh.count = vegetationCount(mesh, fullCount, q);
  mesh.visible = mesh.count > 0;
  mesh.userData.drawn = mesh.count;
  // The fill blades at the foot of a tuft and the cob of a corn stalk come last in their geometry: they go with the turf.
  if (baseIndices) mesh.geometry.setDrawRange(0, q.turf > 0 ? Infinity : baseIndices);
  turfReach.value = q.grassDistance * 0.24;
}

/** Instances of a decor mesh to draw at a quality level. Corn is cover: always all of it. */
function vegetationCount(mesh: THREE.InstancedMesh, fullCount: number, q: QualitySettings): number {
  if (mesh.name.startsWith("corn")) return fullCount;
  if (mesh.name.startsWith("turf")) return Math.round(fullCount * q.turf);
  if (mesh.name.endsWith("-extra")) return q.vegetation >= 1 ? fullCount : 0;
  return Math.max(1, Math.round(fullCount * q.vegetation));
}

// ------------------------------------------------------------------ wind

/**
 * The one material kind of all vegetation: vertex colours, and a slow sway in the vertex shader that grows with
 * the height above `still` (m) up to `reach` metres at `height`. Shadows are baked once, so stems stay put at the foot.
 * `soft`: blades and leaves are lit by their own normals from both sides (they point up), like the ground they grow from.
 * `near`: plants shrink into the ground towards `turfReach`, so where they end can't be seen.
 */
function plantMaterial(sway: { still: number; height: number; reach: number }, soft = false, near = false): THREE.MeshLambertMaterial {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: !soft, side: soft ? THREE.DoubleSide : THREE.FrontSide });
  const f = (v: number) => v.toFixed(4);
  material.onBeforeCompile = (shader) => {
    shader.uniforms.windTime = wind;
    if (near) shader.uniforms.turfReach = turfReach;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\n" + (near ? "uniform float turfReach;\n" : "") + WIND_GLSL)
      .replace("#include <project_vertex>", `
        ${near ? "transformed *= 1.0 - smoothstep(turfReach * 0.6, turfReach, distance(instanceMatrix[3].xz, cameraPosition.xz));" : ""}
        vec4 mvPosition = instanceMatrix * vec4(transformed, 1.0);
        float swayAt = max(mvPosition.y - ${f(sway.still)}, 0.0) * ${f(1 / (sway.height - sway.still))};
        mvPosition.xz += windAt(instanceMatrix[3].xz, dot(instanceMatrix[3].xz, vec2(2.7, 3.9))) * swayAt * swayAt * ${f(sway.reach)};
        mvPosition = modelViewMatrix * mvPosition;
        gl_Position = projectionMatrix * mvPosition;`);
    if (soft) shader.fragmentShader = shader.fragmentShader.replace("#include <normal_fragment_begin>", "vec3 normal = normalize(vNormal);\nvec3 nonPerturbedNormal = normal;");
  };
  material.customProgramCacheKey = () => `niddy-plant-${sway.still}-${sway.height}-${sway.reach}-${soft}-${near}`;
  return material;
}

/** How far short turf is drawn (m). */
const turfReach = { value: 0 };

/**
 * Thin leaves as flat strips: indexed, so a blade of three triangles costs five vertices. Every strip has a
 * colour from root to tip and a normal that points up and a little outwards.
 */
export class Leaves {
  private readonly pos: number[] = [];
  private readonly nrm: number[] = [];
  private readonly col: number[] = [];
  private readonly idx: number[] = [];

  /** A blade along `spine`, as wide as `widths` at each point; a width of 0 is a point. */
  blade(spine: readonly (readonly [number, number, number])[], widths: readonly number[], colors: readonly number[], across?: readonly [number, number]): this {
    const [root, tip] = [spine[0]!, spine[spine.length - 1]!];
    const out = new THREE.Vector2(tip[0] - root[0], tip[2] - root[2]);
    if (out.lengthSq() < 1e-8) out.set(1, 0);
    out.normalize();
    // Flat side to where it leans, unless told otherwise.
    const [ax, az] = across ?? [-out.y, out.x];
    const normal = new THREE.Vector3(out.x * 0.45, 1, out.y * 0.45).normalize();
    let before: number[] = [];
    spine.forEach(([x, y, z], i) => {
      const w = widths[i]! / 2, c = new THREE.Color(colors[i]!);
      const row = (w > 0 ? [-w, w] : [0]).map((s) => {
        this.pos.push(x + ax * s, y, z + az * s);
        this.nrm.push(normal.x, normal.y, normal.z);
        this.col.push(c.r, c.g, c.b);
        return this.pos.length / 3 - 1;
      });
      if (before.length === 2 && row.length === 2) this.idx.push(before[0]!, before[1]!, row[1]!, before[0]!, row[1]!, row[0]!);
      else if (before.length === 2) this.idx.push(before[0]!, before[1]!, row[0]!);
      else if (before.length === 1 && row.length === 2) this.idx.push(before[0]!, row[1]!, row[0]!);
      before = row;
    });
    return this;
  }

  /** Indices so far: what is added after this is extra. */
  get indices(): number { return this.idx.length; }

  toGeometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nrm, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    return g;
  }
}

/** A blade of grass from (0, 0, 0): `lean` metres out at the tip, more towards the end. 3 triangles, or 1 when straight. */
function grassBlade(l: Leaves, yaw: number, h: number, lean: number, width: number, root: number, tip: number, offset = 0.04, straight = false): void {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const at = (d: number, y: number) => [c * (offset + d), y, s * (offset + d)] as const;
  if (straight) l.blade([at(0, 0), at(lean, h)], [width, 0], [root, tip]);
  else l.blade([at(0, 0), at(lean * 0.3, h * 0.58), at(lean, h)], [width, width * 0.72, 0], [root, new THREE.Color(root).lerp(new THREE.Color(tip), 0.55).getHex(), tip]);
}

/** Nearly the colour of the ground's own shade at the root, so a tuft sits in the ground; pale where the moon catches the tips. */
const GRASS_ROOT = 0x1d2e1f, GRASS_TIP = 0x7f8c50;

/** Where one plant may grow: open ground, clear of everything standing on it, of corn, and of trodden earth. */
export function plantable(map: MapDefinition, ground: GroundInfo, x: number, z: number, room: number, inset = 0.3): boolean {
  if (!ground.groundTops.some((r) => insideRect(r, x, z, -inset))) return false;
  if (map.decor.corn.some((r) => insideRect(r, x, z, 0.2)) || ground.blocked(x, z, room)) return false;
  return !map.decor.grassExclusions.some((r) => insideRect(r, x, z, Math.min(room, 0.3)));
}

/** Tint of a plant from the ground it grows on: straw where the meadow is dry, deep green where it is damp. */
function plantTint(tint: THREE.Color, x: number, z: number, rng: () => number): THREE.Color {
  const dry = THREE.MathUtils.clamp(dryness(x, z) + (rng() - 0.5) * 0.9, -1, 1), light = 0.82 + rng() * 0.36;
  return tint.setRGB(light * (1 + 0.24 * dry), light, light * (1 - 0.16 * dry));
}

/** Open ground tops, and footprints of everything standing on the ground (vegetation keeps clear of them). */
export interface GroundInfo { blockers: Rect[]; groundTops: Rect[]; blocked(x: number, z: number, room: number): boolean }
export function groundBlockers(map: MapDefinition): GroundInfo {
  const blockers: Rect[] = [];
  const groundTops: Rect[] = [];
  for (const sh of map.shapes) {
    const r = footprint(sh);
    if (sh.kind === "box" && sh.surface === "ground") {
      if (Math.abs(sh.pos[1] + sh.size[1] / 2) < 1e-3 && sh.collide !== false) groundTops.push(r);
      continue;
    }
    if (sh.visible === false) continue; // corn blocks are handled via decor.corn; boundaries are outside
    const minY = sh.pos[1] - (sh.kind === "box" ? sh.size[1] / 2 : sh.kind === "cylinder" ? sh.height / 2 : 0);
    if (minY < 0.6) blockers.push(r);
  }
  for (const p of map.props) {
    const r = propType(p.type).collision.radius;
    blockers.push({ minX: p.pos[0] - r, maxX: p.pos[0] + r, minZ: p.pos[2] - r, maxZ: p.pos[2] + r });
  }
  // Looked up tens of thousands of times: sorted into 4 m squares.
  const squares = new Map<string, Rect[]>();
  for (const r of blockers) {
    for (let i = Math.floor((r.minX - 0.5) / 4); i <= Math.floor((r.maxX + 0.5) / 4); i++) {
      for (let j = Math.floor((r.minZ - 0.5) / 4); j <= Math.floor((r.maxZ + 0.5) / 4); j++) {
        const list = squares.get(`${i},${j}`);
        if (list) list.push(r); else squares.set(`${i},${j}`, [r]);
      }
    }
  }
  const blocked = (x: number, z: number, room: number) =>
    squares.get(`${Math.floor(x / 4)},${Math.floor(z / 4)}`)?.some((r) => insideRect(r, x, z, room)) ?? false;
  return { blockers, groundTops, blocked };
}

/** Bakes a solid vertex colour into a geometry so parts can be merged into one mesh. */
function colored(g: THREE.BufferGeometry, hex: number): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const c = new THREE.Color(hex);
  const n = geo.attributes.position!.count;
  const colors = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(colors, i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute("uv");
  return geo;
}

/**
 * 23-triangle corn stalk (1 m, scaled to the stand's height): a three-sided stem, four arching leaves, a cob
 * held against the stem and a three-pronged tassel. Dark at the root, where little light gets in; the lowest leaf has withered. Kept light because it is instanced ~3,200 times. Corn is cover: the leaves hide as much
 * as the straight ones they replaced did.
 */
function cornStalkGeometry(): Tuft {
  const l = new Leaves();
  for (let i = 0; i < 3; i++) {
    const a = (i * Math.PI * 2) / 3, at = (r: number, y: number) => [Math.cos(a) * r, y, Math.sin(a) * r] as const;
    // Each side of the stem is a strip facing out.
    l.blade([at(0.02, 0), at(0.012, 1)], [0.1, 0.045], [0x2a321b, 0x8a8c42], [-Math.sin(a), Math.cos(a)]);
  }
  CORN_LEAVES.forEach(([y, yaw, len, w], i) => {
    const c = Math.cos(yaw), s = Math.sin(yaw), at = (d: number, dy: number) => [c * d, y + dy, s * d] as const;
    l.blade([at(0, 0), at(len * 0.45, 0.07), at(len, -0.14)], [w * 0.75, w, 0], CORN_TONES[i]!);
  });
  for (let i = 0; i < 3; i++) {
    const yaw = i * 2.1 + 0.4, c = Math.cos(yaw), s = Math.sin(yaw);
    l.blade([[0, 0.96, 0], [c * 0.07, 1.12 - i * 0.02, s * 0.07]], [0.05, 0], [0x8f8a48, 0xc0a261]);
  }
  const baseIndices = l.indices;
  // The cob: a pale husk that ends in brown silk. As narrow as the stem and close to it: it hides next to nothing.
  const c = Math.cos(0.7), s = Math.sin(0.7), at = (d: number, dy: number) => [c * d, 0.46 + dy, s * d] as const;
  l.blade([at(0.03, 0), at(0.075, 0.06), at(0.085, 0.125)], [0, 0.075, 0], [0x5d6a30, 0xa9a45c, 0x6a4a2a]);
  return { geometry: l.toGeometry(), baseIndices };
}
/** Height, heading, length and width of each leaf. */
const CORN_LEAVES = [[0.24, 0, 0.55, 0.19], [0.42, 2.4, 0.54, 0.18], [0.58, 4.5, 0.47, 0.16], [0.74, 1.3, 0.38, 0.13]] as const;
/** Root, bend and tip of each leaf: withered at the bottom, greenest in the middle, paler where the moon reaches. */
const CORN_TONES = [[0x453a20, 0x7d6b3a, 0x8f7842], [0x37451f, 0x707d33, 0x9a8f48], [0x46572a, 0x86923e, 0xa9a352], [0x586a30, 0x98a24a, 0xbdb566]] as const;

/**
 * Corn in chunks (Milestone 8): the field doubled, and one instanced mesh is
 * drawn whole whenever any of it is in view. Split into CORN_CHUNKS_X × CORN_CHUNKS_Z
 * meshes (same geometry and material), each culled by its own bounds, so the
 * field behind the camera costs nothing. Nothing is thinned: corn is cover, and
 * every stalk in view is drawn at every quality level.
 */
const CORN_CHUNKS_X = 2;
const CORN_CHUNKS_Z = 4;

function buildCorn(map: MapDefinition, rng: () => number): THREE.InstancedMesh[] {
  const cells = map.decor.corn;
  if (cells.length === 0) return [];
  const perCell = 10;
  // As tall as what you slide off: the corn rises from the paths to the middle of each stand.
  const stands = map.shapes.filter((s) => s.kind === "hip");
  const cornTop = (x: number, z: number) => stands.reduce((top, s) => Math.max(top, hipHeight(s, x, z)), map.decor.cornHeight);
  const { geometry, baseIndices } = cornStalkGeometry();
  const material = plantMaterial({ still: 0.4, height: 2.6, reach: 0.17 }, true);
  let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
  for (const c of cells) {
    minX = Math.min(minX, c.minX); maxX = Math.max(maxX, c.maxX);
    minZ = Math.min(minZ, c.minZ); maxZ = Math.max(maxZ, c.maxZ);
  }
  const chunkOf = (c: Rect) => {
    const cx = Math.min(CORN_CHUNKS_X - 1, Math.floor((((c.minX + c.maxX) / 2 - minX) / (maxX - minX)) * CORN_CHUNKS_X));
    const cz = Math.min(CORN_CHUNKS_Z - 1, Math.floor((((c.minZ + c.maxZ) / 2 - minZ) / (maxZ - minZ)) * CORN_CHUNKS_Z));
    return cz * CORN_CHUNKS_X + cx;
  };
  const counts = new Array<number>(CORN_CHUNKS_X * CORN_CHUNKS_Z).fill(0);
  for (const c of cells) counts[chunkOf(c)]! += perCell;
  const meshes = counts.map((n, i) => {
    const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, n));
    mesh.count = 0;
    mesh.name = `corn-${i}`;
    mesh.userData.baseIndices = baseIndices;
    return mesh;
  });
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  // Same stalks, in the same order, as the single-mesh field (the rng sequence is unchanged).
  for (const cell of cells) {
    const mesh = meshes[chunkOf(cell)]!;
    for (let k = 0; k < perCell; k++) {
      // Jittered 4x3 grid inside the cell (kept 0.15 m from its edges so stalks stay within the collider).
      const gx = ((k % 4) + 0.1 + rng() * 0.8) / 4;
      const gz = (Math.floor(k / 4) + 0.1 + rng() * 0.8) / 3;
      p.set(lerp(cell.minX + 0.15, cell.maxX - 0.15, gx), 0, lerp(cell.minZ + 0.15, cell.maxZ - 0.15, gz));
      const h = cornTop(p.x, p.z) * (0.95 + rng() * 0.2);
      q.setFromEuler(new THREE.Euler((rng() - 0.5) * 0.12, rng() * Math.PI * 2, (rng() - 0.5) * 0.12));
      s.set(1, h, 1);
      const i = mesh.count++;
      mesh.setMatrixAt(i, m.compose(p, q, s));
      mesh.setColorAt(i, cornTint(tint, rng(), rng(), rng()));
    }
  }
  const out = meshes.filter((mesh) => mesh.count > 0);
  for (const mesh of out) {
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.computeBoundingSphere();
    mesh.computeBoundingBox();
  }
  return out;
}

/** One stalk in six has dried to straw; the others differ in how light and how green they are. */
function cornTint(tint: THREE.Color, a: number, b: number, c: number): THREE.Color {
  const light = 0.84 + b * 0.3;
  if (a < 0.17) return tint.setRGB(light * 1.14, light * 0.95, light * (0.72 + c * 0.1));
  return tint.setRGB(light * (0.86 + a * 0.2), light, light * (0.78 + c * 0.24));
}

function instanced(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number): THREE.InstancedMesh {
  const mesh = new THREE.InstancedMesh(geometry, material, Math.max(1, capacity));
  mesh.count = 0;
  mesh.name = name;
  mesh.receiveShadow = true;
  return mesh;
}

/** Bounds from everything placed. */
function finish(mesh: THREE.InstancedMesh): THREE.InstancedMesh {
  mesh.computeBoundingSphere();
  return mesh;
}

/** Share of the meadow's plants that are wildflowers, not grass. */
const FLOWERS = 0.07;

function buildGrass(map: MapDefinition, rng: () => number, ground: GroundInfo): THREE.InstancedMesh[] {
  const { grassAreas, grassCount } = map.decor;
  if (grassCount === 0) return [];
  const full = Math.round(grassCount * (1 - FLOWERS));
  // Two kinds of tuft, taking turns. The fullest meadow has as many again, but only short ones: they fill the ground and hide nobody.
  const material = plantMaterial({ still: 0, height: 0.5, reach: 0.08 }, true);
  const kinds = [uprightTuft(), archingTuft()].map((g, i) => tufts(`grass-${i}`, g, material, Math.ceil(full / 2)));
  const extra = tufts("grass-extra", archingTuft(0), material, full);
  let placed = 0;
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  for (let attempt = 0; attempt < full * 24 && extra.count < full; attempt++) {
    const area = grassAreas[Math.floor(rng() * grassAreas.length)]!;
    const x = lerp(area.minX, area.maxX, rng()), z = lerp(area.minZ, area.maxZ, rng());
    const thick = clumping(x, z);
    if (rng() > 0.3 + 0.7 * thick) continue;
    if (!plantable(map, ground, x, z, 0.3) || rng() < bareness(x, z, map.decor) * 1.15) continue;
    const short = placed >= full, mesh = short ? extra : kinds[placed % 2]!;
    placed++;
    const k = short ? 0.55 + rng() * 0.45 : 0.75 + thick * 0.35 + rng() * 0.5;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(mesh.count, m.compose(p.set(x, 0, z), q, s.set(k, k * (short ? 0.7 + rng() * 0.4 : 0.8 + rng() * 0.6), k)));
    mesh.setColorAt(mesh.count++, plantTint(tint, x, z, rng));
  }
  return [...kinds, extra].map(finish);
}

/** A plant's geometry and how much of it every quality level draws (applyVegetation). */
interface Tuft { geometry: THREE.BufferGeometry; baseIndices: number }
function tufts(name: string, tuft: Tuft, material: THREE.Material, capacity: number): THREE.InstancedMesh {
  const mesh = instanced(name, tuft.geometry, material, capacity);
  mesh.userData.baseIndices = tuft.baseIndices;
  return mesh;
}

/** Low blades round the foot of a tuft, one triangle each: they root it in the ground and hide nothing. */
function fill(l: Leaves, count: number, turn: number): Tuft {
  const baseIndices = l.indices;
  for (let i = 0; i < count; i++) grassBlade(l, turn + i * 2.4, 0.13 + (i % 3) * 0.04, 0.1 + (i % 2) * 0.05, 0.036, GRASS_ROOT, i % 3 ? 0x5c6d3d : 0x77824a, 0.02 + (i % 3) * 0.03, true);
  return { geometry: l.toGeometry(), baseIndices };
}

/** Two curved and three straight blades (9 triangles), and five low ones. */
function uprightTuft(): Tuft {
  const l = new Leaves();
  grassBlade(l, 0.3, 0.42, 0.13, 0.05, GRASS_ROOT, GRASS_TIP);
  grassBlade(l, 2.6, 0.38, 0.17, 0.048, GRASS_ROOT, 0x8b9154);
  grassBlade(l, 4.5, 0.33, 0.09, 0.046, GRASS_ROOT, 0x66793f, 0.03, true);
  grassBlade(l, 1.5, 0.27, 0.12, 0.046, GRASS_ROOT, 0x5f7340, 0.04, true);
  grassBlade(l, 3.6, 0.22, 0.13, 0.046, GRASS_ROOT, 0x74823f, 0.05, true);
  return fill(l, 5, 0.9);
}

/** The same number of blades, longer ones bowed out to all sides under their own weight. */
function archingTuft(low = 5): Tuft {
  const l = new Leaves();
  grassBlade(l, 1.1, 0.34, 0.27, 0.052, GRASS_ROOT, 0x8b9154, 0.03);
  grassBlade(l, 3.9, 0.3, 0.29, 0.05, GRASS_ROOT, GRASS_TIP, 0.03);
  grassBlade(l, 5.4, 0.27, 0.17, 0.046, GRASS_ROOT, 0x5f7340, 0.04, true);
  grassBlade(l, 2.5, 0.25, 0.14, 0.046, GRASS_ROOT, 0x74823f, 0.03, true);
  grassBlade(l, 0.1, 0.19, 0.15, 0.046, GRASS_ROOT, 0x66793f, 0.05, true);
  return fill(l, low, 2.1);
}

/** Side of a square of turf (m): drawn or skipped as one. */
const TURF_SQUARE = 12;
/** Most plants of short turf on a square metre. */
const TURF_DENSITY = 7;

/**
 * Short turf between the tufts, ankle-high: thick beside paths, fences and walls, where nobody walks, in drifts out in
 * the open, and none on trodden earth. There is a lot of it, so it is cut into squares; those out of view or out of
 * reach cost nothing, and it is only there near the camera.
 */
function plantTurf(map: MapDefinition, rng: () => number, ground: GroundInfo): THREE.InstancedMesh[] {
  if (map.decor.grassCount === 0) return [];
  const l = new Leaves();
  for (let i = 0; i < 5; i++) grassBlade(l, i * 2.4, 0.13 - (i % 3) * 0.025, 0.05 + (i % 4) * 0.025, 0.032, 0x273a26, [0x55683a, 0x65743f, 0x788449][i % 3]!, 0.02 + (i % 3) * 0.045, true);
  const geometry = l.toGeometry(), material = plantMaterial({ still: 0, height: 0.3, reach: 0.02 }, true, true);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3(), tint = new THREE.Color();
  const out: THREE.InstancedMesh[] = [];
  const b = map.bounds, nx = Math.ceil((b.maxX - b.minX) / TURF_SQUARE), nz = Math.ceil((b.maxZ - b.minZ) / TURF_SQUARE), full = Math.round(TURF_SQUARE * TURF_SQUARE * TURF_DENSITY);
  for (let i = 0; i < nx; i++) for (let j = 0; j < nz; j++) {
    const mesh = instanced(`turf-${i}-${j}`, geometry, material, full);
    for (let k = 0; k < full; k++) {
      const x = b.minX + (i + rng()) * TURF_SQUARE, z = b.minZ + (j + rng()) * TURF_SQUARE, keep = rng();
      if (!plantable(map, ground, x, z, 0.06, 0.1)) continue;
      const edge = earthDistance(x, z, map.decor);
      if (edge < 0.12) continue;
      const beside = 1 - THREE.MathUtils.smoothstep(edge, 0.3, 1.3), sheltered = ground.blocked(x, z, 0.45) ? 1 : 0;
      if (keep > Math.max(0.22 + 0.55 * clumping(x, z), beside * 0.85, sheltered)) continue;
      const size = 0.75 + rng() * 0.5;
      q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
      mesh.setMatrixAt(mesh.count, m.compose(p.set(x, 0, z), q, s.set(size * 1.3, size * 0.95, size * 1.3)));
      mesh.setColorAt(mesh.count++, plantTint(tint, x, z, rng));
    }
    if (mesh.count === 0) continue;
    // Only as much memory as there are plants.
    mesh.instanceMatrix = new THREE.InstancedBufferAttribute(mesh.instanceMatrix.array.slice(0, mesh.count * 16), 16);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(mesh.instanceColor!.array.slice(0, mesh.count * 3), 3);
    finish(mesh);
    // Asked right before it is drawn, whichever camera draws it: out of reach, nothing is.
    mesh.onBeforeRender = (_r, _s, camera) => {
      const c = mesh.boundingSphere!.center, far = Math.hypot(c.x - camera.position.x, c.z - camera.position.z) - mesh.boundingSphere!.radius;
      mesh.count = far > turfReach.value ? 0 : mesh.userData.drawn as number;
    };
    out.push(mesh);
  }
  return out;
}

/** `full` plants of a kind, and as many again (`-extra`) that only the fullest meadow (High) draws. */
function withExtra(name: string, geometry: THREE.BufferGeometry, full: number): [THREE.InstancedMesh, THREE.InstancedMesh] {
  const material = plantMaterial({ still: 0, height: 0.5, reach: 0.08 }, true);
  return [instanced(name, geometry, material, full), instanced(`${name}-extra`, geometry, material, full)];
}

/** Where the meadow grows thick (1) or thin (0): patches a few metres wide. */
function clumping(x: number, z: number): number {
  return THREE.MathUtils.smoothstep(dryness(x * 2.3 + 91, z * 2.3 - 47), -0.7, 0.7);
}

/** Wildflowers in loose drifts: three stems with small pale heads (15 triangles). */
function buildFlowers(map: MapDefinition, rng: () => number, ground: GroundInfo): THREE.InstancedMesh[] {
  const { grassAreas, grassCount } = map.decor;
  const full = Math.round(grassCount * FLOWERS);
  if (full === 0) return [];
  const l = new Leaves();
  for (let i = 0; i < 3; i++) {
    const yaw = i * 2.3, h = 0.42 - i * 0.07, c = Math.cos(yaw), s = Math.sin(yaw), d = 0.09 + i * 0.02;
    l.blade([[c * 0.03, 0, s * 0.03], [c * d, h, s * d]], [0.03, 0], [GRASS_ROOT, 0x5a6b3d]);
    // The head: two crossed kites.
    for (const a of [yaw, yaw + Math.PI / 2]) {
      l.blade([[c * d, h - 0.03, s * d], [c * d, h + 0.015, s * d], [c * d, h + 0.035, s * d]], [0, 0.062, 0], [0x57552f, 0x8f8a70, 0x9a957c], [Math.cos(a), Math.sin(a)]);
    }
  }
  const [regular, extra] = withExtra("flowers", l.toGeometry(), full);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const tints = [0xf2ead8, 0xe0b860, 0xa792bd].map((c) => new THREE.Color(c)); // ox-eye, buttercup, scabious: all faded
  for (let attempt = 0; attempt < full * 60 && extra.count < full; attempt++) {
    const area = grassAreas[Math.floor(rng() * grassAreas.length)]!;
    const x = lerp(area.minX, area.maxX, rng()), z = lerp(area.minZ, area.maxZ, rng());
    const drift = dryness(x * 1.7 - 33, z * 1.7 + 58);
    if (drift < 0.25 || !plantable(map, ground, x, z, 0.3) || bareness(x, z, map.decor) > 0.1) continue;
    const mesh = regular.count >= full ? extra : regular;
    const k = 0.75 + rng() * 0.45;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(mesh.count, m.compose(p.set(x, 0, z), q, s.set(k, k, k)));
    // Mostly one kind to a drift.
    mesh.setColorAt(mesh.count++, tints[rng() < 0.8 ? (dryness(x * 0.4 + 7, z * 0.4) > 0 ? 1 : 0) : 2]!);
  }
  return [finish(regular), finish(extra)];
}

/** The Blender model of a tree without the map material's extra attributes, or the shapes it had in code. */
function treeGeometry(model: string, fallback: () => THREE.BufferGeometry): THREE.BufferGeometry {
  const g = modelGeometry(model)?.clone();
  if (!g) return fallback();
  g.deleteAttribute("detailUv");
  g.deleteAttribute("detailLayer");
  return welded(g);
}

/**
 * The same flat-shaded model with corners shared again (the library keeps them apart): fewer than half the vertices to
 * sway. Corners in one place whose baked colours can't be told apart become one.
 */
export function welded(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const p = g.getAttribute("position"), c = g.getAttribute("color"), pos: number[] = [], col: number[] = [], index: number[] = [];
  const at = new Map<string, number[]>();
  for (let i = 0; i < p.count; i++) {
    const key = `${p.getX(i).toFixed(4)},${p.getY(i).toFixed(4)},${p.getZ(i).toFixed(4)}`, r = c.getX(i), gr = c.getY(i), b = c.getZ(i);
    let here = at.get(key);
    if (!here) at.set(key, (here = []));
    const near = (j: number, v: number) => Math.abs(col[j]! - v) < 0.004 + v * 0.12;
    let v = here.find((j) => near(j * 3, r) && near(j * 3 + 1, gr) && near(j * 3 + 2, b));
    if (v === undefined) {
      here.push((v = pos.length / 3));
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      col.push(r, gr, b);
    }
    index.push(v);
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  out.setIndex(index);
  out.computeVertexNormals(); // not used for light: these materials are flat-shaded
  return out;
}

/** The tree line outside the fence: three kinds of pine, one draw call each. */
const PINES = ["pine_a", "pine_b", "pine_c"];

function buildTrees(map: MapDefinition, rng: () => number): THREE.InstancedMesh[] {
  const { outer, inner, count } = map.decor.treeRing;
  if (count === 0) return [];
  const material = plantMaterial({ still: 1.5, height: 12, reach: 0.5 });
  const cones = () => mergeGeometries([
    colored(new THREE.CylinderGeometry(0.18, 0.25, 1.6, 5).translate(0, 0.8, 0), 0x3b2a1e),
    colored(new THREE.ConeGeometry(1.7, 3.2, 6).translate(0, 2.8, 0), 0x1d3324),
    colored(new THREE.ConeGeometry(1.3, 2.6, 6).translate(0, 4.4, 0), 0x22392a),
    colored(new THREE.ConeGeometry(0.8, 2.0, 6).translate(0, 5.8, 0), 0x274030),
  ])!;
  const meshes = PINES.map((name, i) => instanced(`trees-${i}`, treeGeometry(name, cones), material, Math.ceil(count / PINES.length)));
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  const spots: THREE.Vector2[] = [];
  for (let attempt = 0; attempt < count * 20 && spots.length < count; attempt++) {
    const x = lerp(outer.minX, outer.maxX, rng()), z = lerp(outer.minZ, outer.maxZ, rng());
    if (insideRect(inner, x, z) || spots.some((o) => Math.hypot(o.x - x, o.y - z) < 2)) continue;
    const mesh = meshes[spots.length % meshes.length]!;
    spots.push(new THREE.Vector2(x, z));
    const k = 1.1 + rng() * 1.2;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(mesh.count, m.compose(p.set(x, 0, z), q, s.set(k, k * (0.9 + rng() * 0.4), k)));
    const light = 0.8 + rng() * 0.4;
    mesh.setColorAt(mesh.count++, tint.setRGB(light * (0.95 + rng() * 0.2), light, light * (0.9 + rng() * 0.2)));
  }
  return meshes.map((mesh) => {
    mesh.castShadow = true;
    mesh.receiveShadow = false;
    return finish(mesh);
  });
}

/** Axis-aligned XZ footprint of a shape (conservative for rotated shapes). */
function footprint(sh: MapDefinition["shapes"][number]): Rect {
  let hx: number, hz: number;
  if (sh.kind === "box") {
    const rotated = sh.rot && (sh.rot[0] !== 0 || sh.rot[1] !== 0 || sh.rot[2] !== 0);
    if (rotated && sh.rot![0] === 0 && sh.rot![2] === 0) {
      // Turned about the vertical only (the east and west fences): exact, so plants can grow right beside it.
      const c = Math.abs(Math.cos(sh.rot![1])), sn = Math.abs(Math.sin(sh.rot![1]));
      hx = (sh.size[0] * c + sh.size[2] * sn) / 2;
      hz = (sh.size[0] * sn + sh.size[2] * c) / 2;
    } else {
      const r = rotated ? Math.hypot(sh.size[0], sh.size[1], sh.size[2]) / 2 : 0;
      hx = rotated ? r : sh.size[0] / 2;
      hz = rotated ? r : sh.size[2] / 2;
    }
  } else if (sh.kind === "cylinder") {
    hx = hz = Math.max(sh.radius, sh.height / 2 * (sh.rot ? 1 : 0));
  } else if (sh.kind === "hip") {
    hx = sh.length / 2;
    hz = sh.width / 2;
  } else if (sh.kind === "ramp") {
    hx = hz = Math.max(sh.length, sh.width) / 2;
  } else {
    hx = hz = Math.max(sh.width, sh.depth) / 2;
  }
  return { minX: sh.pos[0] - hx, maxX: sh.pos[0] + hx, minZ: sh.pos[2] - hz, maxZ: sh.pos[2] + hz };
}

export function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

export function mulberry32(seed: number): () => number {
  let a = seed;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Weeds: tall, thin, seed-headed clumps hugging walls, fences and the bases of things (overgrown look). */
function buildWeeds(map: MapDefinition, rng: () => number, ground: GroundInfo): THREE.InstancedMesh | null {
  const count = map.decor.weedCount ?? 0;
  if (count === 0) return null;
  // Four bent stems with seed heads and four leaves at the foot (20 triangles).
  const l = new Leaves();
  for (let i = 0; i < 4; i++) {
    const yaw = i * 1.7 + 0.4, h = 0.55 + i * 0.105, lean = 0.1 + (3 - i) * 0.05;
    const c = Math.cos(yaw), s = Math.sin(yaw), at = (d: number, y: number) => [c * d, y, s * d] as const;
    l.blade([at(0.02, 0), at(lean * 0.8, h)], [0.035, 0.02], [0x1e2818, 0x76743f]);
    l.blade([at(lean * 0.8, h - 0.02), at(lean, h + 0.05), at(lean * 1.35, h + 0.13)], [0, 0.034, 0], [0x6b5c3a, 0x8c794f, 0x6f6040]);
    grassBlade(l, yaw + 0.9, 0.3 - i * 0.03, 0.17, 0.045, GRASS_ROOT, 0x6c7a40, 0.02, true);
  }
  const mesh = instanced("weeds", l.toGeometry(), plantMaterial({ still: 0, height: 1, reach: 0.12 }, true), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  const edges = ground.blockers.filter((r) => (r.maxX - r.minX) * (r.maxZ - r.minZ) > 0.3);
  for (let attempt = 0; attempt < count * 10 && mesh.count < count; attempt++) {
    // Pick an obstacle and hug one of its sides, just outside it.
    const r = edges[Math.floor(rng() * edges.length)]!;
    const side = Math.floor(rng() * 4), t = rng();
    const off = 0.15 + rng() * 0.35;
    const x = side === 0 ? r.minX - off : side === 1 ? r.maxX + off : lerp(r.minX, r.maxX, t);
    const z = side === 2 ? r.minZ - off : side === 3 ? r.maxZ + off : lerp(r.minZ, r.maxZ, t);
    if (!plantable(map, ground, x, z, 0.05)) continue;
    const k = 0.8 + rng() * 0.6;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(mesh.count, m.compose(p.set(x, 0, z), q, sc.set(k, k * (0.85 + rng() * 0.15), k)));
    mesh.setColorAt(mesh.count++, plantTint(tint, x, z, rng));
  }
  return finish(mesh);
}

/**
 * Fence grass: long and short tufts mixed along the boundary fence, thickest at its foot. Thin, spread
 * blades and no solid mass: a player or prop standing in it must stay visible (it is not cover).
 */
function buildFenceGrass(map: MapDefinition, rng: () => number, ground: GroundInfo): THREE.InstancedMesh | null {
  const count = map.decor.fenceGrassCount ?? 0;
  if (count === 0) return null;
  // Five arching blades fanning out from the root, 1 m tall before scaling (15 triangles).
  const l = new Leaves();
  for (let i = 0; i < 5; i++) grassBlade(l, i * 2.4, 1 - i * 0.12, 0.2 + i * 0.06, 0.042, GRASS_ROOT, i % 2 ? 0x8c914f : 0x78873f, 0.05);
  const mesh = instanced("fenceGrass", l.toGeometry(), plantMaterial({ still: 0, height: 0.8, reach: 0.11 }, true), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  const b = map.bounds;
  for (let attempt = 0; attempt < count * 30 && mesh.count < count; attempt++) {
    // Within 2.2 m inside the boundary fence, denser towards it.
    const edge = Math.floor(rng() * 4), t = rng(), d = 0.2 + rng() ** 2 * 2;
    const x = edge === 0 ? b.minX + d : edge === 1 ? b.maxX - d : lerp(b.minX, b.maxX, t);
    const z = edge === 2 ? b.minZ + d : edge === 3 ? b.maxZ - d : lerp(b.minZ, b.maxZ, t);
    if (!plantable(map, ground, x, z, 0.05, 0.1)) continue;
    if (map.round.escapes.some((e) => insideRect(e.zone, x, z, 1))) continue;
    // Uneven along the fence: long in some stretches, short in others.
    const h = rng() < 0.25 + 0.5 * clumping(x, z) ? 0.5 + rng() * 0.25 : 0.2 + rng() * 0.15; // long or short (m)
    const k = 0.6 + h * 0.6;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(mesh.count, m.compose(p.set(x, 0, z), q, sc.set(k, h, k)));
    mesh.setColorAt(mesh.count++, plantTint(tint, x, z, rng));
  }
  return finish(mesh);
}

/** Dead trees: bare trunks with a few crooked branches, mixed into the tree line (silhouettes against the sky). */
function buildDeadTrees(map: MapDefinition, rng: () => number): THREE.InstancedMesh | null {
  const { outer, inner } = map.decor.treeRing;
  const count = map.decor.deadTreeCount ?? 0;
  if (count === 0) return null;
  const bare = () => {
    const parts: THREE.BufferGeometry[] = [colored(new THREE.CylinderGeometry(0.1, 0.22, 4.6, 5).translate(0, 2.3, 0), 0x2b231d)];
    const branch = (y: number, yaw: number, tilt: number, len: number) =>
      colored(new THREE.CylinderGeometry(0.03, 0.07, len, 4).translate(0, len / 2, 0).rotateZ(tilt).rotateY(yaw).translate(0, y, 0), 0x2b231d);
    parts.push(branch(2.6, 0.3, 0.9, 1.6), branch(3.1, 2.4, 0.8, 1.3), branch(3.6, 4.4, 0.7, 1.1), branch(2.1, 5.3, 1.1, 1.2), branch(4.1, 1.3, 0.5, 0.9));
    return mergeGeometries(parts)!;
  };
  const mesh = instanced("deadTrees", treeGeometry("tree_dead", bare), plantMaterial({ still: 2, height: 7, reach: 0.1 }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  for (let attempt = 0; attempt < count * 20 && mesh.count < count; attempt++) {
    const x = lerp(outer.minX, outer.maxX, rng()), z = lerp(outer.minZ, outer.maxZ, rng());
    if (insideRect(inner, x, z)) continue;
    const k = 1.0 + rng() * 0.7;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(mesh.count++, m.compose(p.set(x, 0, z), q, sc.set(k, k, k)));
  }
  mesh.castShadow = true;
  mesh.receiveShadow = false;
  return finish(mesh);
}
