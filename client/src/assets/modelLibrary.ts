import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * The game's modelled assets (docs/ASSET_PIPELINE.md): GLB bundles made in Blender by blender/scripts,
 * one named node per model, loaded once before the scene is built. Every consumer has a fallback in
 * code (the shape kits), so a bundle that is missing or slow never stops the game.
 *
 * Models carry the attributes of the shared map material (colour, detailUv, detailLayer), so they are
 * merged into the map mesh or the prop batch and cost no draw calls or materials of their own.
 */
const BUNDLES = [
  "props/props-house.glb", "props/props-yard.glb",
  "environment/interior.glb", "environment/machinery.glb", "environment/nature.glb", "environment/buildings.glb",
  "characters/cow.glb", "characters/horse.glb", "characters/dog.glb", "characters/survivor.glb", "characters/hunter.glb",
];
/** Give up on a bundle after this long without a single byte: a slow line gets its time, a dead one doesn't hold the game up. */
const STALLED_MS = 8000;

const models = new Map<string, THREE.BufferGeometry>();

/** A body modelled as one skin (blender/scripts/flesh.py; drawn by render/flesh.ts). Shared: don't change it. */
export interface SkinModel {
  bones: string[];
  index: THREE.BufferAttribute;
  position: THREE.BufferAttribute;
  normal: THREE.BufferAttribute;
  color: THREE.BufferAttribute;
  /** Pattern, tint slot, 0, gloss. */
  surf: THREE.BufferAttribute;
  bone: THREE.BufferAttribute;
  weight: THREE.BufferAttribute;
}
const skins = new Map<string, SkinModel>();

export function skinModel(name: string): SkinModel | null {
  return skins.get(name) ?? null;
}

/** Loads every bundle. Never rejects. */
export async function loadModels(base = "/assets/"): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all(BUNDLES.map(async (path) => {
    try {
      const gltf = await loader.parseAsync(await download(base + path), "");
      gltf.scene.traverse((o) => {
        // The loader strips dots from names ("wheelbarrow.wheel") and keeps the original in userData.
        if (!(o as THREE.Mesh).isMesh) return;
        const name = (o.userData.name as string | undefined) ?? o.name, g = (o as THREE.Mesh).geometry, bones = o.userData.bones as string[] | undefined;
        if (!bones) { models.set(name, normalise(g)); return; }
        const a = (k: string) => g.getAttribute(k) as THREE.BufferAttribute;
        skins.set(name, { bones, index: g.index!, position: a("position"), normal: a("normal"), color: a("color"), surf: a("_surf"), bone: a("_bone"), weight: a("_weight") });
      });
    } catch (err) {
      console.warn(`[models] ${path} not loaded, using the shapes in code`, err);
    }
  }));
}

/** Production builds gzip the bundles (vite.config.ts). Hosts don't agree on whether to unpack such a file on the way, so its first bytes decide. */
async function download(url: string): Promise<ArrayBuffer> {
  const abort = new AbortController();
  let timer = 0;
  const alive = () => { clearTimeout(timer); timer = window.setTimeout(() => abort.abort(new Error("stalled")), STALLED_MS); };
  alive();
  try {
    const res = await fetch(url, { signal: abort.signal });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const chunks: Uint8Array<ArrayBuffer>[] = [];
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value as Uint8Array<ArrayBuffer>);
      alive();
    }
    const file = new Blob(chunks), head = new Uint8Array(await file.slice(0, 2).arrayBuffer());
    if (head[0] !== 0x1f || head[1] !== 0x8b) return await file.arrayBuffer();
    return await new Response(file.stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer();
  } finally {
    clearTimeout(timer);
  }
}

/** A model's geometry by name: non-indexed; position, normal, color, detailUv, detailLayer. Shared: clone before changing it. */
export function modelGeometry(name: string): THREE.BufferGeometry | null {
  return models.get(name) ?? null;
}

/** Same layout as Builder.toGeometry(): plain floats, no index, the names the shader uses. */
function normalise(source: THREE.BufferGeometry): THREE.BufferGeometry {
  const g = source.index ? source.toNonIndexed() : source;
  const out = new THREE.BufferGeometry();
  const copy = (from: string, to: string, size: number) => {
    const a = g.getAttribute(from);
    const data = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) data[i * size + k] = a.getComponent(i, k);
    out.setAttribute(to, new THREE.BufferAttribute(data, size));
  };
  copy("position", "position", 3);
  copy("normal", "normal", 3);
  copy("color", "color", 3);
  copy("_detailuv", "detailUv", 2);
  copy("_detaillayer", "detailLayer", 1);
  out.computeBoundingSphere();
  out.computeBoundingBox();
  return out;
}
