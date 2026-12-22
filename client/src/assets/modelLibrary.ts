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
  "characters/animals.glb", "characters/people.glb",
];
const TIMEOUT_MS = 8000;

const models = new Map<string, THREE.BufferGeometry>();

/** Loads every bundle. Never rejects. */
export async function loadModels(base = "/assets/"): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all(BUNDLES.map(async (path) => {
    let timer = 0;
    try {
      const late = new Promise<never>((_, reject) => { timer = window.setTimeout(() => reject(new Error("timed out")), TIMEOUT_MS); });
      const gltf = await Promise.race([loader.loadAsync(base + path), late]);
      gltf.scene.traverse((o) => {
        // The loader strips dots from names ("wheelbarrow.wheel") and keeps the original in userData.
        if ((o as THREE.Mesh).isMesh) models.set((o.userData.name as string | undefined) ?? o.name, normalise((o as THREE.Mesh).geometry));
      });
    } catch (err) {
      console.warn(`[models] ${path} not loaded, using the shapes in code`, err);
    } finally {
      window.clearTimeout(timer);
    }
  }));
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
