import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { hipHeight, insideRect, propType, type MapDefinition, type Rect } from "@niddynight/shared";

/**
 * Visual-only vegetation, instanced (one draw call per kind). Positions come
 * from a seeded RNG over the map's decor description, so every client
 * generates the identical field. Corn collision is NOT here: it is the
 * invisible blocks in the map (`hip` shapes), covering the same cells the stalks fill and as tall.
 */
export function buildDecor(map: MapDefinition): THREE.Object3D[] {
  const rng = mulberry32(0x5eed);
  const blockers = groundBlockers(map);
  return [
    ...buildCorn(map, rng), buildGrass(map, rng, blockers), buildWeeds(map, rng, blockers), buildFenceGrass(map, rng, blockers),
    buildTrees(map, rng), buildDeadTrees(map, rng),
  ].filter((o): o is THREE.InstancedMesh => o !== null);
}

/** Open ground tops, and footprints of everything standing on the ground (vegetation keeps clear of them). */
interface GroundInfo { blockers: Rect[]; groundTops: Rect[] }
function groundBlockers(map: MapDefinition): GroundInfo {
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
  return { blockers, groundTops };
}

/** Vertex colours graded from root to tip (y in [0, h]). */
function gradedColor(g: THREE.BufferGeometry, root: number, tip: number, h: number): THREE.BufferGeometry {
  const geo = g.index ? g.toNonIndexed() : g;
  const a = new THREE.Color(root), b = new THREE.Color(tip), c = new THREE.Color();
  const pos = geo.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) c.lerpColors(a, b, Math.min(1, Math.max(0, pos.getY(i) / h))).toArray(colors, i * 3);
  geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  geo.deleteAttribute("uv");
  return geo;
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
 * ~20-triangle corn stalk: open 4-sided stalk, four single-quad leaves
 * (rendered double-sided), and a tassel. Kept light because it is instanced ~1,700 times.
 */
function cornStalkGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [colored(new THREE.CylinderGeometry(0.025, 0.045, 1, 4, 1, true).translate(0, 0.5, 0), 0x6f7a2e)];
  const leaf = (y: number, heading: number, len: number) => {
    const g = new THREE.PlaneGeometry(len, 0.11).translate(len / 2, 0, 0);
    g.rotateX(-Math.PI / 2).rotateZ(-0.55).rotateY(heading).translate(0, y, 0);
    return colored(g, 0x8a8f36);
  };
  parts.push(leaf(0.3, 0, 0.55), leaf(0.45, 2.1, 0.5), leaf(0.6, 4.2, 0.45), leaf(0.74, 1.1, 0.38));
  parts.push(colored(new THREE.ConeGeometry(0.06, 0.16, 3).translate(0, 1.04, 0), 0xb89a52)); // tassel
  return mergeGeometries(parts)!;
}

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
  const geometry = cornStalkGeometry();
  const material = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide });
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
      mesh.setColorAt(i, tint.setRGB(0.85 + rng() * 0.3, 0.85 + rng() * 0.25, 0.8 + rng() * 0.2));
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

function buildGrass(map: MapDefinition, rng: () => number, ground: GroundInfo): THREE.InstancedMesh | null {
  const { grassAreas, grassCount, corn } = map.decor;
  if (grassCount === 0) return null;
  const { blockers, groundTops } = ground;
  // A tuft of three blades, dark at the root, pale at the tip (12 triangles).
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const b = new THREE.ConeGeometry(0.035, 0.34 + i * 0.05, 3, 1, true).translate(0, 0.17 + i * 0.025, 0);
    b.rotateZ((i - 1) * 0.28).rotateY((i * Math.PI * 2) / 3).translate(Math.cos(i * 2.1) * 0.05, 0, Math.sin(i * 2.1) * 0.05);
    blades.push(gradedColor(b, 0x24381f, 0x6a7a3e, 0.42));
  }
  const geo = mergeGeometries(blades)!;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), grassCount);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  let placed = 0;
  for (let attempt = 0; attempt < grassCount * 6 && placed < grassCount; attempt++) {
    const area = grassAreas[Math.floor(rng() * grassAreas.length)]!;
    const x = lerp(area.minX, area.maxX, rng()), z = lerp(area.minZ, area.maxZ, rng());
    if (!groundTops.some((r) => insideRect(r, x, z, -0.3))) continue; // only on open ground
    if (corn.some((r) => insideRect(r, x, z, 0.2)) || blockers.some((r) => insideRect(r, x, z, 0.3))) continue;
    if (map.decor.grassExclusions.some((r) => insideRect(r, x, z, 0.3))) continue;
    const k = 0.7 + rng() * 0.9;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI);
    mesh.setMatrixAt(placed, m.compose(p.set(x, 0, z), q, s.set(k, k * (0.8 + rng() * 0.6), k)));
    mesh.setColorAt(placed, tint.setRGB(0.8 + rng() * 0.4, 0.8 + rng() * 0.4, 0.8 + rng() * 0.3));
    placed++;
  }
  mesh.count = placed;
  mesh.receiveShadow = true;
  mesh.name = "grass";
  mesh.computeBoundingSphere();
  return mesh;
}

function buildTrees(map: MapDefinition, rng: () => number): THREE.InstancedMesh | null {
  const { outer, inner, count } = map.decor.treeRing;
  if (count === 0) return null;
  const geo = mergeGeometries([
    colored(new THREE.CylinderGeometry(0.18, 0.25, 1.6, 5).translate(0, 0.8, 0), 0x3b2a1e),
    colored(new THREE.ConeGeometry(1.7, 3.2, 6).translate(0, 2.8, 0), 0x1d3324),
    colored(new THREE.ConeGeometry(1.3, 2.6, 6).translate(0, 4.4, 0), 0x22392a),
    colored(new THREE.ConeGeometry(0.8, 2.0, 6).translate(0, 5.8, 0), 0x274030),
  ])!;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), s = new THREE.Vector3(), p = new THREE.Vector3();
  let placed = 0;
  for (let attempt = 0; attempt < count * 20 && placed < count; attempt++) {
    const x = lerp(outer.minX, outer.maxX, rng()), z = lerp(outer.minZ, outer.maxZ, rng());
    if (insideRect(inner, x, z)) continue;
    const k = 1.1 + rng() * 1.2;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(placed++, m.compose(p.set(x, 0, z), q, s.set(k, k * (0.9 + rng() * 0.4), k)));
  }
  mesh.count = placed;
  mesh.castShadow = true;
  mesh.name = "trees";
  mesh.computeBoundingSphere();
  return mesh;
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

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function mulberry32(seed: number): () => number {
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
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 4; i++) {
    const h = 0.55 + i * 0.12;
    const st = new THREE.CylinderGeometry(0.008, 0.015, h, 3, 1, true).translate(0, h / 2, 0).rotateZ((i - 1.5) * 0.18).rotateY(i * 1.7);
    parts.push(gradedColor(st, 0x2f3a22, 0x6b6a3a, h));
    parts.push(colored(new THREE.ConeGeometry(0.03, 0.12, 3).translate(0, h, 0).rotateZ((i - 1.5) * 0.18).rotateY(i * 1.7), 0x7d6b45));
  }
  const geo = mergeGeometries(parts)!;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const edges = ground.blockers.filter((r) => (r.maxX - r.minX) * (r.maxZ - r.minZ) > 0.3);
  let placed = 0;
  for (let attempt = 0; attempt < count * 10 && placed < count; attempt++) {
    // Pick an obstacle and hug one of its sides, just outside it.
    const r = edges[Math.floor(rng() * edges.length)]!;
    const side = Math.floor(rng() * 4), t = rng();
    const off = 0.15 + rng() * 0.35;
    const x = side === 0 ? r.minX - off : side === 1 ? r.maxX + off : lerp(r.minX, r.maxX, t);
    const z = side === 2 ? r.minZ - off : side === 3 ? r.maxZ + off : lerp(r.minZ, r.maxZ, t);
    if (!ground.groundTops.some((g) => insideRect(g, x, z, -0.3))) continue;
    if (map.decor.corn.some((c) => insideRect(c, x, z, 0.2)) || ground.blockers.some((b) => insideRect(b, x, z, 0.05))) continue;
    if (map.decor.grassExclusions.some((g) => insideRect(g, x, z, 0.1))) continue;
    const k = 0.8 + rng() * 0.6;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(placed++, m.compose(p.set(x, 0, z), q, sc.set(k, k, k)));
  }
  mesh.count = placed;
  mesh.receiveShadow = true;
  mesh.name = "weeds";
  mesh.computeBoundingSphere();
  return mesh;
}

/**
 * Fence grass: long and short tufts mixed along the boundary fence, thickest at its foot. Thin, spread
 * blades and no solid mass: a player or prop standing in it must stay visible (it is not cover).
 */
function buildFenceGrass(map: MapDefinition, rng: () => number, ground: GroundInfo): THREE.InstancedMesh | null {
  const count = map.decor.fenceGrassCount ?? 0;
  if (count === 0) return null;
  // Five blades fanning out from the root, 1 m tall before scaling (30 triangles).
  const blades: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 5; i++) {
    const h = 1 - i * 0.11, yaw = i * 2.4;
    const b = new THREE.ConeGeometry(0.022, h, 3, 1, true).translate(0, h / 2, 0);
    b.rotateZ(-0.1 - i * 0.07).rotateY(yaw).translate(Math.cos(yaw) * 0.06, 0, -Math.sin(yaw) * 0.06);
    blades.push(gradedColor(b, 0x24381f, 0x75803f, 1));
  }
  const geo = mergeGeometries(blades)!;
  const mesh = new THREE.InstancedMesh(geo, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true, side: THREE.DoubleSide }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  const tint = new THREE.Color();
  const b = map.bounds;
  let placed = 0;
  for (let attempt = 0; attempt < count * 30 && placed < count; attempt++) {
    // Within 2.2 m inside the boundary fence, denser towards it.
    const edge = Math.floor(rng() * 4), t = rng(), d = 0.2 + rng() ** 2 * 2;
    const x = edge === 0 ? b.minX + d : edge === 1 ? b.maxX - d : lerp(b.minX, b.maxX, t);
    const z = edge === 2 ? b.minZ + d : edge === 3 ? b.maxZ - d : lerp(b.minZ, b.maxZ, t);
    if (!ground.groundTops.some((g) => insideRect(g, x, z, -0.1))) continue;
    if (map.decor.corn.some((c) => insideRect(c, x, z, 0.2)) || ground.blockers.some((r) => insideRect(r, x, z, 0.05))) continue;
    if (map.decor.grassExclusions.some((g) => insideRect(g, x, z, 0.1))) continue;
    if (map.round.escapes.some((e) => insideRect(e.zone, x, z, 1))) continue;
    const h = rng() < 0.5 ? 0.2 + rng() * 0.15 : 0.5 + rng() * 0.25; // short or long (m)
    const k = 0.6 + h * 0.6;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(placed, m.compose(p.set(x, 0, z), q, sc.set(k, h, k)));
    mesh.setColorAt(placed, tint.setRGB(0.8 + rng() * 0.4, 0.8 + rng() * 0.4, 0.8 + rng() * 0.3));
    placed++;
  }
  mesh.count = placed;
  mesh.receiveShadow = true;
  mesh.name = "fenceGrass";
  mesh.computeBoundingSphere();
  return mesh;
}

/** Dead trees: bare trunks with a few crooked branches, mixed into the tree line (silhouettes against the sky). */
function buildDeadTrees(map: MapDefinition, rng: () => number): THREE.InstancedMesh | null {
  const { outer, inner } = map.decor.treeRing;
  const count = map.decor.deadTreeCount ?? 0;
  if (count === 0) return null;
  const parts: THREE.BufferGeometry[] = [colored(new THREE.CylinderGeometry(0.1, 0.22, 4.6, 5).translate(0, 2.3, 0), 0x2b231d)];
  const branch = (y: number, yaw: number, tilt: number, len: number) =>
    colored(new THREE.CylinderGeometry(0.03, 0.07, len, 4).translate(0, len / 2, 0).rotateZ(tilt).rotateY(yaw).translate(0, y, 0), 0x2b231d);
  parts.push(branch(2.6, 0.3, 0.9, 1.6), branch(3.1, 2.4, 0.8, 1.3), branch(3.6, 4.4, 0.7, 1.1), branch(2.1, 5.3, 1.1, 1.2), branch(4.1, 1.3, 0.5, 0.9));
  const mesh = new THREE.InstancedMesh(mergeGeometries(parts)!, new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true }), count);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), p = new THREE.Vector3();
  let placed = 0;
  for (let attempt = 0; attempt < count * 20 && placed < count; attempt++) {
    const x = lerp(outer.minX, outer.maxX, rng()), z = lerp(outer.minZ, outer.maxZ, rng());
    if (insideRect(inner, x, z)) continue;
    const k = 1.0 + rng() * 0.7;
    q.setFromAxisAngle(THREE.Object3D.DEFAULT_UP, rng() * Math.PI * 2);
    mesh.setMatrixAt(placed++, m.compose(p.set(x, 0, z), q, sc.set(k, k, k)));
  }
  mesh.count = placed;
  mesh.castShadow = true;
  mesh.name = "deadTrees";
  mesh.computeBoundingSphere();
  return mesh;
}
