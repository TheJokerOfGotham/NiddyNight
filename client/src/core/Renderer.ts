import * as THREE from "three";
import { clientConfig } from "./config.js";

/**
 * Owns the WebGL renderer, scene and camera, and keeps them sized to the window.
 * Gameplay code never touches the canvas size directly.
 */
export class Renderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.PerspectiveCamera;

  constructor(container: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    // Cap DPR: 3x phones/retina would quadruple fill cost for little visible gain.
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.id = "game-canvas";
    container.appendChild(this.renderer.domElement);

    // near 0.05 m avoids clipping into walls at the capsule radius; far covers the map + sky.
    this.camera = new THREE.PerspectiveCamera(clientConfig.fov, 1, 0.05, 400);

    this.resize();
    window.addEventListener("resize", this.resize);
  }

  get canvas(): HTMLCanvasElement {
    return this.renderer.domElement;
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  private readonly resize = (): void => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  };
}
