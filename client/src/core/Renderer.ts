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
  /** The settings changed: build every shader before the next picture, not when something first comes into view. */
  private cold = true;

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

  /** Pixel ratio and post-processing from the quality preset. */
  applyQuality(q: QualitySettings): void {
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.pixelRatio));
    // Far past the fog on purpose: trees and roofs in full fog still stand out against the sky, and a nearer plane saves next to nothing from the ground.
    this.camera.far = 400 * q.viewDistance;
    this.camera.updateProjectionMatrix();
    this.resize();
    this.post.setMode(q.post, q.msaa);
    this.cold = true;
  }

  render(): void {
    if (this.cold) {
      this.cold = false;
      this.post.compile();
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
