/**
 * The modelled assets (docs/ASSET_PIPELINE.md) against the kits they replace: every GLB bundle is
 * valid, a prop's model fills the same space as its shapes (a player disguised as it must be as easy
 * or hard to see as its collision says), and triangle and file budgets hold.
 */
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import * as THREE from "three";
import { FARM_MAP, PROP_TYPES, type MapShape } from "@niddynight/shared";
import { SURFACES, SURFACE_TILE } from "../client/src/render/detailTextures.js";
import { buildMapView, buildShapesGeometry } from "../client/src/world/staticGeometry.js";
import { Faces, visible } from "./support/coplanar.js";
import { bundleModels } from "./support/glb.js";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const ROOT = "client/public/assets";
interface Info { bundle: string; min: number[]; max: number[]; tris: number }
const models = new Map<string, Info>();
const ATTRS = ["POSITION", "NORMAL", "COLOR_0", "_DETAILUV", "_DETAILLAYER"];

for (const dir of ["props", "environment", "characters"]) {
  if (!existsSync(`${ROOT}/${dir}`)) continue;
  for (const f of readdirSync(`${ROOT}/${dir}`).filter((n) => n.endsWith(".glb"))) {
    const path = `${dir}/${f}`;
    const buf = readFileSync(`${ROOT}/${path}`);
    const json = JSON.parse(buf.subarray(20, 20 + buf.readUInt32LE(12)).toString("utf8"));
    if (!String(json.asset.generator).includes("niddy.py")) continue; // the two older kit exports
    const kb = statSync(`${ROOT}/${path}`).size / 1024;
    let complete = buf.readUInt32LE(0) === 0x46546c67 && buf.readUInt32LE(8) === buf.length;
    let dup = "";
    for (const n of json.nodes) {
      const prim = json.meshes[n.mesh].primitives[0];
      complete &&= ATTRS.every((a) => prim.attributes[a] !== undefined);
      if (models.has(n.name)) dup = n.name;
      const p = json.accessors[prim.attributes.POSITION];
      models.set(n.name, { bundle: path, min: p.min, max: p.max, tris: json.accessors[prim.indices].count / 3 });
    }
    check(`${path}: complete, unique names, under 2.5 MB`, complete && !dup && kb < 2560, `${json.nodes.length} models, ${kb.toFixed(0)} KB${dup ? `, duplicate ${dup}` : ""}`);
    check(`${path}: source .blend exists`, existsSync(`blender/source/${path.replace(".glb", ".blend")}`));
  }
}

/** Largest overshoot and largest shortfall (m) of a model against the shapes it replaces. */
const compare = (m: Info, scale: number, shapes: readonly MapShape[], yaw = 0, pos: readonly number[] = [0, 0, 0]) => {
  const g = buildShapesGeometry(shapes);
  g.applyMatrix4(new THREE.Matrix4().makeRotationY(-yaw).multiply(new THREE.Matrix4().makeTranslation(-pos[0]!, -pos[1]!, -pos[2]!)));
  g.computeBoundingBox();
  const { min, max } = g.boundingBox!;
  let over = 0, short = 0;
  for (let k = 0; k < 3; k++) {
    for (const d of [m.max[k]! * scale - max.getComponent(k), min.getComponent(k) - m.min[k]! * scale]) { over = Math.max(over, d); short = Math.max(short, -d); }
  }
  return { over, short };
};

// ---- props
const PROP_TRIS = { small: 500, medium: 800, large: 1000 } as const;
const missing: string[] = [], misfit: string[] = [], heavy: string[] = [];
for (const t of PROP_TYPES) {
  const pieces: Array<[string, readonly MapShape[]]> = [[t.id, t.shapes], ...t.parts.map((p): [string, readonly MapShape[]] => [`${t.id}.${p.id}`, p.shapes])];
  let tris = 0;
  for (const [name, shapes] of pieces) {
    const m = models.get(name);
    if (!m) { missing.push(name); continue; }
    tris += m.tris;
    const { over, short } = compare(m, 1, shapes);
    if (over > 0.02 || short > 0.04) misfit.push(`${name} +${over.toFixed(3)}/-${short.toFixed(3)}`);
  }
  if (tris > PROP_TRIS[t.size]) heavy.push(`${t.id} ${tris}`);
}
check("every prop type and part has a model", missing.length === 0, missing.join(", "));
check("prop models fill the space of their collision shapes (+2 / -4 cm)", misfit.length === 0, misfit.join(", "));
check("prop triangle budgets", heavy.length === 0, heavy.join(", "));

// ---- furniture and fixtures in the map
const placed = new Map<string, MapShape[]>();
for (const s of FARM_MAP.shapes) if (s.skin) {
  const key = `${s.skin.model}|${s.skin.pos.join()}|${s.skin.yaw}`;
  placed.set(key, [...(placed.get(key) ?? []), s]);
}
const noModel = new Set<string>(), bad = new Set<string>();
let fixtureTris = 0;
for (const [key, shapes] of placed) {
  const skin = shapes[0]!.skin!, m = models.get(skin.model);
  if (!m) { noModel.add(skin.model); continue; }
  fixtureTris += m.tris;
  const { over, short } = compare(m, skin.scale, shapes, skin.yaw, skin.pos);
  if (over > 0.08 || short > 0.08) bad.add(`${key.split("|")[0]} +${over.toFixed(3)}/-${short.toFixed(3)}`);
}
check("every skinned kit in the map has a model", noModel.size === 0, [...noModel].join(", "));
check("fixture models fit their collision shapes (8 cm)", bad.size === 0, [...bad].join(", "));
check("placed fixtures stay under 90k triangles", fixtureTris < 90_000, `${placed.size} placed, ${fixtureTris} triangles`);

// ---- no flickering: two surfaces that look different must not share a plane where they can be seen
/** Older models that still do, to be fixed at their source. Take a name off when it is clean; never add one. */
const FLICKER = new Set(["tractor", "tractor_old", "truck_body", "station_water_pump", "station_fuel_pump", "station_press", "station_generator", "station_auger",
  "prison_cage", "gate_frame", "gate_leaf", "water_tower", "outhouse", "coop_hut", "broken_cart", "horse.head"]);
const geometry = new Map<string, THREE.BufferGeometry>();
const flicker: string[] = [];
for (const path of new Set([...models.values()].map((m) => m.bundle))) for (const [name, g] of bundleModels(`${ROOT}/${path}`)) {
  geometry.set(name, g);
  if (FLICKER.has(name)) continue;
  const faces = new Faces().add(g), clashes = visible(faces.clashes(0.0004, 0.0001), faces);
  if (clashes.length) flicker.push(`${name} ${clashes.length} at ${clashes[0]!.at.map((v) => v.toFixed(3)).join()}`);
}
check("no model has two surfaces in one plane", flicker.length === 0, flicker.join("; "));
{
  // The whole map as drawn (the plainest level: the others only cut the same faces finer), those models left out.
  const shapes = FARM_MAP.shapes.map((s) => (s.skin && FLICKER.has(s.skin.model) ? { ...s, visible: false } : s));
  const view = buildMapView({ ...FARM_MAP, shapes }, (name) => geometry.get(name) ?? null, "coarse");
  const faces = new Faces();
  for (const g of [...view.chunks, view.emissive, ...view.groups.values()]) faces.add(g);
  const clashes = visible(faces.clashes(0.0004, 0.0008), faces), area = clashes.reduce((t, c) => t + c.area, 0);
  const worst = clashes.sort((a, b) => b.area - a.area)[0];
  // A few square centimetres remain inside walls, where the pieces of the map meet.
  check("the map has no two surfaces in one plane", area < 0.2 && (worst?.area ?? 0) < 0.02, `${(area * 1e4).toFixed(0)} cm² in ${clashes.length} places${worst ? `, largest ${(worst.area * 1e4).toFixed(0)} at ${worst.at.map((v) => v.toFixed(2)).join()}` : ""}`);
}

// ---- the Blender side uses the same surfaces
const py = readFileSync("blender/scripts/niddy.py", "utf8");
const list = [.../SURFACES = \[([^\]]*)\]/.exec(py)![1]!.matchAll(/"(\w+)"/g)].map((m) => m[1]);
const tiles = Object.fromEntries([.../TILE = dict\(([^)]*)\)/.exec(py)![1]!.matchAll(/(\w+)=([\d.]+)/g)].map((m) => [m[1], Number(m[2])]));
check("niddy.py surfaces match detailTextures.ts", list.join() === SURFACES.join() && SURFACES.every((s) => tiles[s] === SURFACE_TILE[s]));

process.exit(failures ? 1 : 0);
