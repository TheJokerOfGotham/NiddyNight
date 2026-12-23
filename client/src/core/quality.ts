/**
 * Graphics quality (Milestone 7). Three presets; the choice is remembered per
 * browser (localStorage, guarded) and can be changed live from the pause menu.
 * Every value here is something the renderer reads; nothing affects gameplay,
 * networking or what is visible to whom.
 *
 * Disguise rule: no setting may render a player's copy differently from an
 * original prop. All props share one material and one batch at every level.
 */
import type { ShadowFilter } from "../render/shadowFilter.js";

export type QualityLevel = "low" | "medium" | "high";

export interface QualitySettings {
  level: QualityLevel;
  /** Max device pixel ratio. */
  pixelRatio: number;
  /** Moon shadow map size (the farm's own shadows, drawn once, at every level). */
  shadowMapSize: number;
  /** How shadow edges are drawn (shadowFilter.ts): cheapest, soft, or sharp at the foot and softer further away. */
  shadowFilter: ShadowFilter;
  /** Shadow map size for what moves near the camera. Characters and animals are in it at every level (ShadowRig). */
  moverShadowSize: number;
  /** Real-time shadows of props and vehicles: "all", or "none" (a soft blob under everything that moves). */
  dynamicShadows: "none" | "characters" | "all";
  /** Lamps nearest to the camera that throw shadows of furniture and props. */
  lampShadows: number;
  /** Camera far plane / fog distance scale. */
  viewDistance: number;
  /** Fog: plain exponential, or height fog that hugs the ground. */
  heightFog: boolean;
  /** Rain streaks and splashes around the camera (Rain.ts). It rains at every level; ground mist comes with the height fog. */
  rainDrops: number;
  rainSplashes: number;
  /** Rain darkens the ground and gives it a sheen. */
  wetGround: boolean;
  /** Fraction of the full grass / weeds / tree instances drawn. */
  vegetation: number;
  /** Share of what lies on the ground (stones, leaves, twigs) that is drawn. */
  clutter: number;
  /** Share of the short turf between the tufts of grass that is drawn, close to the camera only; 0: none, nor the low blades round the tufts. */
  turf: number;
  /** What lies on the ground is not drawn beyond 60% of this distance (m), short turf not beyond a quarter of it. */
  grassDistance: number;
  /** Post-processing: none (the materials grade themselves, see grade.ts), colour grade + vignette + smoothed edges,
   *  or ambient occlusion + bloom + grade + vignette. */
  post: "none" | "grade" | "bloom";
  /** Samples per pixel of the post-processing target (0: no edge antialiasing). Costly on integrated GPUs; see PostFX. */
  msaa: number;
  /** How finely contact shading is baked into the map mesh (bake.ts): the same shading, followed with fewer vertices, and square edges on Low. */
  mapDetail: "coarse" | "medium" | "fine";
  /** Detail texture layer size (px) and anisotropy. */
  textureSize: number;
  anisotropy: number;
  /**
   * Milestone 8: props beyond this distance (m, by size class) are not drawn;
   * by then they are hidden in fog anyway. The rule only looks at the prop's
   * type and distance, so an original, a player's copy and a decoy of the same
   * type at the same spot are always both drawn or both culled.
   */
  propDistance: { small: number; medium: number; large: number };
  /**
   * Milestone 8: real point lights in the scene (a pool given to the map lights that
   * can light what's in view, nearest first; see LightView). Each costs on every lit pixel.
   * Keep the number different at every level: it tells the levels' shaders apart (heightFog.ts).
   */
  pointLights: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualitySettings> = {
  low: {
    level: "low", pixelRatio: 1, shadowMapSize: 2048, shadowFilter: "light", moverShadowSize: 1024, dynamicShadows: "none", lampShadows: 0, viewDistance: 0.75,
    heightFog: false, rainDrops: 900, rainSplashes: 0, wetGround: false, vegetation: 0.45, clutter: 0, turf: 0, grassDistance: 28, post: "none", msaa: 0, mapDetail: "coarse", textureSize: 64, anisotropy: 1,
    propDistance: { small: 45, medium: 58, large: 75 },
    pointLights: 5,
  },
  medium: {
    level: "medium", pixelRatio: 1.25, shadowMapSize: 2048, shadowFilter: "soft", moverShadowSize: 1024, dynamicShadows: "none", lampShadows: 0, viewDistance: 1,
    heightFog: true, rainDrops: 1700, rainSplashes: 400, wetGround: false, vegetation: 0.75, clutter: 0.5, turf: 0, grassDistance: 45, post: "grade", msaa: 0, mapDetail: "medium", textureSize: 128, anisotropy: 4,
    propDistance: { small: 60, medium: 78, large: 100 },
    pointLights: 8,
  },
  high: {
    level: "high", pixelRatio: 1.5, shadowMapSize: 4096, shadowFilter: "contact", moverShadowSize: 2048, dynamicShadows: "all", lampShadows: 3, viewDistance: 1.15,
    heightFog: true, rainDrops: 2400, rainSplashes: 700, wetGround: true, vegetation: 1, clutter: 1, turf: 1, grassDistance: 70, post: "bloom", msaa: 4, mapDetail: "fine", textureSize: 256, anisotropy: 8,
    propDistance: { small: 70, medium: 90, large: 115 },
    pointLights: 14,
  },
};

const KEY = "niddynight.quality";

/** The saved level, or a default picked from the device (integrated GPUs start on Medium, phones on Low). */
export function loadQuality(): QualitySettings {
  try {
    const q = new URLSearchParams(window.location.search).get("quality");
    if (q === "low" || q === "medium" || q === "high") return QUALITY_PRESETS[q];
    const v = window.localStorage.getItem(KEY);
    if (v === "low" || v === "medium" || v === "high") return QUALITY_PRESETS[v];
  } catch {
    /* storage unavailable */
  }
  return QUALITY_PRESETS.medium;
}

export function saveQuality(level: QualityLevel): void {
  try {
    window.localStorage.setItem(KEY, level);
  } catch {
    /* ignore */
  }
}
