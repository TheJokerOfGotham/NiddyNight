import * as THREE from "three";
import { BALANCE } from "@niddynight/shared";

const SCAN_SECONDS = 1.1;
const WAVE_SECONDS = 0.45;

/**
 * Visuals for the hunter's abilities, all pre-built and reused (one hunter):
 *  - scan pulse: a translucent sphere expanding to the scan radius around the hunter;
 *  - slam danger ring: the real radius on the ground, filling during the wind-up
 *    (everyone sees it; that's the chance to get away);
 *  - slam shockwave: a bright ring racing outward on impact.
 * Three meshes, hidden when idle; nothing allocated per frame.
 */
export class AbilityFx {
  readonly group = new THREE.Group();
  private readonly sphere: THREE.Mesh;
  private readonly danger: THREE.Mesh;
  private readonly dangerFill: THREE.Mesh;
  private readonly wave: THREE.Mesh;
  private scanT = Infinity;
  private waveT = Infinity;

  constructor() {
    this.sphere = new THREE.Mesh(
      new THREE.SphereGeometry(1, 20, 12),
      new THREE.MeshBasicMaterial({ color: 0x9fd4ff, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide }),
    );
    this.sphere.name = "scan-pulse";
    const r = BALANCE.abilities.slam.radius;
    this.danger = new THREE.Mesh(
      new THREE.RingGeometry(r - 0.12, r, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3b28, transparent: true, opacity: 0.8, depthWrite: false }),
    );
    this.danger.name = "slam-danger";
    this.dangerFill = new THREE.Mesh(
      new THREE.CircleGeometry(r, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xff3b28, transparent: true, opacity: 0.18, depthWrite: false }),
    );
    this.wave = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe0b0, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.wave.name = "slam-wave";
    for (const m of [this.sphere, this.danger, this.dangerFill, this.wave]) {
      m.visible = false;
      m.renderOrder = 2;
      this.group.add(m);
    }
  }

  scan(x: number, y: number, z: number): void {
    this.sphere.position.set(x, y, z);
    this.scanT = 0;
  }

  /** Wind-up in progress (progress 0..1) at the hunter's feet, or null when not winding up. */
  windup(at: { x: number; y: number; z: number } | null, progress: number): void {
    const show = at !== null;
    this.danger.visible = this.dangerFill.visible = show;
    if (!at) return;
    this.danger.position.set(at.x, at.y + 0.04, at.z);
    this.dangerFill.position.set(at.x, at.y + 0.03, at.z);
    this.dangerFill.scale.setScalar(Math.max(0.05, progress));
    (this.danger.material as THREE.MeshBasicMaterial).opacity = 0.5 + 0.4 * Math.abs(Math.sin(progress * 12));
  }

  impact(x: number, y: number, z: number): void {
    this.wave.position.set(x, y + 0.05, z);
    this.waveT = 0;
  }

  update(dt: number): void {
    if (this.scanT < SCAN_SECONDS) {
      this.scanT += dt;
      const k = Math.min(1, this.scanT / SCAN_SECONDS);
      this.sphere.visible = k < 1;
      this.sphere.scale.setScalar(0.5 + k * BALANCE.abilities.scan.radius);
      (this.sphere.material as THREE.MeshBasicMaterial).opacity = 0.22 * (1 - k);
    } else this.sphere.visible = false;
    if (this.waveT < WAVE_SECONDS) {
      this.waveT += dt;
      const k = Math.min(1, this.waveT / WAVE_SECONDS);
      this.wave.visible = k < 1;
      this.wave.scale.setScalar(0.3 + k * BALANCE.abilities.slam.radius);
      (this.wave.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    } else this.wave.visible = false;
  }

  get scanVisible(): boolean {
    return this.sphere.visible;
  }

  get dangerVisible(): boolean {
    return this.danger.visible;
  }
}
