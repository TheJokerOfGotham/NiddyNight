import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";

/**
 * Lazy GLB loading with caching, reference counting, a timeout and a
 * procedural fallback (Milestone 7 asset pipeline). Files live under
 * /assets/<category>/ (client/public/assets, served as-is, never bundled) and
 * are produced by `npm run assets` from our own procedural kits, so each has
 * an in-code twin: if a file is missing, corrupt or slow, the fallback is used
 * and the game looks the same. See docs/ASSETS.md for every asset's origin.
 */
export interface LoadedAsset {
  object: THREE.Object3D;
  /** True when it came from the file; false when the fallback was used. */
  fromFile: boolean;
}

export class AssetLoader {
  private readonly loader = new GLTFLoader();
  private readonly cache = new Map<string, Promise<THREE.Object3D | null>>();
  private readonly refs = new Map<string, number>();
  readonly stats = { requested: 0, loaded: 0, failed: 0, fallbacks: 0 };

  constructor(private readonly base = "/assets/", private readonly timeoutMs = 8000) {}

  /**
   * Loads `path` (e.g. "environment/windpump.glb"), or builds `fallback()` if
   * that fails. Every call returns its own clone; geometry is shared.
   */
  async load(path: string, fallback: () => THREE.Object3D): Promise<LoadedAsset> {
    this.stats.requested++;
    this.refs.set(path, (this.refs.get(path) ?? 0) + 1);
    let p = this.cache.get(path);
    if (!p) {
      p = this.fetch(path);
      this.cache.set(path, p);
    }
    const scene = await p;
    if (scene) return { object: scene.clone(true), fromFile: true };
    this.stats.fallbacks++;
    return { object: fallback(), fromFile: false };
  }

  /** Releases one reference; the last one disposes the cached GPU resources. */
  release(path: string): void {
    const n = (this.refs.get(path) ?? 0) - 1;
    if (n > 0) {
      this.refs.set(path, n);
      return;
    }
    this.refs.delete(path);
    const p = this.cache.get(path);
    this.cache.delete(path);
    void p?.then((scene) => scene?.traverse((o) => {
      const mesh = o as THREE.Mesh;
      mesh.geometry?.dispose();
      const m = mesh.material as THREE.Material | THREE.Material[] | undefined;
      if (m) for (const mat of Array.isArray(m) ? m : [m]) mat.dispose();
    }));
  }

  private fetch(path: string): Promise<THREE.Object3D | null> {
    const url = this.base + path;
    return new Promise<THREE.Object3D | null>((resolve) => {
      const timer = window.setTimeout(() => { this.stats.failed++; resolve(null); }, this.timeoutMs);
      this.loader.load(
        url,
        (gltf) => { window.clearTimeout(timer); this.stats.loaded++; resolve(gltf.scene); },
        undefined,
        (err) => { window.clearTimeout(timer); this.stats.failed++; console.warn(`[assets] ${url} failed, using the procedural fallback`, err); resolve(null); },
      );
    });
  }
}
