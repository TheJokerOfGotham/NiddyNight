import * as THREE from "three";
import { part } from "./figure.js";

/**
 * First-person hands for a downed survivor: two forearms and gloved hands at the
 * sides of the view, on the ground in front of you. They slide in as you go down
 * and, while you crawl, pull in turn (one reaches forward, lifted, while the other
 * drags back on the ground), in step with how fast you are actually moving.
 *
 * The group copies the camera's transform every frame (the camera itself is not
 * in the scene). Drawn over the world (in the nearest sliver of the depth range), like
 * any first-person view model, so they never clip into the ground or a wall at crawling height.
 * They are the survivor's own forearm and glove (CharacterRig): the player's jacket
 * colour for the sleeve, a darker cuff and the dark glove.
 */
export class CrawlHands {
  readonly group = new THREE.Group();
  private readonly arms: Array<{ pivot: THREE.Group; side: number }> = [];
  private readonly materials: THREE.MeshLambertMaterial[] = [];
  /** 0..1: slid in (down) or out of view. */
  private shown = 0;
  /** 0..1: how much of the crawl cycle plays (follows speed). */
  private crawl = 0;
  private phase = 0;
  private time = 0;
  private color = -1;

  constructor(scene: THREE.Scene) {
    const mat = (color: number, glow = color) => {
      const m = new THREE.MeshLambertMaterial({ color, vertexColors: true, emissive: new THREE.Color(glow).multiplyScalar(0.35) });
      this.materials.push(m);
      return m;
    };
    const sleeve = mat(0x7fc8ff), glove = mat(0xffffff, 0x2c2622);
    const add = (to: THREE.Group, pieces: THREE.Object3D[], m: THREE.Material) => {
      for (const o of pieces) {
        const mesh = o as THREE.Mesh;
        if (!mesh.geometry.getAttribute("color")) {
          // The stand-in boxes: plain white, so only the material colours them.
          mesh.geometry.setAttribute("color", new THREE.BufferAttribute(new Float32Array(mesh.geometry.getAttribute("position").count * 3).fill(m === glove ? 0.02 : 1), 3));
        }
        mesh.material = m;
        mesh.renderOrder = 999;
        mesh.frustumCulled = false;
        mesh.onBeforeRender = (r) => r.getContext().depthRange(0, 0.01);
        mesh.onAfterRender = (r) => r.getContext().depthRange(0, 1);
        to.add(mesh);
      }
    };
    const box = (w: number, h: number, d: number, y: number) => new THREE.Mesh(new THREE.BoxGeometry(w, h, d).translate(0, y, 0));
    for (const side of [-1, 1]) {
      // Camera space: x right, y up, the view looks down -z. The pivot is near the shoulder,
      // just out of view below and to the side; the forearm runs forward along the ground.
      const pivot = new THREE.Group(), arm = new THREE.Group(), mirror = side < 0;
      // The parts hang down with the palm inward: lay them forward, palm to the ground.
      arm.rotation.set(Math.PI / 2, side * (Math.PI / 2 - 0.25), 0);
      arm.position.z = -0.06;
      arm.scale.setScalar(1.2);
      add(arm, part("survivor.forearm", () => [box(0.09, 0.27, 0.09, -0.135), box(0.1, 0.04, 0.1, -0.255)], { mirror, tints: { fabric: new THREE.Color(1, 1, 1) } }), sleeve);
      const hand = new THREE.Group();
      hand.position.y = -0.28;
      add(hand, part("survivor.hand", () => [box(0.05, 0.11, 0.09, -0.05)], { mirror }), glove);
      arm.add(hand);
      pivot.add(arm);
      this.group.add(pivot);
      this.arms.push({ pivot, side });
    }
    this.group.visible = false;
    scene.add(this.group);
  }

  /** The sleeve takes the player's own colour (as their character's jacket). */
  setColor(color: number): void {
    if (color === this.color) return;
    this.color = color;
    const c = new THREE.Color(color);
    this.materials[0]!.color.copy(c);
    this.materials[0]!.emissive.copy(c).multiplyScalar(0.35);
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
    for (const m of this.materials) m.dispose();
  }
}
