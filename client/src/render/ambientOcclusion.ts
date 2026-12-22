import * as THREE from "three";
import { FullScreenQuad, Pass } from "three/examples/jsm/postprocessing/Pass.js";

const VERTEX = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 1.0, 1.0); }`;

/** Distance in front of the camera (m) from the depth buffer. */
const DEPTH = /* glsl */ `
uniform highp sampler2D tDepth; uniform vec2 clip;
float viewZ(float d) { return clip.x * clip.y / (clip.y - d * (clip.y - clip.x)); }`;

/**
 * Soft contact shading for what the shading baked into the map can't know (High): props, copies, people
 * and doors where they stand. Worked out at half size from the depth of the finished picture, then
 * smoothed without crossing edges; the grade pass (PostFX.ts) lays it over the picture. It looks at
 * shapes only, so it treats a prop, its copy and a decoy alike. Weak on purpose: the farm keeps its light.
 */
export class AmbientOcclusionPass extends Pass {
  private readonly raw = target();
  private readonly smooth = target();
  private readonly shade = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { tDepth: { value: null }, clip: { value: new THREE.Vector2() }, view: { value: new THREE.Vector2() }, texel: { value: new THREE.Vector2() } },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `${DEPTH}
      uniform vec2 view; uniform vec2 texel; varying vec2 vUv;
      const float RADIUS = 0.45; const int SAMPLES = 12;
      vec3 at(vec2 uv) { float z = viewZ(textureLod(tDepth, uv, 0.0).r); return vec3((uv * 2.0 - 1.0) * view * z, -z); }
      void main() {
        float d = textureLod(tDepth, vUv, 0.0).r;
        float z = viewZ(d);
        gl_FragColor = vec4(1.0, z, 0.0, 1.0);
        if (z > 45.0) return;
        vec3 p = at(vUv);
        // The flatter side of each pair: normals don't bend round an edge.
        vec3 l = p - at(vUv - vec2(texel.x, 0.0)), r = at(vUv + vec2(texel.x, 0.0)) - p;
        vec3 b = p - at(vUv - vec2(0.0, texel.y)), t = at(vUv + vec2(0.0, texel.y)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
        float turn = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
        vec2 reach = min(vec2(RADIUS / z) / view * 0.5, vec2(0.09, 0.16));
        float sum = 0.0;
        for (int i = 0; i < SAMPLES; i++) {
          float k = (float(i) + 0.5) / float(SAMPLES), a = float(i) * 2.3999632 + turn;
          vec3 v = at(vUv + vec2(cos(a), sin(a)) * reach * k) - p;
          float q = dot(v, v);
          // Things well in front of the surface don't touch it.
          sum += max(dot(v, n) - 0.012 - 0.002 * z, 0.0) / (sqrt(q) + 0.03) * max(1.0 - q / (RADIUS * RADIUS), 0.0);
        }
        float ao = clamp(1.0 - 2.6 * sum / float(SAMPLES), 0.0, 1.0);
        gl_FragColor.r = mix(ao, 1.0, smoothstep(20.0, 45.0, z));
      }`,
  });
  private readonly blur = new THREE.ShaderMaterial({
    depthTest: false, depthWrite: false,
    uniforms: { tRaw: { value: this.raw.texture }, texel: this.shade.uniforms.texel! },
    vertexShader: VERTEX,
    fragmentShader: /* glsl */ `
      uniform sampler2D tRaw; uniform vec2 texel; varying vec2 vUv;
      void main() {
        vec2 c = textureLod(tRaw, vUv, 0.0).rg;
        float s = 0.0, w = 0.0;
        for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
          vec2 t = textureLod(tRaw, vUv + vec2(float(x), float(y)) * texel, 0.0).rg;
          float k = max(0.0, 1.0 - abs(t.g - c.g) / (0.04 + 0.03 * c.g)) * (3.0 - 0.5 * float(abs(x) + abs(y)));
          s += t.r * k; w += k;
        }
        gl_FragColor = vec4(s / w, c.g, 0.0, 1.0);
      }`,
  });
  private readonly quad = new FullScreenQuad();

  constructor(private readonly camera: THREE.PerspectiveCamera) {
    super();
    this.needsSwap = false;
  }

  /** Red: light that gets there (0..1). Green: distance, to tell edges apart. */
  get texture(): THREE.Texture {
    return this.smooth.texture;
  }

  override setSize(w: number, h: number): void {
    w = Math.max(1, Math.ceil(w / 2));
    h = Math.max(1, Math.ceil(h / 2));
    this.raw.setSize(w, h);
    this.smooth.setSize(w, h);
    this.shade.uniforms.texel!.value.set(1 / w, 1 / h);
  }

  override render(renderer: THREE.WebGLRenderer, _write: THREE.WebGLRenderTarget, read: THREE.WebGLRenderTarget): void {
    const u = this.shade.uniforms, c = this.camera, t = Math.tan((c.fov * Math.PI) / 360) / c.zoom;
    u.tDepth!.value = read.depthTexture;
    u.clip!.value.set(c.near, c.far);
    u.view!.value.set(t * c.aspect, t);
    this.pass(renderer, this.shade, this.raw);
    this.pass(renderer, this.blur, this.smooth);
  }

  private pass(renderer: THREE.WebGLRenderer, material: THREE.Material, to: THREE.WebGLRenderTarget): void {
    this.quad.material = material;
    renderer.setRenderTarget(to);
    this.quad.render(renderer);
  }

  override dispose(): void {
    this.raw.dispose();
    this.smooth.dispose();
    this.shade.dispose();
    this.blur.dispose();
    this.quad.dispose();
  }
}

function target(): THREE.WebGLRenderTarget {
  return new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, format: THREE.RGFormat, depthBuffer: false, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
}
