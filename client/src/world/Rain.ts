import * as THREE from "three";
import { rainIntensity, weather } from "../render/weather.js";
import { airGlsl } from "./Mist.js";

/** At most this many streaks and splashes; the quality setting draws the first part of each (quality.ts). */
const DROPS = 2400, SPLASHES = 700;
const BOX = 34; // m around the camera
const HEIGHT = 18;
const SPLASH_BOX = 20;

/**
 * Light rain (Milestone 7): one instanced draw of streaks in a box around the camera and one of splashes
 * on whatever is highest below them. Both are computed in the vertex shader from a time uniform, so
 * the CPU does nothing per drop per frame.
 *
 * A drop ends at the roof above its spot (Mist.ts), so from a porch or a barn door it is seen falling
 * outside and never inside. The streaks are thin and faint: they never hide players.
 */
export class Rain {
  readonly mesh: THREE.Mesh;
  readonly splashes: THREE.Points;
  private readonly uniforms = {
    time: { value: 0 },
    origin: { value: new THREE.Vector3() },
    intensity: { value: 0 },
    flash: weather.flash,
    airMap: weather.airMap,
    /** Pixels of the picture. */
    size: { value: new THREE.Vector2(1, 1) },
  };
  enabled = true;
  private drops: THREE.InstancedBufferGeometry;

  constructor() {
    let s = 1234567;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const seeds = (n: number) => Float32Array.from({ length: n * 4 }, rnd);
    const common = /* glsl */ `
        attribute vec4 seed;
        uniform float time; uniform vec3 origin; uniform float intensity; uniform sampler2D airMap; uniform vec2 size;
        ${airGlsl()}
        const vec4 NOWHERE = vec4(2.0, 2.0, 2.0, 1.0);
        /** Wrapped into a box that follows the camera, but fixed in the world (no swimming). */
        vec2 around(vec2 p, float box) { vec2 o = origin.xz - box * 0.5; return o + mod(p - o, box); }`;

    const geo = (this.drops = new THREE.InstancedBufferGeometry());
    // x: side of the streak; y: 0 at its foot, 1 at its tail.
    geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0]), 3));
    geo.setIndex([0, 1, 2, 0, 2, 3]);
    geo.setAttribute("seed", new THREE.InstancedBufferAttribute(seeds(DROPS), 4));
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide,
      vertexShader: /* glsl */ `${common}
        varying float vAlpha; varying vec2 vAt;
        void main() {
          float far = seed.w; // also how long, fast and bright it is: big drops are few
          float big = far * far;
          vec3 p = vec3(around(seed.xy * ${BOX.toFixed(1)}, ${BOX.toFixed(1)}), 0.0).xzy;
          p.y = origin.y - 4.0 + mod(seed.z * ${HEIGHT.toFixed(1)} - time * (11.0 + 5.0 * big), ${HEIGHT.toFixed(1)});
          vAt = position.xy;
          vAlpha = intensity * step(fract(seed.w * 7.31), intensity * 1.2) * (0.3 + 0.5 * big);
          if (vAlpha <= 0.0 || p.y < roofAt(textureLod(airMap, airAt(p.xz), 0.0).r)) { gl_Position = NOWHERE; return; }
          vec3 tail = p + vec3(0.12, 1.0, 0.06) * (0.3 + 0.55 * big); // slanted by the wind
          vec4 a = projectionMatrix * viewMatrix * vec4(p, 1.0), b = projectionMatrix * viewMatrix * vec4(tail, 1.0);
          if (a.w < 0.3 || b.w < 0.3) { gl_Position = NOWHERE; return; }
          vec2 along = (b.xy / b.w - a.xy / a.w) * size;
          vec2 side = normalize(vec2(-along.y, along.x) + vec2(1e-4, 0.0));
          gl_Position = position.y > 0.5 ? b : a;
          // 7 mm wide, but never thinner than a pixel: fainter instead, so distant rain doesn't flicker.
          float wide = 0.007 * projectionMatrix[1][1] * size.y * 0.5 / gl_Position.w;
          float drawn = clamp(wide, 1.3, 4.0);
          vAlpha *= min(1.0, 0.55 + 0.45 * wide / drawn) * smoothstep(1.2, 3.5, gl_Position.w) * 0.62;
          gl_Position.xy += side * position.x * drawn / size * gl_Position.w;
        }`,
      fragmentShader: /* glsl */ `
        uniform float flash; varying float vAlpha; varying vec2 vAt;
        void main() {
          float body = smoothstep(0.0, 0.18, vAt.y) * (1.0 - smoothstep(0.3, 1.0, vAt.y)) * (1.0 - vAt.x * vAt.x * 0.7);
          gl_FragColor = vec4(vec3(0.42, 0.49, 0.64) * (1.0 + flash * 0.6), vAlpha * body);
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.name = "rain";
    this.mesh.frustumCulled = false;

    const dots = new THREE.BufferGeometry();
    dots.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SPLASHES * 3), 3));
    dots.setAttribute("seed", new THREE.BufferAttribute(seeds(SPLASHES), 4));
    this.splashes = new THREE.Points(dots, new THREE.ShaderMaterial({
      uniforms: this.uniforms, transparent: true, depthWrite: false, fog: false,
      vertexShader: /* glsl */ `${common}
        varying float vAlpha; varying float vAge;
        void main() {
          // Each one falls again somewhere else, a little over twice a second, and is gone half of the time.
          float beat = time * (1.9 + seed.w * 0.6) + seed.z * 10.0;
          vAge = fract(beat) * 2.0;
          vec2 spot = fract(seed.xy + floor(beat) * vec2(0.7548777, 0.5698403)) * ${SPLASH_BOX.toFixed(1)};
          vec3 p = vec3(around(spot, ${SPLASH_BOX.toFixed(1)}), 0.0).xzy;
          p.y = roofAt(textureLod(airMap, airAt(p.xz), 0.0).r) + 0.05;
          gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
          float near = 1.0 - smoothstep(4.0, ${(SPLASH_BOX / 2).toFixed(1)}, distance(p, origin));
          vAlpha = near * intensity * (1.0 - vAge) * 0.5;
          if (vAge >= 1.0 || vAlpha <= 0.0 || fract(seed.w * 7.31) > intensity * 1.4) { gl_Position = NOWHERE; return; }
          gl_PointSize = clamp((0.06 + 0.06 * seed.w) * projectionMatrix[1][1] * size.y * 0.5 / gl_Position.w, 2.0, 48.0);
          gl_Position.z -= 0.0006 * gl_Position.w; // in front of the ground it lies on
        }`,
      fragmentShader: /* glsl */ `
        uniform float flash; varying float vAlpha; varying float vAge;
        void main() {
          vec2 p = gl_PointCoord * 2.0 - 1.0;
          // A soft spurt that shoots up and spreads, and a faint ring on the ground around it.
          float y = 0.5 - p.y, high = 1.3 * sqrt(vAge) + 0.1;
          float spurt = (1.0 - smoothstep(0.05, 0.16 + 0.3 * vAge, abs(p.x) - 0.25 * vAge * max(y, 0.0))) * smoothstep(-0.12, 0.05, y) * (1.0 - smoothstep(high * 0.3, high, y));
          float ring = 1.0 - smoothstep(0.0, 0.3, abs(length(vec2(p.x, y * 2.8)) - (0.2 + 0.5 * vAge)));
          float a = max(ring * 0.35, spurt * (1.0 - 0.5 * vAge)) * vAlpha;
          if (a < 0.01) discard;
          gl_FragColor = vec4(vec3(0.42, 0.49, 0.64) * (1.0 + flash * 0.6), a);
          #include <colorspace_fragment>
        }`,
    }));
    this.splashes.name = "rain-splashes";
    this.splashes.frustumCulled = false;
    this.mesh.onBeforeRender = (renderer) => {
      const target = renderer.getRenderTarget();
      if (target) this.uniforms.size.value.set(target.width, target.height);
      else renderer.getDrawingBufferSize(this.uniforms.size.value);
    };
  }

  /** How much of it a quality setting draws. */
  setAmount(drops: number, splashes: number): void {
    this.drops.instanceCount = Math.min(DROPS, drops);
    this.splashes.geometry.setDrawRange(0, Math.min(SPLASHES, splashes));
  }

  /** `serverTick`: estimated current tick (the weather); `time`: seconds; `at`: camera position; `underRoof`: something solid is overhead. */
  update(serverTick: number, time: number, at: THREE.Vector3, underRoof: boolean): void {
    const i = this.enabled ? rainIntensity(serverTick) : 0;
    this.uniforms.intensity.value = i;
    this.uniforms.time.value = time;
    this.uniforms.origin.value.copy(at);
    this.mesh.visible = i > 0.01;
    this.splashes.visible = this.mesh.visible && this.splashes.geometry.drawRange.count > 0;
    this.lastTick = serverTick;
    this.underRoof = underRoof;
  }

  /** For tests: the shared weather at the last update, whether the camera is outdoors, and what is drawn. */
  private lastTick = 0;
  private underRoof = false;
  get state(): { rain: number; outdoor: number; shown: number } {
    return { rain: rainIntensity(this.lastTick), outdoor: this.underRoof ? 0 : 1, shown: this.uniforms.intensity.value };
  }
}
