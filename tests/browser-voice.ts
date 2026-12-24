/**
 * Voice chat (real WebRTC between real Chromium pages), the lobby role cards,
 * and the hunter-proximity vignette / heartbeat:
 *   npm run test:browser-voice     (CLIENT_URL / SERVER_URL; the server must run with TEST_HOOKS=1)
 *
 * Three browser players with Chromium's fake microphone (a steady tone) and
 * host-only ICE (?ice=none), plus two SDK bots to make up a match:
 *   - Hunter (?hunter=1 picks the Hunter card on joining),
 *   - Alice (survivor, microphone allowed),
 *   - Bob (survivor, microphone permission refused: listens only).
 * Covers: lobby mesh with audio flowing, mic state shown to everyone, mute
 * and unmute without renegotiation, the per-player mute, survivors-only voice
 * in the match (hunter cut off both ways, the survivors' call untouched),
 * Global Voice on and off, a dropped connection rebuilding, cleanup when a
 * player leaves, per-peer bandwidth, the vignette and heartbeat growing as the
 * hunter approaches and easing back to normal, and frame rate with voice on.
 */
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { Client, type Room } from "@colyseus/sdk";
import { mkdirSync } from "node:fs";
import { BALANCE, FAST_TEST_TIMING, PROXIMITY, VOICE, initPhysics, type NetRoomState } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";
import { NetBot } from "./support/netBot.js";
import { waitFor } from "./support/harness.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const OUT = process.env.OUT ?? "test-artifacts/voice";
mkdirSync(OUT, { recursive: true });
await initPhysics();

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type PeerInfo = { id: string; state: string; connected: boolean; speaking: boolean; mutedByMe: boolean; volume: number };
type Stat = { id: string; state: string; bytesIn: number; bytesOut: number; level: number; sending: boolean };
type Snap = {
  sessionId: string;
  phase: string;
  me: { role: string } | null;
  voice: { mic: string; muted: boolean; mode: string; global: boolean; allowed: string[]; peers: PeerInfo[]; speaking: boolean } | null;
  dread: { target: number; value: number; vignette: number; audio: { intensity: number; bpm: number; beatGain: number; music: number; beats: number; musicGain: number; chaseGain: number } };
  local: { x: number; y: number; z: number } | null;
};
const snap = (p: Page) => p.evaluate(() => (window as any).__niddy.snapshot()) as Promise<Snap>;
const stats = (p: Page) => p.evaluate(() => (window as any).__niddy.voiceStats()) as Promise<Stat[]>;
const statOf = async (p: Page, id: string) => (await stats(p)).find((s) => s.id === id);
const connectedTo = async (p: Page, id: string) => (await snap(p)).voice?.peers.some((q) => q.id === id && q.connected) ?? false;
const hasPeer = async (p: Page, id: string) => (await snap(p)).voice?.peers.some((q) => q.id === id) ?? false;
const teleport = (p: Page, x: number, y: number, z: number) => p.evaluate(([a, b, c]) => (window as any).__niddy.teleport(a, b, c), [x, y, z]);
/** Audio bytes received by `p` from `id` over `ms`. */
async function flow(p: Page, id: string, ms = 1200): Promise<{ in: number; out: number }> {
  const a = await statOf(p, id);
  await sleep(ms);
  const b = await statOf(p, id);
  return { in: (b?.bytesIn ?? 0) - (a?.bytesIn ?? 0), out: (b?.bytesOut ?? 0) - (a?.bytesOut ?? 0) };
}

const MEDIA_ARGS = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"];
async function openPlayer(browser: Browser, name: string, query: string, denyMic = false): Promise<{ ctx: BrowserContext; page: Page; id: string }> {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  await ctx.addInitScript("window.__name = (f) => f;");
  if (denyMic) {
    // The player refuses the microphone prompt.
    await ctx.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
    });
  }
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name} pageerror]`, e.message));
  page.setDefaultTimeout(60000);
  await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip&dog=0&ice=none&quality=low${query}`);
  await page.fill("#name-input", name);
  return { ctx, page, id: "" };
}
async function enter(p: { page: Page; id: string }, code?: string): Promise<void> {
  if (code) {
    await p.page.click("#join-open");
    await p.page.fill("#code-input", code);
    await p.page.click("#join-btn");
  } else {
    await p.page.click("#create-btn");
  }
  await p.page.waitForSelector("#hud:not([hidden])");
  await p.page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
  await waitFor(async () => !!(await snap(p.page)).sessionId, 5000);
  p.id = (await snap(p.page)).sessionId;
}

const browser = await chromium.launch({ headless: true, args: [...BROWSER_ARGS, ...MEDIA_ARGS] });
try {
  const H = await openPlayer(browser, "Hunter", "&hunter=1&fast=1&dog=0");
  await enter(H);
  const code = (await H.page.textContent("#room-code"))!.trim();
  const A = await openPlayer(browser, "Alice", "");
  await enter(A, code);
  const B = await openPlayer(browser, "Bob", "", true);
  await enter(B, code); // joins last: a late joiner connects to everyone already talking
  const pages = [H, A, B];

  // ------------------------------------------------------------------ lobby voice
  console.log("\n— Lobby voice —");
  const mesh = await waitFor(async () => {
    for (const p of pages) for (const q of pages) if (p !== q && !(await connectedTo(p.page, q.id))) return false;
    return true;
  }, 20000);
  check("lobby: every browser connects to every other (full mesh, late joiner included)", mesh);
  const [ha, ah, ba, hb] = await Promise.all([flow(H.page, A.id), flow(A.page, H.id), flow(B.page, A.id), flow(H.page, B.id)]);
  check("lobby: Alice's microphone reaches the Hunter and Bob", ha.in > 1000 && ba.in > 1000, `H←A ${ha.in} B, B←A ${ba.in} B per 1.2 s`);
  check("Bob refused the microphone: he still hears, sends no audio", ba.in > 1000 && hb.in < 200, `H←B ${hb.in} B`);
  const [sa, sb] = [await snap(A.page), await snap(B.page)];
  check("mic states: Alice live, Bob blocked", sa.voice?.mic === "live" && sb.voice?.mic === "blocked", `${sa.voice?.mic} / ${sb.voice?.mic}`);
  const badges = await waitFor(async () => (await H.page.locator(`#player-list li:has-text("Alice") .mic.live`).count()) === 1
    && (await H.page.locator(`#player-list li:has-text("Bob") .mic.blocked`).count()) === 1, 3000);
  check("the player list shows everyone's mic state", badges, (await H.page.locator("#player-list").textContent()) ?? "");
  check("voice HUD mode: lobby", (await snap(A.page)).voice?.mode === "lobby");
  // Bandwidth: one Opus speech stream per peer, capped.
  const perPeer = Math.max(ah.out, ha.in) / 1.2;
  check("bandwidth per peer within the speech budget", perPeer < (VOICE.maxBitrate / 8) * 1.6, `${(perPeer * 8 / 1000).toFixed(1)} kbit/s (cap ${VOICE.maxBitrate / 1000})`);

  // Mute / unmute (no renegotiation: the same connection keeps going).
  await A.page.evaluate(() => (window as any).__niddy.toggleMic());
  await sleep(400);
  const muted = await flow(A.page, H.id);
  const mutedSnap = await snap(A.page);
  const shownMuted = await waitFor(async () => (await H.page.locator(`#player-list li:has-text("Alice") .mic.muted`).count()) === 1, 3000);
  check("mute: Alice stops sending; the others see her muted", mutedSnap.voice?.muted === true && mutedSnap.voice.mic === "muted" && muted.out < 300 && shownMuted, `${muted.out} B sent`);
  await A.page.evaluate(() => (window as any).__niddy.toggleMic());
  await sleep(400);
  const unmuted = await flow(A.page, H.id);
  check("unmute: audio flows again on the same connection", unmuted.out > 1000 && (await connectedTo(A.page, H.id)), `${unmuted.out} B sent`);
  // Muting someone for yourself (local only), in the menu's player list.
  await H.page.evaluate(() => { document.exitPointerLock?.(); document.getElementById("pause")!.hidden = false; });
  await H.page.click(`#player-list li:has-text("Alice") [data-mute]`);
  const peerMuted = await waitFor(async () => (await snap(H.page)).voice?.peers.find((q) => q.id === A.id)?.mutedByMe === true, 2000);
  const vol = ((await snap(H.page)).voice?.peers ?? []).map((q) => `${q.id === A.id ? "A" : "B"}:${q.volume}`);
  check("muting a player for yourself silences only their stream", peerMuted && vol.includes("A:0") && vol.some((v) => v.startsWith("B:") && v !== "B:0"), vol.join(","));
  await H.page.click(`#player-list li:has-text("Alice") [data-mute]`);
  await H.page.screenshot({ path: `${OUT}/lobby-voice.png` });

  // ------------------------------------------------------------------ match: survivors only
  console.log("\n— Match voice —");
  const bots: NetBot[] = [];
  for (const n of ["Bot1", "Bot2"]) {
    const b = new NetBot(n, (await new Client(SERVER_URL).joinById(code, { name: n })) as Room<any, NetRoomState>);
    await b.init();
    bots.push(b);
  }
  await A.page.evaluate(() => (window as any).__niddy.pickRole("survivor"));
  await B.page.evaluate(() => (window as any).__niddy.pickRole("survivor"));
  await sleep(300);
  for (const p of pages) await p.page.evaluate(() => (window as any).__niddy.ready());
  bots.forEach((b) => b.setReady(true));
  const prep = await waitFor(async () => (await snap(A.page)).phase === "preparation", (BALANCE.match.countdownTicks / 60) * 1000 + 6000);
  const abBefore = (await statOf(A.page, B.id))?.bytesOut ?? 0;
  const cut = await waitFor(async () => !(await hasPeer(H.page, A.id)) && !(await hasPeer(H.page, B.id)) && !(await hasPeer(A.page, H.id)) && !(await hasPeer(B.page, H.id)), 5000);
  const sh = await snap(H.page), sA = await snap(A.page);
  check("match: the hunter's voice connections to survivors close, both ends", prep && cut && sh.voice?.allowed.length === 0, `hunter allowed [${sh.voice?.allowed}]`);
  check("match: survivors may still talk (to each other and the survivor bots)", sA.voice?.allowed.includes(B.id) === true && !sA.voice.allowed.includes(H.id) && sA.voice.mode === "team");
  const abFlow = await flow(B.page, A.id);
  const abAfter = (await statOf(A.page, B.id))?.bytesOut ?? 0;
  check("the survivors' call carried on without reconnecting", (await connectedTo(A.page, B.id)) && abAfter > abBefore && abFlow.in > 1000, `${abFlow.in} B`);

  // Global Voice on.
  await A.page.evaluate(() => (window as any).__niddy.toggleGlobalVoice());
  const globalOn = await waitFor(async () => (await connectedTo(H.page, A.id)) && (await connectedTo(A.page, H.id)) && (await connectedTo(H.page, B.id)), 15000);
  const hearGlobal = await flow(H.page, A.id);
  const modes = await Promise.all(pages.map(async (p) => (await snap(p.page)).voice?.mode));
  check("Global Voice on: the hunter hears the survivors again", globalOn && hearGlobal.in > 1000, `${hearGlobal.in} B`);
  check("every player sees Global Voice on", modes.every((m) => m === "global"), modes.join(","));
  check("survivors' call untouched by the switch", (await connectedTo(A.page, B.id)) && ((await statOf(A.page, B.id))?.bytesOut ?? 0) > abAfter);
  await H.page.screenshot({ path: `${OUT}/global-voice.png` });
  // Global Voice off (by the hunter; after the toggle cooldown).
  await sleep((VOICE.modeCooldownTicks / 60) * 1000 + 200);
  await H.page.evaluate(() => (window as any).__niddy.toggleGlobalVoice());
  const globalOff = await waitFor(async () => !(await hasPeer(H.page, A.id)) && !(await hasPeer(A.page, H.id)), 5000);
  const modesOff = await Promise.all(pages.map(async (p) => (await snap(p.page)).voice?.mode));
  check("Global Voice off: back to survivors only, for everyone", globalOff && modesOff.every((m) => m === "team") && (await connectedTo(A.page, B.id)), modesOff.join(","));

  // ------------------------------------------------------------------ proximity
  console.log("\n— Hunter proximity —");
  const live = await waitFor(async () => (await snap(A.page)).phase === "active", (FAST_TEST_TIMING.preparationTicks / 60) * 1000 + 5000);
  await sleep(500);
  const a0 = await snap(A.page);
  check("calm: no vignette, no heartbeat, music at its normal level", live && a0.dread.vignette === 0 && a0.dread.audio.bpm === 0 && a0.dread.audio.music === 1, JSON.stringify(a0.dread));
  // Audio starts on the first click into the game (as for a real player).
  await A.page.dispatchEvent("canvas", "click");
  // Alice stands in an open spot, Bob far off in the stable; the hunter steps closer to Alice in stages.
  await teleport(B.page, 60, 0.2, 3.5);
  await teleport(A.page, -4, 0.2, 6);
  await sleep(1500);
  // Its normal level: the track has loaded and faded in.
  let musicBase = 0;
  await waitFor(async () => { const was = musicBase; await sleep(400); musicBase = (await snap(A.page)).dread.audio.musicGain; return was > 0 && Math.abs(musicBase - was) < was * 0.01; }, 8000);
  check("the music bed plays once audio is on", musicBase > 0, musicBase.toFixed(4));
  const at = (await snap(A.page)).local!;
  const steps: Array<{ d: number; target: number; vignette: number; bpm: number; music: number }> = [];
  let maxJump = 0;
  for (const d of [18, 10, 4]) {
    await teleport(H.page, at.x, at.y + 0.1, at.z + d);
    let prev = (await snap(A.page)).dread.vignette;
    // Sample the vignette while it settles: it moves smoothly, never in a jump.
    for (let i = 0; i < 12; i++) {
      await sleep(150);
      const v = (await snap(A.page)).dread.vignette;
      maxJump = Math.max(maxJump, Math.abs(v - prev));
      prev = v;
    }
    const s = await snap(A.page);
    steps.push({ d, target: s.dread.target, vignette: s.dread.vignette, bpm: s.dread.audio.bpm, music: s.dread.audio.musicGain });
  }
  const grows = steps.every((s, i) => i === 0 || (s.target > steps[i - 1]!.target && s.vignette > steps[i - 1]!.vignette && s.bpm > steps[i - 1]!.bpm));
  check("closer hunter: stronger vignette, faster heartbeat", grows && steps[0]!.vignette > 0, steps.map((s) => `${s.d}m: v${s.vignette.toFixed(2)} ${s.bpm.toFixed(0)}bpm`).join(" · "));
  check("the vignette changes smoothly (no jumps between 150 ms samples)", maxJump < 0.2, `largest change ${maxJump.toFixed(3)}`);
  check("at full dread the vignette stays below its cap (view never hidden)", steps.at(-1)!.vignette <= PROXIMITY.maxVignette + 1e-6);
  const beats0 = (await snap(A.page)).dread.audio.beats;
  await sleep(2000);
  const s4 = await snap(A.page);
  const beatsPer2s = s4.dread.audio.beats - beats0;
  check("the heartbeat plays at the expected rate", beatsPer2s >= Math.floor((s4.dread.audio.bpm / 60) * 2 * 0.6) && beatsPer2s <= Math.ceil((s4.dread.audio.bpm / 60) * 2 * 1.4) + 1, `${beatsPer2s} beats in 2 s at ${s4.dread.audio.bpm.toFixed(0)} bpm`);
  check("the music dips under the heartbeat", s4.dread.audio.music < 0.6 && s4.dread.audio.musicGain < musicBase * 0.5, `music ×${s4.dread.audio.music.toFixed(2)}, gain ${s4.dread.audio.musicGain.toFixed(4)} of ${musicBase.toFixed(4)}`);
  check("the chase music builds under the heartbeat", s4.dread.audio.chaseGain > 0.01, `chase gain ${s4.dread.audio.chaseGain.toFixed(4)}`);
  await A.page.screenshot({ path: `${OUT}/dread-full.png` });
  const hs = await snap(H.page), bs = await snap(B.page);
  check("only the approached survivor feels it: the hunter and a far survivor don't", hs.dread.vignette === 0 && hs.dread.target === 0 && bs.dread.target === 0, `hunter ${hs.dread.target}, Bob ${bs.dread.target}`);
  // The hunter walks away: everything returns to normal.
  await teleport(H.page, -39, 0.2, -21); // the corn clearing, 44 m away
  await sleep(1000);
  const easing = await snap(A.page);
  const calm = await waitFor(async () => { const s = await snap(A.page); return s.dread.vignette === 0 && s.dread.audio.bpm === 0 && s.dread.audio.music === 1 && s.dread.audio.musicGain >= musicBase * 0.95 && s.dread.audio.chaseGain < 0.002; }, 12000);
  check("hunter gone: the effect eases off (not an instant cut), then everything is back to normal", easing.dread.vignette > 0 && calm, `after 1 s: v${easing.dread.vignette.toFixed(2)}; music gain ${(await snap(A.page)).dread.audio.musicGain.toFixed(4)}`);

  // ------------------------------------------------------------------ resilience
  console.log("\n— Disconnects —");
  // Alice's network drops for a few seconds: the game reconnects, and so does voice.
  await A.ctx.setOffline(true);
  await sleep(2500);
  await A.ctx.setOffline(false);
  const rebuilt = await waitFor(async () => (await connectedTo(A.page, B.id)) && (await connectedTo(B.page, A.id)), 30000);
  // Counted from a moment when the new connection is up: the old one's bytes may still be the last we read.
  let after = { in: 0, out: 0 };
  if (rebuilt) await waitFor(async () => (after = await flow(B.page, A.id)).in > 1000, 12000);
  check("network drop: voice reconnects and audio flows again", rebuilt && after.in > 1000, `${after.in} B`);

  // Performance: frame rate with voice running (three pages rendering on one machine).
  const fps = await A.page.evaluate(() => new Promise<number>((resolve) => {
    let n = 0;
    const t0 = performance.now();
    const f = () => { n++; if (performance.now() - t0 < 2000) requestAnimationFrame(f); else resolve(n / ((performance.now() - t0) / 1000)); };
    requestAnimationFrame(f);
  }));
  check("frame rate with voice and effects running stays playable", fps > 20, `${fps.toFixed(0)} fps`);

  // Leaving: everyone else drops the connection.
  await B.ctx.close();
  const cleaned = await waitFor(async () => !(await hasPeer(A.page, B.id)), 10000);
  check("a player leaving: their voice connections are closed by everyone", cleaned);

  for (const b of bots) await b.room.leave(true);
} finally {
  await browser.close();
}
console.log(failures === 0 ? "\nAll voice / proximity browser checks passed." : `\n${failures} voice / proximity browser check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
