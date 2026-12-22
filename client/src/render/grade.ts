/**
 * The night's colour grade: cool shadows, slightly warmer lights, a little contrast, a little less
 * saturation. Written once, in display (sRGB) space, where contrast behaves perceptually. Medium and High
 * run it in the post-processing pass (PostFX.ts); Low has no such pass, so its materials do it as they
 * write the pixel (heightFog.ts). Every setting shows the same night, and as dark as the others.
 */
export const GRADE_GLSL = /* glsl */ `
vec3 nightGrade(vec3 c) {
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = mix(vec3(l), c, 0.9);
  c = (c - 0.45) * 1.05 + 0.45;
  c = c * vec3(1.03, 1.0, 0.98) + vec3(0.006, 0.01, 0.022) * (1.0 - l);
  // Half a step of noise: the night sky and the fog are too dark and smooth for 8 bits, and would show bands.
  return max(c + (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0, 0.0);
}
`;
