import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

/**
 * A restrained post-processing chain (Milestone 7), chosen by quality:
 *  - none:  render straight to the screen (Low);
 *  - grade: one full-screen pass of colour grading (cool shadows, slightly
 *           warmer highlights, a little contrast) and a very subtle vignette;
 *  - bloom: a half-resolution bloom with a high threshold (only windows,
 *           lamps and the moon glow), then the same grade.
 * No depth of field, no motion blur: nothing that hides the game.
 *
 * Applies to the whole image, so props, copies and decoys are affected
 * identically.
 */
const GradeShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    lift: { value: new THREE.Vector3(0.006, 0.01, 0.022) },
    gain: { value: new THREE.Vector3(1.03, 1.0, 0.98) },
    contrast: { value: 1.05 },
    saturation: { value: 0.9 },
    vignette: { value: 0.2 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform vec3 lift; uniform vec3 gain; uniform float contrast; uniform float saturation; uniform float vignette;
    varying vec2 vUv;
    void main() {
      vec4 c = texture2D(tDiffuse, vUv);
      // Output conversion (linear -> sRGB) folded into this pass: one full-screen pass instead of two.
      vec3 lin = max(c.rgb, 0.0);
      vec3 col = mix(lin * 12.92, 1.055 * pow(lin, vec3(1.0 / 2.4)) - 0.055, step(vec3(0.0031308), lin));
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, saturation);
      col = (col - 0.45) * contrast + 0.45;
      col = col * gain + lift * (1.0 - l);
      vec2 d = vUv - 0.5;
      col *= 1.0 - vignette * smoothstep(0.35, 0.85, length(d * vec2(1.15, 1.0)));
      // Half a step of noise: the night sky and the fog are too dark and smooth for 8 bits, and would show bands.
      col += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
      gl_FragColor = vec4(max(col, 0.0), c.a);
    }`,
};

export class PostFX {
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private mode: "none" | "grade" | "bloom" = "none";
  private samples = 0;

  constructor(
    private readonly renderer: THREE.WebGLRenderer,
    private readonly scene: THREE.Scene,
    private readonly camera: THREE.Camera,
  ) {}

  setMode(mode: "none" | "grade" | "bloom", samples = 0): void {
    if (mode === this.mode && samples === this.samples && (mode === "none" || this.composer)) return;
    this.mode = mode;
    this.samples = samples;
    this.composer?.dispose();
    this.composer = null;
    this.bloom = null;
    if (mode === "none") return;
    const size = this.renderer.getSize(new THREE.Vector2());
    // HDR target. 4x MSAA on it cost 13-25 ms per frame on the reference integrated GPU (measured), so only
    // High asks for samples; Medium has no edge antialiasing.
    const ratio = this.renderer.getPixelRatio();
    const composer = new EffectComposer(this.renderer, new THREE.WebGLRenderTarget(size.x * ratio, size.y * ratio, { type: THREE.HalfFloatType, samples }));
    composer.addPass(new RenderPass(this.scene, this.camera));
    if (mode === "bloom") {
      // Half resolution, high threshold: only genuinely bright things glow.
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.55, 0.6, 0.82);
      composer.addPass(this.bloom);
    }
    // Grade AFTER the output conversion, in display (sRGB) space, where contrast behaves perceptually
    // (in linear space the same curve crushes every dark value to black). One pass does both.
    composer.addPass(new ShaderPass(GradeShader));
    composer.setPixelRatio(this.renderer.getPixelRatio());
    composer.setSize(size.x, size.y);
    this.composer = composer;
  }

  get active(): string {
    return this.mode;
  }

  setSize(w: number, h: number): void {
    this.composer?.setPixelRatio(this.renderer.getPixelRatio());
    this.composer?.setSize(w, h);
    this.bloom?.setSize(w / 2, h / 2);
  }

  render(): void {
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
  }
}
