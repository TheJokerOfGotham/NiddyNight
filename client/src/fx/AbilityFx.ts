import * as THREE from "three";
import { BALANCE, PLAYER_CENTER_HEIGHT } from "@niddynight/shared";

const SCAN_SECONDS = 1.1;
/** The slam's wave races out to its full reach, then hangs there a moment while it fades (so the reach can be read). */
const WAVE_SPREAD_SECONDS = 0.15;
const WAVE_SECONDS = 0.45;
/** Radius of the circle where the slam's sphere (centred on the hunter's body) meets the ground. */
const GROUND_RADIUS = Math.sqrt(BALANCE.abilities.slam.radius ** 2 - PLAYER_CENTER_HEIGHT ** 2);

/**
 * Visuals for the hunter's abilities, all pre-built and reused (one hunter):
 *  - scan pulse: a translucent sphere expanding to the scan radius around the hunter;
 *  - slam shockwave: a bright sphere and ground ring racing outward to the real radius
 *    the moment the hunter slams (there is no warning before it).
 * A few meshes, hidden when idle; nothing allocated per frame.
 */
export class AbilityFx {
  readonly group = new THREE.Group();
  private readonly sphere: THREE.Mesh;
  private readonly wave: THREE.Mesh;
  private readonly waveSphere: THREE.Mesh;
  private scanT = Infinity;
  private waveT = Infinity;

  constructor() {
    const ball = new THREE.SphereGeometry(1, 20, 12);
    const bubble = (name: string, color: number, opacity: number) => {
      const m = new THREE.Mesh(ball, new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide }));
      m.name = name;
      return m;
    };
    this.sphere = bubble("scan-pulse", 0x9fd4ff, 0);
    this.waveSphere = bubble("slam-wave-sphere", 0xffe0b0, 0);
    this.wave = new THREE.Mesh(
      new THREE.RingGeometry(0.85, 1, 48).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0xffe0b0, transparent: true, opacity: 0, depthWrite: false }),
    );
    this.wave.name = "slam-wave";
    for (const m of [this.sphere, this.wave, this.waveSphere]) {
      m.visible = false;
      m.renderOrder = 2;
      this.group.add(m);
    }
  }

  scan(x: number, y: number, z: number): void {
    this.sphere.position.set(x, y, z);
    this.scanT = 0;
  }

  /** The slam's shockwave, from the hunter's feet. */
  impact(x: number, y: number, z: number): void {
    this.wave.position.set(x, y + 0.05, z);
    this.waveSphere.position.set(x, y + PLAYER_CENTER_HEIGHT, z);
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
      const out = Math.min(1, this.waveT / WAVE_SPREAD_SECONDS);
      this.wave.visible = this.waveSphere.visible = k < 1;
      this.wave.scale.setScalar(0.3 + out * (GROUND_RADIUS - 0.3));
      this.waveSphere.scale.setScalar(0.3 + out * (BALANCE.abilities.slam.radius - 0.3));
      (this.waveSphere.material as THREE.MeshBasicMaterial).opacity = 0.25 * (1 - k);
      (this.wave.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
    } else this.wave.visible = this.waveSphere.visible = false;
  }

  get scanVisible(): boolean {
    return this.sphere.visible;
  }

  get waveVisible(): boolean {
    return this.wave.visible;
  }
}
