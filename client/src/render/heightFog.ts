import * as THREE from "three";
import { GRADE_GLSL } from "./grade.js";

/**
 * What the air does to a pixel, for every material at once: three.js's shared shader chunks are patched,
 * so the map, props, copies, decoys, characters and plants all get exactly the same: nothing can be told
 * apart by how it fogs.
 *
 *  - Height fog (Medium/High): the scene's FogExp2, but thicker near the ground and thinner up high, so
 *    fog pools in the fields and roofs, trees and silos rise out of it as silhouettes.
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

let height = false, inline = false;

export function setAir(heightFog: boolean, inlineGrade: boolean, scene: THREE.Scene): void {
  if (heightFog === height && inlineGrade === inline) return;
  height = heightFog;
  inline = inlineGrade;
  const chunk = { ...ORIGINAL };
  let mix: string = MIX;
  if (heightFog) {
    chunk.fog_pars_vertex += "\n#ifdef USE_FOG\nvarying float vFogWorldY;\n#endif\n";
    chunk.fog_vertex += "\n#ifdef USE_FOG\nvFogWorldY = (inverse(viewMatrix) * mvPosition).y;\n#endif\n";
    chunk.fog_pars_fragment += "\n#ifdef USE_FOG\nvarying float vFogWorldY;\n#endif\n";
    mix = `fogFactor = clamp(fogFactor * mix(${HIGH.toFixed(3)}, ${(1 + GROUND).toFixed(3)}, exp(-max(vFogWorldY, 0.0) / ${FALLOFF.toFixed(3)})), 0.0, 1.0);\n${mix}`;
  }
  if (inlineGrade) {
    chunk.colorspace_pars_fragment += GRADE_GLSL;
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
