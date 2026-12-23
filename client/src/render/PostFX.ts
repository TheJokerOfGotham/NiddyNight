import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { AmbientOcclusionPass } from "./ambientOcclusion.js";
import { GRADE_GLSL } from "./grade.js";

/**
 * A restrained post-processing chain (Milestone 7), chosen by quality:
 *  - none:  render straight to the screen; the materials do the colour grade (Low);
 *  - grade: one full-screen pass: smoothed edges (FXAA: this target has no samples), the colour
 *           grade (grade.ts) and a very subtle vignette (Medium);
 *  - bloom: soft contact shading at half size (ambientOcclusion.ts), a half-resolution bloom with a
 *           high threshold (only lamps and the moon glow), then the same grade (High).
 * No depth of field, no motion blur: nothing that hides the game.
 *
 * Applies to the whole image, so props, copies and decoys are affected
 * identically.
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tShade: { value: null as THREE.Texture | null },
    tDepth: { value: null as THREE.Texture | null },
    texel: { value: new THREE.Vector2(1, 1) },
    clip: { value: new THREE.Vector2(0.05, 400) },
    vignette: { value: 0.2 },
    /** How dark the darkest contact gets. */
    contact: { value: 0.5 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform vec2 texel; uniform float vignette;
    varying vec2 vUv;
    ${GRADE_GLSL}
    #ifdef SHADE
    uniform sampler2D tShade; uniform highp sampler2D tDepth; uniform vec2 clip; uniform float contact;
    // The four half-size pixels around this one, those at another distance left out.
    float shadeAt() {
      float z = clip.x * clip.y / (clip.y - textureLod(tDepth, vUv, 0.0).r * (clip.y - clip.x));
      vec2 size = vec2(textureSize(tShade, 0)), p = vUv * size - 0.5, b = floor(p), f = p - b;
      float s = 0.0, w = 0.0;
      for (int y = 0; y < 2; y++) for (int x = 0; x < 2; x++) {
        vec2 t = textureLod(tShade, (b + vec2(float(x), float(y)) + 0.5) / size, 0.0).rg;
        float k = (x == 0 ? 1.0 - f.x : f.x) * (y == 0 ? 1.0 - f.y : f.y) * max(0.0, 1.0 - abs(t.g - z) / (0.05 + 0.05 * z)) + 1e-5;
        s += (abs(t.g - z) > 0.5 + 0.1 * z ? 1.0 : t.r) * k; w += k;
      }
      return s / w;
    }
    #endif
    #ifdef SMOOTH_EDGES
    // Square root: close enough to how bright the eye finds it.
    float luma(vec2 uv) { return sqrt(dot(textureLod(tDiffuse, uv, 0.0).rgb, vec3(0.2126, 0.7152, 0.0722))); }
    vec3 picture() {
      vec3 c = textureLod(tDiffuse, vUv, 0.0).rgb;
      float m = sqrt(dot(c, vec3(0.2126, 0.7152, 0.0722)));
      float nw = luma(vUv + vec2(-0.5, 0.5) * texel), ne = luma(vUv + vec2(0.5, 0.5) * texel);
      float sw = luma(vUv + vec2(-0.5, -0.5) * texel), se = luma(vUv + vec2(0.5, -0.5) * texel);
      float lo = min(m, min(min(nw, ne), min(sw, se))), hi = max(m, max(max(nw, ne), max(sw, se)));
      if (hi - lo < max(0.03, hi * 0.12)) return c;
      vec2 along = vec2(sw + se - nw - ne, nw + sw - ne - se);
      float cut = 1.0 / (min(abs(along.x), abs(along.y)) + max((nw + ne + sw + se) * 0.03125, 0.0078125));
      along = clamp(along * cut, -8.0, 8.0) * texel;
      vec3 a = 0.5 * (textureLod(tDiffuse, vUv - along / 6.0, 0.0).rgb + textureLod(tDiffuse, vUv + along / 6.0, 0.0).rgb);
      vec3 b = a * 0.5 + 0.25 * (textureLod(tDiffuse, vUv - along * 0.5, 0.0).rgb + textureLod(tDiffuse, vUv + along * 0.5, 0.0).rgb);
      float l = sqrt(dot(b, vec3(0.2126, 0.7152, 0.0722)));
      return l < lo || l > hi ? a : b;
    }
    #else
    vec3 picture() { return textureLod(tDiffuse, vUv, 0.0).rgb; }
    #endif
    void main() {
      vec3 lin = max(picture(), 0.0);
      #ifdef SHADE
      // Lamps, fire and lit windows shine: nothing dims them.
      lin *= mix(1.0 - contact * (1.0 - shadeAt()), 1.0, smoothstep(0.25, 0.6, max(lin.r, max(lin.g, lin.b))));
      #endif
      // Output conversion (linear -> sRGB) folded into this pass: one full-screen pass instead of two.
      // Grade AFTER it: in linear space the same curve crushes every dark value to black.
      vec3 col = nightGrade(mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), lin)));
      vec2 d = vUv - 0.5;
      gl_FragColor = vec4(col * (1.0 - vignette * smoothstep(0.35, 0.85, length(d * vec2(1.15, 1.0)))), 1.0);
      // Half a step of noise: the night sky and the fog are too dark and smooth for 8 bits, and would show bands.
      gl_FragColor.rgb += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    }`,
};

export class PostFX {
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private grade: ShaderPass | null = null;
  private shade: AmbientOcclusionPass | null = null;
  private mode: "none" | "grade" | "bloom" = "none";
  private samples = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.PerspectiveCamera,
  ) {}

  setMode(mode: "none" | "grade" | "bloom", samples = 0): void {
    if (mode === this.mode && samples === this.samples && (mode === "none" || this.composer)) return;
    this.mode = mode;
    this.samples = samples;
    for (const p of this.composer?.passes ?? []) p.dispose();
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    this.grade = null;
    this.shade = null;
    if (mode === "none") return;
    const size = this.renderer.getSize(new THREE.Vector2());
    // HDR target. 4x MSAA on it cost 13-25 ms per frame on the reference integrated GPU (measured), so only
    // High asks for samples; Medium smooths its edges in the last pass.
    const ratio = this.renderer.getPixelRatio(), w = size.x * ratio, h = size.y * ratio;
    const bloom = mode === "bloom";
    const composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType, samples, ...(bloom ? { depthTexture: new THREE.DepthTexture(w, h, THREE.UnsignedIntType) } : {}),
    }));
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (bloom) {
      composer.addPass((this.shade = new AmbientOcclusionPass(this.camera)));
      // Half resolution, high threshold, small radius: only lamps and the moon glow, and close around them.
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.5, 0.35, 0.82);
      composer.addPass(this.bloom);
    }
    const grade = (this.grade = new ShaderPass(GradeShader));
    const material = grade.material as THREE.ShaderMaterial;
    if (this.shade) {
      material.defines.SHADE = 1;
      grade.uniforms.tShade!.value = this.shade.texture;
    }
    if (samples === 0) material.defines.SMOOTH_EDGES = 1;
    // It draws to the screen: the second buffer is never needed, nor allocated.
    grade.needsSwap = false;
    composer.addPass(grade);
    this.composer = composer;
    this.setSize(size.x, size.y);
  }

  get active(): string {
    return this.mode;
  }

  setSize(w: number, h: number): void {
    if (!this.composer) return;
    const ratio = this.renderer.getPixelRatio();
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(w, h);
    this.bloom?.setSize(w / 2, h / 2);
    this.grade?.uniforms.texel!.value.set(1 / (w * ratio), 1 / (h * ratio));
  }

  /** Builds the shaders of everything in the scene, seen or not, for the target it will be drawn to. */
  compile(): void {
    const before = this.renderer.getRenderTarget();
    this.renderer.setRenderTarget(this.composer?.readBuffer ?? null);
    this.renderer.compile(this.scene, this.camera);
    this.renderer.setRenderTarget(before);
  }

  render(): void {
    if (!this.composer) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    if (this.shade && this.grade) {
      this.grade.uniforms.tDepth!.value = this.composer.readBuffer.depthTexture;
      this.grade.uniforms.clip!.value.set(this.camera.near, this.camera.far);
    }
    this.composer.render();
  }
}
