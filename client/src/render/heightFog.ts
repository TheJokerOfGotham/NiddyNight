import * as THREE from "three";

/**
 * Height fog (Milestone 7, Medium/High quality): the scene's FogExp2, but
 * thicker near the ground and thinner up high, so fog pools in the fields and
 * roofs, trees and silos rise out of it as silhouettes.
 *
 * Implemented by patching three.js's shared fog shader chunks, so EVERY
 * material that uses fog (map, props, copies, decoys, characters, vegetation)
 * gets exactly the same fog: nothing can be told apart by how it fogs. The
 * world height comes from the view-space position the fog already uses.
 */
const ORIGINAL = {
  pars_vertex: THREE.ShaderChunk.fog_pars_vertex,
  vertex: THREE.ShaderChunk.fog_vertex,
  pars_fragment: THREE.ShaderChunk.fog_pars_fragment,
  fragment: THREE.ShaderChunk.fog_fragment,
};

/** Ground boost (+60% fog at ground level), fading out over ~3 m; up high, 70% of the plain fog. */
const GROUND = 0.6, FALLOFF = 3.0, HIGH = 0.72;

let enabled = false;

export function setHeightFog(on: boolean, scene?: THREE.Scene): void {
  if (on === enabled) return;
  enabled = on;
  if (on) {
    THREE.ShaderChunk.fog_pars_vertex = ORIGINAL.pars_vertex + "\n#ifdef USE_FOG\nvarying float vFogWorldY;\n#endif\n";
    THREE.ShaderChunk.fog_vertex = ORIGINAL.vertex + "\n#ifdef USE_FOG\nvFogWorldY = (inverse(viewMatrix) * mvPosition).y;\n#endif\n";
    THREE.ShaderChunk.fog_pars_fragment = ORIGINAL.pars_fragment + "\n#ifdef USE_FOG\nvarying float vFogWorldY;\n#endif\n";
    THREE.ShaderChunk.fog_fragment = ORIGINAL.fragment.replace(
      "gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );",
      `fogFactor = clamp(fogFactor * mix(${HIGH.toFixed(3)}, ${(1 + GROUND).toFixed(3)}, exp(-max(vFogWorldY, 0.0) / ${FALLOFF.toFixed(3)})), 0.0, 1.0);
	gl_FragColor.rgb = mix( gl_FragColor.rgb, fogColor, fogFactor );`,
    );
  } else {
    THREE.ShaderChunk.fog_pars_vertex = ORIGINAL.pars_vertex;
    THREE.ShaderChunk.fog_vertex = ORIGINAL.vertex;
    THREE.ShaderChunk.fog_pars_fragment = ORIGINAL.pars_fragment;
    THREE.ShaderChunk.fog_fragment = ORIGINAL.fragment;
  }
  // Recompile everything that already exists.
  scene?.traverse((o) => {
    const m = (o as THREE.Mesh).material as THREE.Material | THREE.Material[] | undefined;
    if (!m) return;
    for (const mat of Array.isArray(m) ? m : [m]) mat.needsUpdate = true;
  });
}

export function heightFogEnabled(): boolean {
  return enabled;
}
