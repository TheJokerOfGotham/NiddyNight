import * as THREE from "three";
import { bodyPiece, fleshMaterial } from "../render/flesh.js";

/**
 * First-person hands for a downed survivor: two forearms and hands at the
 * sides of the view, on the ground in front of you. They slide in as you go down
 * and, while you crawl, pull in turn (one reaches forward, lifted, while the other
 * drags back on the ground), in step with how fast you are actually moving.
 *
 * The group copies the camera's transform every frame (the camera itself is not
 * in the scene). Drawn over the world (in the nearest sliver of the depth range), like
 * any first-person view model, so they never clip into the ground or a wall at crawling height.
 * They are the survivor's own (CharacterRig): bare forearms and leather gloves.
 */
export class CrawlHands {
  readonly group = new THREE.Group();
  private readonly arms: Array<{ pivot: THREE.Group; side: number }> = [];
  private readonly material = fleshMaterial(undefined, undefined, 0.3);
  /** 0..1: slid in (down) or out of view. */
  private shown = 0;
  /** 0..1: how much of the crawl cycle plays (follows speed). */
  private crawl = 0;
  private phase = 0;
  private time = 0;

  constructor(scene: THREE.Scene) {
    for (const side of [-1, 1]) {
      // Camera space: x right, y up, the view looks down -z. The pivot is near the shoulder,
      // just out of view below and to the side; the forearm runs forward along the ground.
      const pivot = new THREE.Group(), arm = new THREE.Group();
      // The arm hangs with the palm inward: lay it forward, palm to the ground.
      arm.rotation.set(Math.PI / 2, side * (Math.PI / 2 - 0.25), 0);
      arm.position.z = -0.06;
      arm.scale.setScalar(1.2);
      const s = side < 0 ? "l" : "r", mesh = bodyPiece("survivor", [`elbow.${s}`, `hand.${s}`], [side * 0.26, 1.06, 0], this.material)
        ?? new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.38, 0.09).translate(0, -0.19, 0), new THREE.MeshLambertMaterial({ color: 0xb08a6e }));
      mesh.renderOrder = 999;
      mesh.frustumCulled = false;
      mesh.onBeforeRender = (r) => r.getContext().depthRange(0, 0.01);
      mesh.onAfterRender = (r) => r.getContext().depthRange(0, 1);
      arm.add(mesh);
      pivot.add(arm);
      this.group.add(pivot);
      this.arms.push({ pivot, side });
    }
    this.group.visible = false;
    scene.add(this.group);
  }

  /**
   * `down`: we are downed and in first person; `speed`: horizontal m/s;
   * `crawlSpeed`: full crawl speed (the cycle's pace at full speed).
   */
  update(dt: number, camera: THREE.Camera, down: boolean, speed: number, crawlSpeed: number): void {
    this.shown = Math.min(1, Math.max(0, this.shown + (down ? dt / 0.9 : -dt / 0.35)));
    this.group.visible = this.shown > 0.01;
    if (!this.group.visible) return;
    this.time += dt;
    const moving = Math.min(1, speed / Math.max(0.01, crawlSpeed));
    this.crawl += (moving - this.crawl) * Math.min(1, dt * 6);
    // One reach per arm every ~0.6 m crawled.
    this.phase += dt * (speed / 0.6) * Math.PI;
    this.group.position.copy(camera.position);
    this.group.quaternion.copy(camera.quaternion);
    const ease = this.shown * this.shown * (3 - 2 * this.shown);
    const breathe = Math.sin(this.time * 2.1) * 0.006;
    for (const { pivot, side } of this.arms) {
      const p = this.phase + (side > 0 ? Math.PI : 0);
      const reach = Math.sin(p) * this.crawl;
      const lift = Math.max(0, Math.cos(p)) * this.crawl;
      pivot.position.set(side * (0.4 - 0.04 * reach), -0.24 - 0.3 * (1 - ease) + 0.04 * lift + breathe, -0.12 - 0.12 * reach);
      // Angled a little in toward the middle and down, the wrist rising as the hand reaches.
      pivot.rotation.set(-0.2 + 0.12 * lift, side * 0.14, side * -0.15);
    }
  }

  dispose(): void {
    this.group.removeFromParent();
    this.group.traverse((o) => { if ((o as THREE.Mesh).isMesh) (o as THREE.Mesh).geometry.dispose(); });
    this.material.dispose();
  }
}
