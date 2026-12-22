import * as THREE from "three";
import { clientConfig } from "./config.js";
import { PostFX } from "../render/PostFX.js";
import type { QualitySettings } from "./quality.js";

/**
 * Owns the WebGL renderer, scene and camera, and keeps them sized to the window.
 * Gameplay code never touches the canvas size directly.
 */
export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;
  readonly post: PostFX;
  /** Real-time shadow refresh rate (Hz); 0 = the static shadow map only. */
  private shadowHz = 0;
  private lastShadow = 0;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    // Cap DPR at 1.5: high-DPI screens would otherwise multiply fill cost
    // (the dominant cost with point lights) for little visible gain.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap; // PCFSoft was removed in r18x
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.id = "game-canvas";
    // Several passes per frame with post-processing: count draw calls for the whole frame.
    this.renderer.info.autoReset = false;
    container.appendChild(this.renderer.domElement);

    // near 0.05 m avoids clipping into walls at the capsule radius; far covers the map + sky.
    this.camera = new THREE.PerspectiveCamera(clientConfig.fov, 1, 0.05, 400);
    this.post = new PostFX(this.renderer, this.scene, this.camera);

    this.resize();
    window.addEventListener("resize", this.resize);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  /** Pixel ratio, post-processing and shadow refresh from the quality preset. */
  applyQuality(q: QualitySettings): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    this.shadowHz = q.dynamicShadows === "none" ? 0 : q.shadowHz;
    this.camera.far = 400 * q.viewDistance;
    this.camera.updateProjectionMatrix();
    this.resize();
    this.post.setMode(q.post, q.msaa);
    this.renderer.shadowMap.needsUpdate = true;
  }

  render(): void {
    // Real-time shadows are refreshed at a fixed rate, not every frame (cost on integrated GPUs).
    if (this.shadowHz > 0) {
      const now = performance.now();
      if (now - this.lastShadow >= 1000 / this.shadowHz) {
        this.lastShadow = now;
        this.renderer.shadowMap.needsUpdate = true;
      }
    }
    this.renderer.info.reset();
    this.post.render();
  }

  private readonly resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.post?.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };
}
