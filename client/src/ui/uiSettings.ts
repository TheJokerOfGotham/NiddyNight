/**
 * Interface and mouse preferences (kept in localStorage, applied live):
 * UI scale, skill-check size, reduced motion, which minimap, mouse sensitivity and invert.
 * Defaults leave the game exactly as it was.
 */

export interface UiPrefs {
  /** Whole-interface scale, 0.8..1.4. */
  scale: number;
  /** Extra size for the skill-check dial, 0.8..1.8 (it is the one thing players must read instantly). */
  skillCheck: number;
  /** "auto" follows the OS setting. */
  reduceMotion: "auto" | "on" | "off";
  /** The minimap: "new" turns with you, "old" is the whole farm, north up. */
  map: "new" | "old";
  /** Mouse look speed multiplier, 0.25..3. */
  mouseSens: number;
  mouseInvert: boolean;
}

const KEY = "niddynight.ui";
const DEFAULTS: UiPrefs = { scale: 1, skillCheck: 1, reduceMotion: "auto", map: "new", mouseSens: 1, mouseInvert: false };
const clamp = (v: unknown, lo: number, hi: number, d: number) => (typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d);

function load(): UiPrefs {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? "{}") as Partial<UiPrefs>;
    return {
      scale: clamp(raw.scale, 0.8, 1.4, DEFAULTS.scale),
      skillCheck: clamp(raw.skillCheck, 0.8, 1.8, DEFAULTS.skillCheck),
      reduceMotion: raw.reduceMotion === "on" || raw.reduceMotion === "off" ? raw.reduceMotion : "auto",
      map: raw.map === "old" ? "old" : "new",
      mouseSens: clamp(raw.mouseSens, 0.25, 3, DEFAULTS.mouseSens),
      mouseInvert: raw.mouseInvert === true,
    };
  } catch {
    return { ...DEFAULTS };
  }
}

export const uiPrefs: UiPrefs = load();

/** Change one preference, save it and apply it. */
export function setUiPref<K extends keyof UiPrefs>(key: K, value: UiPrefs[K]): void {
  uiPrefs[key] = value;
  try { localStorage.setItem(KEY, JSON.stringify(uiPrefs)); } catch { /* session only */ }
  applyUiPrefs();
}

/** Push the preferences into CSS (scale, skill-check size, motion). */
export function applyUiPrefs(): void {
  const root = document.documentElement;
  root.style.setProperty("--ui-scale", String(uiPrefs.scale));
  root.style.setProperty("--sc-scale", String(uiPrefs.skillCheck));
  const reduce = uiPrefs.reduceMotion === "on" || (uiPrefs.reduceMotion === "auto" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
  root.classList.toggle("reduce-motion", !!reduce);
}
