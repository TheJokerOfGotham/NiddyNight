import * as THREE from "three";

/**
 * How shadow maps are read, for every material at once (patched shader chunks, like heightFog.ts).
 *
 * three.js scatters five samples over a disc turned by a per-pixel noise: soft, but grainy, and the grain
 * stands still on the screen while the picture moves under it. These filters have no noise: a tent
 * over the shadow map's texels, so edges are smooth and stay where they are.
 *
 *  - soft:    a 4 x 4 texel tent from four samples (Medium);
 *  - crisp:   the same for the farm, one hardware-filtered sample for what moves (Low);
 *  - contact: the same close to what casts the shadow, and an 8 x 8 tent further away from it: a post is
 *             sharp at its foot, a roof or a tree top throws a soft edge (High).
 *
 * The moon's shadow is read from two maps: the farm, drawn once, and what moves (ShadowRig.ts). The
 * second belongs to a light that shines nothing: it only lends its map.
 */
export type ShadowFilter = "crisp" | "soft" | "contact";

const ORIGINAL = { pars: THREE.ShaderChunk.shadowmap_pars_fragment, lights: THREE.ShaderChunk.lights_fragment_begin };

/** How far (shadow map depth, 0..1) something must be above a point to throw a soft shadow on it. Set by ShadowRig's depth range. */
const SOFT_FROM = 0.016;

const TENTS = /* glsl */ `
float tent4(sampler2DShadow map, vec2 size, vec3 at) {
  vec2 p = at.xy * size - 0.5, b = floor(p), f = p - b;
  vec2 xa = 2.0 - abs(vec2(-1.0, 1.0) - f.x), xb = 2.0 - abs(vec2(0.0, 2.0) - f.x), xw = xa + xb;
  vec2 ya = 2.0 - abs(vec2(-1.0, 1.0) - f.y), yb = 2.0 - abs(vec2(0.0, 2.0) - f.y), yw = ya + yb;
  vec2 x = (b.x + vec2(-0.5, 1.5) + xb / xw) / size.x, y = (b.y + vec2(-0.5, 1.5) + yb / yw) / size.y;
  return (yw.x * (xw.x * texture(map, vec3(x.x, y.x, at.z)) + xw.y * texture(map, vec3(x.y, y.x, at.z)))
        + yw.y * (xw.x * texture(map, vec3(x.x, y.y, at.z)) + xw.y * texture(map, vec3(x.y, y.y, at.z)))) / 16.0;
}`;
const WIDE = /* glsl */ `
float tent8(sampler2DShadow map, vec2 size, vec3 at) {
  vec2 p = at.xy * size - 0.5, b = floor(p), f = p - b;
  const vec4 A = vec4(-3.0, -1.0, 1.0, 3.0), B = vec4(-2.0, 0.0, 2.0, 4.0);
  vec4 xa = 4.0 - abs(A - f.x), xb = 4.0 - abs(B - f.x), xw = xa + xb;
  vec4 ya = 4.0 - abs(A - f.y), yb = 4.0 - abs(B - f.y), yw = ya + yb;
  vec4 x = (b.x + 0.5 + A + xb / xw) / size.x, y = (b.y + 0.5 + A + yb / yw) / size.y;
  float s = 0.0;
  for (int j = 0; j < 4; j++) s += yw[j] * dot(xw, vec4(
    texture(map, vec3(x.x, y[j], at.z)), texture(map, vec3(x.y, y[j], at.z)), texture(map, vec3(x.z, y[j], at.z)), texture(map, vec3(x.w, y[j], at.z))));
  return s / 256.0;
}`;

const READ: Record<ShadowFilter, string> = {
  crisp: `if (shadowRadius > 1.5) shadow = tent4(shadowMap, shadowMapSize, shadowCoord.xyz);
  else shadow = texture(shadowMap, shadowCoord.xyz);`,
  soft: "shadow = tent4(shadowMap, shadowMapSize, shadowCoord.xyz);",
  contact: `if (shadowRadius > 1.5) {
    // Nothing far above the point: near stays 1 and the tight filter decides alone.
    float far = tent8(shadowMap, shadowMapSize, vec3(shadowCoord.xy, shadowCoord.z - ${SOFT_FROM.toFixed(4)}));
    shadow = tent4(shadowMap, shadowMapSize, shadowCoord.xyz);
    if (far < 1.0) shadow = mix(shadow, tent8(shadowMap, shadowMapSize, shadowCoord.xyz), smoothstep(0.0, 0.3, 1.0 - far));
  } else shadow = tent4(shadowMap, shadowMapSize, shadowCoord.xyz);`,
};

/** A lamp's shadow: nine samples in a small square across the direction from the lamp. */
const LAMP = /* glsl */ `
shadow = 0.0;
for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
  vec3 direction = bd3D + (tangent * float(i) + bitangent * float(j)) * texelSize;
  vec3 a = abs(direction);
  shadow += texture(shadowMap, vec4(direction, depthA + depthB / max(max(a.x, a.y), a.z))) * float((2 - abs(i)) * (2 - abs(j)));
}
shadow /= 16.0;`;

/** three.js's own falloff (getPointLightInfo), from the squared distance: no roots, one power, and nothing at all out of reach. */
const LAMP_LIGHT = /* glsl */ `{
vec3 toLamp = pointLight.position - geometryPosition;
float away = dot( toLamp, toLamp ), share = pointLight.distance > 0.0 ? away / ( pointLight.distance * pointLight.distance ) : 0.0;
if ( share < 1.0 ) {
  directLight.direction = toLamp * inversesqrt( away );
  directLight.color = pointLight.color * ( pow2( 1.0 - share * share ) / max( pow( away, 0.5 * pointLight.decay ), 0.01 ) );
  directLight.visible = true;`;

const CHANGED = "three.js changed its light and shadow chunks: see render/shadowFilter.ts";
const DIRECT = "RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );";

/** Rewrites the first occurrence of each text. */
function edit(source: string, changes: Array<[string, (text: string) => string]>): string {
  for (const [text, by] of changes) {
    if (!source.includes(text)) throw new Error(CHANGED);
    source = source.replace(text, () => by(text));
  }
  return source;
}

/** Replaces the text from `from` up to and including the first `to` after it. */
function swap(source: string, from: string, to: string, by: string): string {
  const a = source.indexOf(from), b = a < 0 ? -1 : source.indexOf(to, a);
  if (b < 0) throw new Error(CHANGED);
  return source.slice(0, a) + by + source.slice(b + to.length);
}

/** Sets the chunks. Materials that exist have to be recompiled afterwards (heightFog.ts, recompile). */
export function setShadowFilter(kind: ShadowFilter): void {
  let pars = ORIGINAL.pars;
  pars = swap(pars, "float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;", ") * 0.2;", READ[kind]);
  pars = swap(pars, "float phi = interleavedGradientNoise( gl_FragCoord.xy ) * PI2;", "shadow *= 0.2;", LAMP);
  const at = pars.indexOf("float getShadow(");
  THREE.ShaderChunk.shadowmap_pars_fragment = pars.slice(0, at) + TENTS + (kind === "contact" ? WIDE : "") + "\n" + pars.slice(at);

  // The moon (light 0) is dimmed by both maps; the map-only light 1 is not evaluated at all. And what can't
  // change the picture isn't worked out: lamps out of reach of a pixel, moon shadows on faces turned away from it.
  const at0 = ORIGINAL.lights.indexOf("#if ( NUM_POINT_LIGHTS > 0 )"), at1 = ORIGINAL.lights.indexOf("#if ( NUM_SPOT_LIGHTS > 0 )"), at2 = ORIGINAL.lights.indexOf("#if ( NUM_DIR_LIGHTS > 0 )");
  if (at0 < 0 || at1 < at0 || at2 < at1) throw new Error(CHANGED);
  const point = edit(ORIGINAL.lights.slice(at0, at1), [
    ["getPointLightInfo( pointLight, geometryPosition, directLight );", () => LAMP_LIGHT],
    [DIRECT, (t) => `${t}\n} }`],
  ]);
  const moon = edit(ORIGINAL.lights.slice(at2), [
    ["for ( int i = 0; i < NUM_DIR_LIGHTS; i ++ ) {", (t) => `${t}\n#if !( NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 1 )\n`],
    ["( directLight.visible && receiveShadow )", () => "( receiveShadow && dot( geometryNormal, directLight.direction ) > 0.0 )"],
    [DIRECT, (t) => `#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2 && UNROLLED_LOOP_INDEX == 0
		if ( receiveShadow && directLight.color.b > 0.0 && dot( geometryNormal, directLight.direction ) > 0.0 ) directLight.color *= moverShadow();
		#endif
		${t}\n#endif\n`],
  ]);
  THREE.ShaderChunk.lights_fragment_begin = ORIGINAL.lights.slice(0, at0) + point + ORIGINAL.lights.slice(at1, at2) + moon;
  THREE.ShaderChunk.shadowmap_pars_fragment += /* glsl */ `
#if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS == 2
float moverShadow() {
  DirectionalLightShadow s = directionalLightShadows[ 1 ];
  // From the place in the farm's map: scale and shift, as ShadowRig hands them over.
  vec3 at = vec3((vDirectionalShadowCoord[ 0 ].xy - 0.5) * vec2(s.shadowNormalBias, s.shadowRadius) + 0.5, vDirectionalShadowCoord[ 0 ].z) + directionalLights[ 1 ].color;
  // The map covers the surroundings of the camera: shadows fade out before its border.
  vec2 e = abs(at.xy - 0.5) * 2.0;
  float fade = s.shadowIntensity * (1.0 - smoothstep(0.8, 0.98, max(e.x, e.y)));
  return fade <= 0.0 ? 1.0 : getShadow( directionalShadowMap[ 1 ], s.shadowMapSize, fade, s.shadowBias, 1.0, vec4( at, 1.0 ) );
}
#endif
`;
}
