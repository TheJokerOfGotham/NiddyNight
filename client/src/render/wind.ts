/**
 * The wind every plant moves in: gusts that roll across the farm and a quick flutter on top, as one GLSL
 * function shared by the instanced vegetation (decor.ts) and the orchard crowns in the map mesh
 * (detailTextures.ts), so a gust passes through the corn, the grass and the trees together.
 */
export const wind = { value: 0 };

/** Moves the wind. Call once per frame. */
export function updateWind(dt: number): void {
  wind.value = (wind.value + dt) % 3600;
}

/** `windAt(position, phase)`: how far (0..1, x and z) things lean at a world position; `phase` sets neighbours apart. */
export const WIND_GLSL = /* glsl */ `
uniform float windTime;
vec2 windAt(vec2 p, float phase) {
  float swell = 0.5 + 0.5 * sin(dot(p, vec2(0.055, 0.035)) - windTime * 0.45);
  float gust = 0.5 + 0.5 * sin(dot(p, vec2(0.21, 0.14)) - windTime * 1.3);
  float flutter = sin(windTime * 2.6 + phase);
  return vec2(0.8, 0.6) * (0.15 + swell * (0.25 + 0.45 * gust) + 0.15 * flutter);
}`;
