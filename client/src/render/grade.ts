/**
 * The night's colour grade: cool shadows, warmer lights, a little contrast, a little less saturation, and
 * highlights that roll off instead of clipping. Written once, in display (sRGB) space, where contrast
 * behaves perceptually. Medium and High run it in the post-processing pass (PostFX.ts); Low has no such
 * pass, so its materials do it as they write the pixel (GRADE_LOW_GLSL, heightFog.ts). Every setting shows the same
 * night, and as dark as the others.
 *
 * The first part is linear, so it is one matrix. With l = luminance (0.2126, 0.7152, 0.0722):
 *   c1 = (mix(l, c, 0.9) - 0.45) * 1.05 + 0.45                    saturation, contrast
 *   c2 = c1 * (1.03, 1.0, 0.98) + (0.006, 0.01, 0.022) * (1 - l)  warmer lights, blue in the dark
 * Then:
 *   - contrast around 0.13, about as bright as the average of the picture, so its mean stays put. It fades to
 *     nothing towards black: what is dark keeps its detail;
 *   - what is cold gets a little colder and what a lamp lights a little warmer: the two are told apart by
 *     colour rather than by brightness;
 *   - above 0.7 it bends towards 1. Half of that is per channel, which lets a hot amber turn yellow like on film, half
 *     holds the hue: lamps, fire and lit ceilings keep their colour and have no flat white patch.
 */
export const GRADE_GLSL = /* glsl */ `
vec3 nightGrade(vec3 c) {
  c = max(mat3(vec3(0.99507, 0.02020, 0.01720), vec3(0.07306, 1.01294, 0.05786), vec3(0.00738, 0.00686, 0.93194)) * c + vec3(-0.01718, -0.01250, -0.00005), 0.0);
  c += 0.1 * c * (c - 0.13) / (c + 0.13);
  c *= mix(vec3(0.95, 0.995, 1.05), vec3(1.04, 1.0, 0.94), smoothstep(-0.1, 0.12, c.r - c.b));
  vec3 over = max(c - 0.7, 0.0), bent = c - over + over / (1.0 + over / 0.3);
  return mix(bent, c * (max(bent.r, max(bent.g, bent.b)) / max(max(c.r, max(c.g, c.b)), 0.001)), 0.5);
}
`;

/**
 * The same grade for Low, which runs it on every pixel it draws, hidden ones too: there the full one cost an
 * integrated GPU 15% of its frame. One matrix, fitted to nightGrade() on pictures of the farm (on average 0.25 of 255
 * levels apart, 1.4 at the 99th percentile), and a straight bend for what is brighter than a lit wall.
 * Change one and fit the other again.
 */
export const GRADE_LOW_GLSL = /* glsl */ `
vec3 nightGrade(vec3 c) {
  c = max(mat3(vec3(1.08704, 0.03014, -0.04431), vec3(0.05361, 1.05597, 0.06152), vec3(-0.02722, 0.00406, 1.07535)) * c + vec3(-0.02245, -0.01923, -0.00941), 0.0);
  return c - 0.5 * max(c - 0.7, 0.0);
}
`;
