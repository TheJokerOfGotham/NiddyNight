/**
 * The night's colour grade: cool shadows, slightly warmer lights, a little contrast, a little less
 * saturation. Written once, in display (sRGB) space, where contrast behaves perceptually. Medium and High
 * run it in the post-processing pass (PostFX.ts); Low has no such pass, so its materials do it as they
 * write the pixel (heightFog.ts). Every setting shows the same night, and as dark as the others.
 *
 * All of it is linear, so it is one matrix. With l = luminance (0.2126, 0.7152, 0.0722):
 *   c1 = (mix(l, c, 0.9) - 0.45) * 1.05 + 0.45                    saturation, contrast
 *   c2 = c1 * (1.03, 1.0, 0.98) + (0.006, 0.01, 0.022) * (1 - l)  warmer lights, blue in the dark
 */
export const GRADE_GLSL = /* glsl */ `
vec3 nightGrade(vec3 c) {
  c = mat3(vec3(0.99507, 0.02020, 0.01720), vec3(0.07306, 1.01294, 0.05786), vec3(0.00738, 0.00686, 0.93194)) * c + vec3(-0.01718, -0.01250, -0.00005);
  // Half a step of noise: the night sky and the fog are too dark and smooth for 8 bits, and would show bands.
  return max(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 0.0);
}
`;
