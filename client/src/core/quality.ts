/**
 * Graphics quality (Milestone 7). Three presets; the choice is remembered per
 * browser (localStorage, guarded) and can be changed live from the pause menu.
 * Every value here is something the renderer reads; nothing affects gameplay,
 * networking or what is visible to whom.
 *
 * Disguise rule: no setting may render a player's copy differently from an
 * original prop. All props share one material and one batch at every level.
 */
export type QualityLevel = "low" | "medium" | "high";

export interface QualitySettings {
  level: QualityLevel;
  /** Max device pixel ratio. */
  pixelRatio: number;
  /** Moon shadow map size (static shadows for the map at every level). */
  shadowMapSize: number;
  /** Real-time shadows: none (static map + blob shadows), characters, or everything that moves (props included). */
  dynamicShadows: "none" | "characters" | "all";
  /** Dynamic shadow refresh rate (Hz). */
  shadowHz: number;
  /** Camera far plane / fog distance scale. */
  viewDistance: number;
  /** Fog: plain exponential, or height fog that hugs the ground. */
  heightFog: boolean;
  /** Fraction of the full grass / weeds / tree / bush instances drawn. */
  vegetation: number;
  /** Grass is not drawn beyond this distance (m). */
  grassDistance: number;
  /** Post-processing: none, colour grade + vignette, or bloom + grade + vignette. */
  post: "none" | "grade" | "bloom";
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
   */
  pointLights: number;
}

export const QUALITY_PRESETS: Record<QualityLevel, QualitySettings> = {
  low: {
    level: "low", pixelRatio: 1, shadowMapSize: 1024, dynamicShadows: "none", shadowHz: 0, viewDistance: 0.75,
    heightFog: false, vegetation: 0.45, grassDistance: 28, post: "none", textureSize: 64, anisotropy: 1,
    propDistance: { small: 45, medium: 58, large: 75 },
    pointLights: 6,
  },
  medium: {
    level: "medium", pixelRatio: 1.25, shadowMapSize: 2048, dynamicShadows: "none", shadowHz: 0, viewDistance: 1,
    heightFog: true, vegetation: 0.75, grassDistance: 45, post: "grade", textureSize: 128, anisotropy: 4,
    propDistance: { small: 60, medium: 78, large: 100 },
    pointLights: 8,
  },
  high: {
    level: "high", pixelRatio: 1.5, shadowMapSize: 2048, dynamicShadows: "all", shadowHz: 15, viewDistance: 1.15,
    heightFog: true, vegetation: 1, grassDistance: 70, post: "bloom", textureSize: 256, anisotropy: 8,
    propDistance: { small: 70, medium: 90, large: 115 },
    pointLights: 10,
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
