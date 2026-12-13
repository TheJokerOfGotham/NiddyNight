import * as THREE from "three";

const DROPS = 2400;
const BOX = 34; // m around the camera
const HEIGHT = 18;

/**
 * Light rain (Milestone 7, Medium/High). One LineSegments mesh of streaks that
 * lives in a box around the camera; the fall is computed in the vertex shader
 * from a time uniform, so the CPU does nothing per drop per frame.
 *
 * Intensity is a deterministic function of the server tick (slow showers that
 * come and go), so every client has the same weather at the same moment
 * without any extra network state. It never hides players (thin, faint
 * streaks), and it fades out while the camera is under a roof, so it never
 * falls through ceilings.
 */
export class Rain {
  readonly mesh: THREE.LineSegments;
  private readonly uniforms = {
    time: { value: 0 },
    origin: { value: new THREE.Vector3() },
    intensity: { value: 0 },
    color: { value: new THREE.Color(0x8c9cc0) },
  };
  enabled = true;
  /** Fades between outdoors (1) and under a roof (0). */
  private outdoor = 1;

  constructor() {
    const pos = new Float32Array(DROPS * 2 * 3);
    const seed = new Float32Array(DROPS * 2 * 3);
    let s = 1234567;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < DROPS; i++) {
      const x = rnd(), z = rnd(), off = rnd();
      for (let k = 0; k < 2; k++) {
        const j = (i * 2 + k) * 3;
        pos[j] = 0; pos[j + 1] = k === 0 ? 0 : -0.55; pos[j + 2] = 0;
        seed[j] = x; seed[j + 1] = z; seed[j + 2] = off;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geo.setAttribute("seed", new THREE.BufferAttribute(seed, 3));
    const mat = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      transparent: true,
      depthWrite: false,
      fog: false,
      vertexShader: /* glsl */ `
        attribute vec3 seed;
        uniform float time; uniform vec3 origin; uniform float intensity;
        varying float vAlpha;
        void main() {
          // Each drop wraps inside a ${BOX} m box that follows the camera (world-locked, no swimming).
          float box = ${BOX.toFixed(1)}, h = ${HEIGHT.toFixed(1)};
          vec3 base = vec3(seed.x * box, 0.0, seed.y * box);
          vec3 o = origin - vec3(box * 0.5, 0.0, box * 0.5);
          vec3 p = vec3(o.x + mod(base.x - o.x, box), 0.0, o.z + mod(base.z - o.z, box));
          float fall = mod(seed.z * h - time * 14.0, h);
          p.y = origin.y - 4.0 + fall + position.y;
          p.x += position.y * 0.12; // slanted by the wind
          vAlpha = intensity * step(seed.z, intensity * 1.2) * 0.32;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 color; varying float vAlpha;
        void main() { gl_FragColor = vec4(color, vAlpha); }`,
    });
    this.mesh = new THREE.LineSegments(geo, mat);
    this.mesh.name = "rain";
    this.mesh.frustumCulled = false;
  }

  /**
   * `serverTick`: estimated current tick (the weather); `time`: seconds; `at`:
   * camera position; `underRoof`: whether something solid is overhead.
   */
  update(serverTick: number, time: number, dt: number, at: THREE.Vector3, underRoof: boolean): void {
    this.outdoor += ((underRoof ? 0 : 1) - this.outdoor) * Math.min(1, dt * 4);
    const i = this.enabled ? rainIntensity(serverTick) * this.outdoor : 0;
    this.uniforms.intensity.value = i;
    this.uniforms.time.value = time;
    this.uniforms.origin.value.copy(at);
    this.mesh.visible = i > 0.01;
    this.lastTick = serverTick;
  }

  /** For tests: the shared weather at the last update (before the indoor fade) and the indoor fade. */
  lastTick = 0;
  get state(): { rain: number; outdoor: number; shown: number } {
    return { rain: rainIntensity(this.lastTick), outdoor: this.outdoor, shown: this.uniforms.intensity.value };
  }
}

/** Showers that come and go (0..1), identical for every client at the same server tick. */
export function rainIntensity(tick: number): number {
  const t = tick / 60;
  const slow = Math.sin(t / 97) * 0.6 + Math.sin(t / 41 + 1.3) * 0.4;
  return Math.max(0, Math.min(1, (slow - 0.05) * 1.4));
}
