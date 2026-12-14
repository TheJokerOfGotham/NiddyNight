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

/**
 * WebRTC ICE servers for voice chat. VITE_ICE_SERVERS may hold a JSON array of
 * RTCIceServer (e.g. with a TURN relay for players behind strict NATs);
 * otherwise a public STUN server. `?ice=none` (tests, LAN) uses host candidates only.
 */
function iceServers(): RTCIceServer[] {
  if (params.get("ice") === "none") return [];
  const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (raw) {
    try {
      const v = JSON.parse(raw) as unknown;
      if (Array.isArray(v)) return v as RTCIceServer[];
    } catch {
      /* fall through to the default */
    }
  }
  return [{ urls: "stun:stun.l.google.com:19302" }];
}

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
  iceServers: iceServers(),
  /** `?voice=0` turns voice chat off for this browser (never asks for the microphone). */
  voice: params.get("voice") !== "0",
  /** Tests (debug only): `?lineup=skip` never shows the character lineup (straight onto the farm warm-up). */
  skipLineup: (import.meta.env.DEV || params.get("debug") === "1") && params.get("lineup") === "skip",
} as const;
