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

/** Extra ICE servers baked into the client build (VITE_ICE_SERVERS: a JSON array of RTCIceServer). */
function builtInIceServers(): RTCIceServer[] {
  const raw = import.meta.env.VITE_ICE_SERVERS as string | undefined;
  if (!raw) return [];
  try {
    const v = JSON.parse(raw) as unknown;
    if (Array.isArray(v)) return v as RTCIceServer[];
  } catch {
    /* ignored */
  }
  return [];
}

/**
 * WebRTC ICE servers for voice chat until the server sends its own: a public STUN
 * server plus VITE_ICE_SERVERS. `?ice=none` (tests, LAN) uses host candidates only.
 */
function iceServers(): RTCIceServer[] {
  if (params.get("ice") === "none") return [];
  return [{ urls: "stun:stun.l.google.com:19302" }, ...builtInIceServers()];
}

/**
 * The ICE servers to use once the server has sent its list (STUN and, if the host
 * configured one, a TURN relay with per-player credentials), plus VITE_ICE_SERVERS.
 * `?ice=none` still means host candidates only.
 */
export function voiceIceServers(fromServer: unknown): RTCIceServer[] {
  if (params.get("ice") === "none") return [];
  const list = Array.isArray(fromServer)
    ? fromServer.filter((s): s is RTCIceServer => !!s && typeof s === "object" && Array.isArray((s as RTCIceServer).urls))
    : [];
  return list.length > 0 ? [...list, ...builtInIceServers()] : iceServers();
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
