/**
 * Client configuration. VITE_SERVER_URL overrides the server endpoint; otherwise
 * we assume the server runs on port 2567 of the same host that served the page,
 * which works both for localhost and for friends joining over the LAN.
 */
function defaultServerUrl(): string {
  const secure = window.location.protocol === "https:";
  return `${secure ? "wss" : "ws"}://${window.location.hostname || "localhost"}:2567`;
}

const params = new URLSearchParams(window.location.search);

export const clientConfig = {
  serverUrl: (import.meta.env.VITE_SERVER_URL as string | undefined) || defaultServerUrl(),
  /** `?debug=1` (or dev mode) exposes window.__niddy for automated tests and shows the net overlay key. */
  debug: import.meta.env.DEV || params.get("debug") === "1",
  mouseSensitivity: 0.0022,
  fov: 75,
  /** Corrections larger than this (metres) snap instantly instead of being smoothed. */
  snapCorrectionDistance: 2.5,
  /** How fast a small prediction correction is blended out (1/s). */
  correctionDecayRate: 12,
} as const;
