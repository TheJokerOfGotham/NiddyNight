import { createHmac } from "node:crypto";
import type { VoiceIceServer } from "@niddynight/shared";

/**
 * ICE servers (STUN / TURN) for voice chat, from the server's environment, so a
 * TURN relay can be switched on from the host's dashboard without rebuilding the
 * client. Audio never passes through the game server.
 *
 *   VOICE_STUN_URLS     comma-separated STUN URLs (default stun:stun.l.google.com:19302; "none" disables)
 *   TURN_URLS           comma-separated turn: / turns: URLs (optional)
 *   TURN_SHARED_SECRET  coturn "use-auth-secret" secret: short-lived credentials are minted per player
 *   TURN_USERNAME / TURN_CREDENTIAL   static credentials (alternative to the secret)
 *   TURN_TTL            lifetime of minted credentials in seconds (default 3600)
 *
 * A misconfigured TURN setting is logged and left out (voice still works over STUN).
 */
export interface VoiceIceEnv {
  stun: string[];
  turn: string[];
  sharedSecret: string;
  username: string;
  credential: string;
  ttl: number;
}

const list = (v: string | undefined): string[] => (v ?? "").split(",").map((s) => s.trim()).filter(Boolean);

export function loadVoiceIceEnv(env: NodeJS.ProcessEnv, warn: (msg: string) => void = console.warn): VoiceIceEnv {
  const stunRaw = env.VOICE_STUN_URLS?.trim();
  let stun = stunRaw === "none" ? [] : stunRaw ? list(stunRaw) : ["stun:stun.l.google.com:19302"];
  const badStun = stun.filter((u) => !/^stuns?:/i.test(u));
  if (badStun.length) warn(`[voice] VOICE_STUN_URLS ignored entries (must start with stun: or stuns:): ${badStun.join(", ")}`);
  stun = stun.filter((u) => /^stuns?:/i.test(u));

  let turn = list(env.TURN_URLS);
  const badTurn = turn.filter((u) => !/^turns?:/i.test(u));
  if (badTurn.length) warn(`[voice] TURN_URLS ignored entries (must start with turn: or turns:): ${badTurn.join(", ")}`);
  turn = turn.filter((u) => /^turns?:/i.test(u));
  const sharedSecret = env.TURN_SHARED_SECRET?.trim() ?? "";
  const username = env.TURN_USERNAME?.trim() ?? "";
  const credential = env.TURN_CREDENTIAL?.trim() ?? "";
  if (turn.length && !sharedSecret && !(username && credential)) {
    warn("[voice] TURN_URLS needs TURN_SHARED_SECRET, or TURN_USERNAME and TURN_CREDENTIAL: TURN disabled");
    turn = [];
  }
  let ttl = env.TURN_TTL ? Number(env.TURN_TTL) : 3600;
  if (!Number.isInteger(ttl) || ttl < 60 || ttl > 86400) {
    warn(`[voice] TURN_TTL must be 60-86400 seconds (got "${env.TURN_TTL}"): using 3600`);
    ttl = 3600;
  }
  return { stun, turn, sharedSecret, username, credential, ttl };
}

/**
 * ICE servers for one player. With a shared secret: TURN REST credentials (username
 * "<expiry>:<player>", credential base64(HMAC-SHA1(secret, username))) valid for `ttl` seconds.
 */
export function iceServersFor(v: VoiceIceEnv, playerId: string, now = Date.now()): VoiceIceServer[] {
  const servers: VoiceIceServer[] = [];
  if (v.stun.length) servers.push({ urls: v.stun });
  if (v.turn.length) {
    if (v.sharedSecret) {
      const username = `${Math.floor(now / 1000) + v.ttl}:${playerId}`;
      const credential = createHmac("sha1", v.sharedSecret).update(username).digest("base64");
      servers.push({ urls: v.turn, username, credential });
    } else {
      servers.push({ urls: v.turn, username: v.username, credential: v.credential });
    }
  }
  return servers;
}
