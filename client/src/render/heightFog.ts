import * as THREE from "three";
import { GRADE_LOW_GLSL } from "./grade.js";
import { MIST_TILE, weather } from "./weather.js";
import { airGlsl } from "../world/Mist.js";

/**
 * What the air does to a pixel, for every material at once: three.js's shared shader chunks are patched,
 * so the map, props, copies, decoys, characters and plants all get exactly the same: nothing can be told
 * apart by how it fogs.
 *
 *  - Height fog (Medium/High): the scene's FogExp2, but thicker near the ground and thinner up high, so
 *    fog pools in the fields and roofs, trees and silos rise out of it as silhouettes.
 *  - Ground mist (with it): a shallow layer, knee-high at most, that drifts over open ground and stays out
 *    of buildings (Mist.ts). What it hides depends on how much of the layer lies between the eye and the pixel.
 *  - Inline grade (Low, which has no post-processing): the fog is mixed in linear light like on the other
 *    settings, then the colour grade is applied right where the pixel is written.
 *
 * The program cache does not know about chunks. That is fine as long as every preset has its own
 * number of point lights (it is part of the cache key); see QUALITY_PRESETS.
 */
const CHUNKS = ["fog_pars_vertex", "fog_vertex", "fog_pars_fragment", "fog_fragment", "colorspace_pars_fragment", "colorspace_fragment"] as const;
const ORIGINAL = Object.fromEntries(CHUNKS.map((c) => [c, THREE.ShaderChunk[c]])) as Record<(typeof CHUNKS)[number], string>;
const MIX = "gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );";

/** Ground boost (+60% fog at ground level), fading out over ~3 m; up high, 70% of the plain fog. */
const GROUND = 0.6, FALLOFF = 3.0, HIGH = 0.72;

/** The mist: how high its thickest patches reach (m), and how much of the view one metre of it takes. */
const MIST_TOP = 0.75, MIST_DENSITY = 0.3;

// The mist's uniforms reach every built-in material through three.js's own lists, of which each material takes a
// copy when it first compiles: the texture and the plain vector in them stay shared (weather.ts).
const FOGGED = ["basic", "lambert", "phong", "standard", "physical", "toon", "matcap", "points", "sprite", "dashed"] as const;

/** Moonlit from above: a little lighter than the haze behind it, or its patches would not show. */
const MIST_LIGHT = 1.4;

const MIST_GLSL = `
float mist = 0.0;
if (airMist.w > 0.0 && vAir.y < ${MIST_TOP.toFixed(2)}) {
  float open = textureLod(airMap, airAt(vAir.xz), 0.0).g;
  if (open > 0.0) {
    float n = textureLod(airMap, vAir.xz * ${(1 / MIST_TILE).toFixed(6)} + airMist.xy, 0.0).b;
    float depth = max(${MIST_TOP.toFixed(2)} * (0.25 + 0.75 * n) - vAir.y, 0.0), rise = cameraPosition.y - vAir.y;
    float path = distance(cameraPosition, vAir) * (rise > depth ? depth / rise : 1.0);
    float thick = smoothstep(0.42, 0.74, n) * smoothstep(-0.5, -0.1, vAir.y);
    mist = (1.0 - fogFactor) * airMist.w * open * (1.0 - exp(-path * ${MIST_DENSITY.toFixed(2)} * (0.08 + 1.5 * thick)));
  }
}`;

let height = false, inline = false, wettable = false;

/** `wetGround` needs the height fog: it reads the same texture. */
export function setAir(heightFog: boolean, inlineGrade: boolean, wetGround: boolean, scene: THREE.Scene): void {
  if (heightFog === height && inlineGrade === inline && wetGround === wettable) return;
  height = heightFog;
  inline = inlineGrade;
  wettable = wetGround;
  const chunk = { ...ORIGINAL };
  let mix: string = MIX;
  if (heightFog) {
    for (const name of FOGGED) Object.assign(THREE.ShaderLib[name]!.uniforms, { airMist: weather.air, airMap: weather.airMap });
    chunk.fog_pars_vertex += "\n#ifdef USE_FOG\nvarying vec3 vAir;\n#endif\n";
    // Back from the camera to the world: a rotation, so its transpose undoes it.
    chunk.fog_vertex += "\n#ifdef USE_FOG\nvAir = cameraPosition + mvPosition.xyz * mat3(viewMatrix);\n#endif\n";
    // WET_GROUND is for applyDetail().
    chunk.fog_pars_fragment += `\n#ifdef USE_FOG${wetGround ? "\n#define WET_GROUND" : ""}\nvarying vec3 vAir;\nuniform vec4 airMist;\nuniform sampler2D airMap;${airGlsl()}\n#endif\n`;
    mix = `fogFactor = clamp(fogFactor * mix(${HIGH.toFixed(3)}, ${(1 + GROUND).toFixed(3)}, exp(-max(vAir.y, 0.0) / ${FALLOFF.toFixed(3)})), 0.0, 1.0);${MIST_GLSL}\n${mix}`;
    mix += `\ngl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor * ${MIST_LIGHT.toFixed(2)}, mist );`;
  }
  if (inlineGrade) {
    chunk.colorspace_pars_fragment += GRADE_LOW_GLSL;
    const out = "gl_FragColor = linearToOutputTexel( gl_FragColor );\ngl_FragColor.rgb = nightGrade( gl_FragColor.rgb );";
    // A fogged material reaches its fog after this chunk: it leaves the conversion to that.
    chunk.colorspace_fragment = `#ifndef USE_FOG\n${out}\n#endif\n`;
    // The fog colour uniform arrives converted for the screen: use the linear one. (It never changes.)
    const f = scene.fog!.color;
    mix = `gl_FragColor.rgb = mix( gl_FragColor.rgb, vec3(${[f.r, f.g, f.b].map((v) => v.toFixed(6)).join(", ")}), fogFactor );\n${out}`;
  }
  chunk.fog_fragment = chunk.fog_fragment.replace(MIX, mix);
  Object.assign(THREE.ShaderChunk, chunk);
  recompile(scene);
}

/** Makes every material that exists pick up changed chunks. */
export function recompile(scene: THREE.Scene): void {
  scene.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) mat.needsUpdate = true;
  });
}
