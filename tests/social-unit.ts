/**
 * Lobby roles, voice permissions and hunter-proximity ("dread") rules, offline.
 *   npm run test:social
 *
 * Role picking itself (exclusivity, switching, simultaneous requests) is covered in
 * tests/match-unit.ts; this file covers the shared voice/dread rules and the server's
 * VoiceSystem, which decides who may hear whom.
 */
import {
  PROXIMITY, VOICE, dreadIntensity, dreadLevel, heartbeat, isMicState, isRolePick, parseVoiceSignal,
  smoothDread, vignetteOpacity, voiceAllowed, voiceModeLabel, type MatchPhase, type Role,
} from "@niddynight/shared";
import { VoiceSystem, type VoiceMember } from "../server/src/systems/VoiceSystem.js";
import { createHmac } from "node:crypto";
import { iceServersFor, loadVoiceIceEnv } from "../server/src/voiceIce.js";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

// ---------------------------------------------------------------- voice rules
console.log("\n— Voice permission matrix —");
{
  const roles: Role[] = ["survivor", "hunter", "spectator"];
  for (const phase of ["lobby", "countdown", "ended"] as MatchPhase[]) {
    let all = true;
    for (const a of roles) for (const b of roles) all &&= voiceAllowed(phase, a, b, false);
    check(`${phase}: everyone hears everyone`, all);
  }
  for (const phase of ["preparation", "active"] as MatchPhase[]) {
    check(`${phase}: survivor ↔ survivor`, voiceAllowed(phase, "survivor", "survivor", false));
    check(`${phase}: survivor ↮ hunter (both directions)`,
      !voiceAllowed(phase, "survivor", "hunter", false) && !voiceAllowed(phase, "hunter", "survivor", false));
    check(`${phase}: spectators don't reach survivors or the hunter`,
      !voiceAllowed(phase, "spectator", "survivor", false) && !voiceAllowed(phase, "spectator", "hunter", false));
    let all = true;
    for (const a of roles) for (const b of roles) all &&= voiceAllowed(phase, a, b, true);
    check(`${phase} + Global Voice: everyone hears everyone`, all);
  }
  check("mode labels", voiceModeLabel("lobby", true) === "lobby" && voiceModeLabel("active", false) === "team"
    && voiceModeLabel("preparation", true) === "global" && voiceModeLabel("ended", true) === "lobby");
  check("role picks validated", isRolePick("hunter") && isRolePick("survivor") && !isRolePick("") && !isRolePick("spectator") && !isRolePick(1));
  check("mic states validated", isMicState("live") && isMicState("blocked") && !isMicState("on") && !isMicState(null));
}

console.log("\n— Voice signal validation —");
{
  check("offer accepted", parseVoiceSignal({ to: "abc", kind: "offer", sdp: "v=0" })?.kind === "offer");
  check("answer accepted", parseVoiceSignal({ to: "abc", kind: "answer", sdp: "v=0" })?.kind === "answer");
  check("ice batch accepted", parseVoiceSignal({ to: "abc", kind: "ice", candidates: ["a", "b"] })?.kind === "ice");
  check("bye accepted", parseVoiceSignal({ to: "abc", kind: "bye" })?.kind === "bye");
  const out = parseVoiceSignal({ to: "abc", kind: "offer", sdp: "v=0", from: "spoofed", extra: 1 });
  check("extra fields (including a spoofed sender) dropped", !!out && !("from" in out) && !("extra" in out));
  check("oversized SDP refused", parseVoiceSignal({ to: "abc", kind: "offer", sdp: "x".repeat(VOICE.maxSdp + 1) }) === null);
  check("empty SDP refused", parseVoiceSignal({ to: "abc", kind: "answer", sdp: "" }) === null);
  check("too many candidates refused",
    parseVoiceSignal({ to: "abc", kind: "ice", candidates: Array(VOICE.maxCandidates + 1).fill("c") }) === null);
  check("oversized candidate refused",
    parseVoiceSignal({ to: "abc", kind: "ice", candidates: ["x".repeat(VOICE.maxCandidate + 1)] }) === null);
  check("non-string candidate refused", parseVoiceSignal({ to: "abc", kind: "ice", candidates: [{}] }) === null);
  check("missing / bad target refused", parseVoiceSignal({ kind: "bye" }) === null && parseVoiceSignal({ to: "", kind: "bye" }) === null
    && parseVoiceSignal({ to: "x".repeat(65), kind: "bye" }) === null);
  check("unknown kind / junk refused", parseVoiceSignal({ to: "a", kind: "audio" }) === null && parseVoiceSignal("hi") === null
    && parseVoiceSignal(null) === null);
}

// ---------------------------------------------------------------- VoiceSystem
console.log("\n— VoiceSystem (server authority) —");
{
  const v = new VoiceSystem();
  const members = new Map<string, VoiceMember>([
    ["h", { role: "hunter", connected: true }],
    ["s1", { role: "survivor", connected: true }],
    ["s2", { role: "survivor", connected: true }],
    ["s3", { role: "survivor", connected: true }],
  ]);
  let sent: Record<string, string[]> = {};
  const send = (id: string, peers: string[]) => { sent[id] = peers; };
  const run = (phase: MatchPhase, global: boolean) => { sent = {}; v.update(phase, global, members, send); return sent; };

  let s = run("lobby", false);
  check("lobby: everyone gets a full list", Object.keys(s).length === 4 && s.h?.join() === "s1,s2,s3" && s.s1?.join() === "h,s2,s3");
  check("lobby: hunter may signal survivors", v.allowed("h", "s1") && v.allowed("s1", "h"));
  check("nobody may signal themselves", !v.allowed("s1", "s1"));
  s = run("lobby", false);
  check("no change: nothing sent", Object.keys(s).length === 0);
  s = run("countdown", false);
  check("countdown (same pairs): nothing re-sent", Object.keys(s).length === 0);

  s = run("preparation", false);
  check("round starts: hunter alone, survivors together", s.h?.length === 0 && s.s1?.join() === "s2,s3" && s.s3?.join() === "s1,s2");
  check("round: survivor ↮ hunter refused both ways", !v.allowed("h", "s2") && !v.allowed("s2", "h"));
  s = run("active", false);
  check("preparation → active: nothing re-sent", Object.keys(s).length === 0);

  s = run("active", true);
  check("Global Voice on: everyone connected again", s.h?.join() === "s1,s2,s3" && v.allowed("s1", "h"));
  s = run("active", false);
  check("Global Voice off: back to team only", s.h?.length === 0 && s.s1?.join() === "s2,s3" && !v.allowed("h", "s1"));

  members.get("s2")!.connected = false;
  v.invalidate();
  s = run("active", false);
  check("dropped player: removed from teammates, gets no peers", s.s1?.join() === "s3" && s.s3?.join() === "s1" && (s.s2?.length ?? 0) === 0
    && !v.allowed("s1", "s2") && !v.allowed("s2", "s1"));
  members.get("s2")!.connected = true;
  v.invalidate();
  v.resend("s2");
  s = run("active", false);
  check("reconnect: lists restored and re-sent to the returning player", s.s2?.join() === "s1,s3" && s.s1?.join() === "s2,s3");
  v.resend("s1");
  s = run("active", false);
  check("resend with no change: only that player gets their list again", Object.keys(s).join() === "s1");

  members.delete("s3");
  v.forget("s3");
  s = run("active", false);
  check("leave: removed from every list", s.s1?.join() === "s2" && s.s2?.join() === "s1" && !v.allowed("s1", "s3") && v.peersOf("s3").length === 0);

  members.get("s1")!.role = "spectator";
  v.invalidate();
  s = run("active", false);
  check("mid-round spectator: no survivor or hunter voice", s.s1?.length === 0 && !v.allowed("s1", "s2"));
  s = run("ended", false);
  check("results: everyone together again", s.s1?.join() === "h,s2" && s.h?.join() === "s1,s2");
}

// ---------------------------------------------------------------- dread
console.log("\n— Proximity dread —");
{
  const L = PROXIMITY.levels;
  check("beyond the start distance: nothing", dreadLevel(PROXIMITY.startDistance) === 0 && dreadLevel(60) === 0 && dreadLevel(Infinity) === 0
    && dreadLevel(NaN) === 0);
  check("just inside: the faintest level", dreadLevel(PROXIMITY.startDistance - 0.05) === 1);
  check("at / inside the full distance: full", dreadLevel(PROXIMITY.fullDistance) === L && dreadLevel(0) === L && dreadLevel(1) === L);
  let mono = true, prev = -1, maxStep = 0;
  const distinct = new Set<number>();
  for (let d = 30; d >= 0; d -= 0.05) {
    const l = dreadLevel(d);
    if (l < prev) mono = false;
    if (prev >= 0) maxStep = Math.max(maxStep, l - prev);
    prev = l;
    distinct.add(l);
  }
  check("monotonic as the hunter approaches", mono);
  check("no jumps: one level at a time over 5 cm steps", maxStep <= 1, `max step ${maxStep}`);
  check("uses the whole range", distinct.size === L + 1, `${distinct.size} levels`);
  const levels = [20, 15, 10, 6, 3].map(dreadLevel);
  check("intensity grows at 20 / 15 / 10 / 6 / 3 m", levels.every((l, i) => i === 0 || l > levels[i - 1]!), levels.join(" "));
  check("level → intensity in 0..1", dreadIntensity(0) === 0 && dreadIntensity(L) === 1 && dreadIntensity(L * 2) === 1 && dreadIntensity(-1) === 0);

  // Client smoothing: 60 fps.
  const dt = 1 / 60;
  let x = 0, t = 0;
  while (x < 0.95 && t < 10) { x = smoothDread(x, 1, dt); t += dt; }
  check("rises toward full in a couple of seconds", t > 1 && t < 3, `${t.toFixed(2)} s to 95%`);
  let maxFrame = 0;
  x = 0;
  for (let i = 0; i < 120; i++) { const n = smoothDread(x, 1, dt); maxFrame = Math.max(maxFrame, n - x); x = n; }
  check("no abrupt change: under 3% per frame", maxFrame < 0.03, `max ${(maxFrame * 100).toFixed(2)}%`);
  let tDown = 0;
  x = 1;
  while (x > 0.05 && tDown < 20) { x = smoothDread(x, 0, dt); tDown += dt; }
  check("eases off more slowly than it builds", tDown > t, `${tDown.toFixed(2)} s to 5%`);
  for (let i = 0; i < 600; i++) x = smoothDread(x, 0, dt);
  check("settles exactly at zero (effects fully off)", x === 0);
  check("frame-rate independent", Math.abs(smoothDread(0, 1, 1 / 30) - smoothDread(smoothDread(0, 1, 1 / 60), 1, 1 / 60)) < 1e-9);

  check("vignette off at zero, capped at full", vignetteOpacity(0) === 0 && Math.abs(vignetteOpacity(1) - PROXIMITY.maxVignette) < 1e-9
    && vignetteOpacity(5) === vignetteOpacity(1));
  check("vignette subtle at a first hint", vignetteOpacity(0.1) < 0.05, vignetteOpacity(0.1).toFixed(3));
  let vMono = true;
  for (let i = 0; i < 100; i++) if (vignetteOpacity((i + 1) / 100) <= vignetteOpacity(i / 100)) vMono = false;
  check("vignette grows smoothly with intensity", vMono);
  const atDist = [20, 12, 6, 3].map((d) => vignetteOpacity(dreadIntensity(dreadLevel(d))));
  check("vignette at 20 / 12 / 6 / 3 m increases", atDist.every((o, i) => i === 0 || o > atDist[i - 1]!), atDist.map((o) => o.toFixed(2)).join(" "));

  const h0 = heartbeat(0), hHalf = heartbeat(0.5), h1 = heartbeat(1);
  check("calm: no heartbeat, full music", h0.bpm === 0 && h0.gain === 0 && h0.music === 1);
  check("half: heartbeat between, music dipped",
    hHalf.bpm > PROXIMITY.minBpm && hHalf.bpm < PROXIMITY.maxBpm && hHalf.gain > PROXIMITY.minBeatGain && hHalf.music < 1 && hHalf.music > PROXIMITY.musicFloor,
    `${hHalf.bpm} bpm, gain ${hHalf.gain.toFixed(3)}, music ${hHalf.music.toFixed(2)}`);
  check("full: fastest, loudest, music at its floor",
    h1.bpm === PROXIMITY.maxBpm && Math.abs(h1.gain - PROXIMITY.maxBeatGain) < 1e-9 && Math.abs(h1.music - PROXIMITY.musicFloor) < 1e-9);
  let hMono = true;
  for (let i = 2; i <= 100; i++) {
    const a = heartbeat((i - 1) / 100), b = heartbeat(i / 100);
    if (!(b.bpm > a.bpm && b.gain > a.gain && b.music < a.music)) hMono = false;
  }
  check("heartbeat speeds up and grows louder, music fades, as the hunter nears", hMono);
  // Return to normal: smooth the intensity down and check the audio settles back.
  x = 1;
  for (let i = 0; i < 60 * 15; i++) x = smoothDread(x, 0, dt);
  const back = heartbeat(x);
  check("hunter leaves: heartbeat stops and music returns to normal", back.bpm === 0 && back.music === 1);
}

{
  // Voice ICE servers from the server's environment (TURN switched on from the host's dashboard).
  const warns: string[] = [];
  const w = (m: string): void => { warns.push(m); };
  const def = iceServersFor(loadVoiceIceEnv({}, w), "p1");
  check("ICE default: Google STUN only, no TURN", def.length === 1 && def[0]!.urls[0] === "stun:stun.l.google.com:19302" && warns.length === 0, JSON.stringify(def));
  const none = iceServersFor(loadVoiceIceEnv({ VOICE_STUN_URLS: "none" }, w), "p1");
  check("ICE: VOICE_STUN_URLS=none gives no servers", none.length === 0);
  const fixed = iceServersFor(loadVoiceIceEnv({ TURN_URLS: "turn:t.example:3478, turns:t.example:443", TURN_USERNAME: "u", TURN_CREDENTIAL: "c" }, w), "p1");
  check("ICE: static TURN credentials are passed on", fixed.length === 2 && fixed[1]!.urls.length === 2 && fixed[1]!.username === "u" && fixed[1]!.credential === "c", JSON.stringify(fixed));
  const env = loadVoiceIceEnv({ TURN_URLS: "turn:t.example:3478", TURN_SHARED_SECRET: "s3cret", TURN_TTL: "600" }, w);
  const minted = iceServersFor(env, "p9", 1_000_000)[1]!;
  const expectUser = `${1000 + 600}:p9`;
  check("ICE: shared secret mints short-lived TURN REST credentials per player", minted.username === expectUser && minted.credential === createHmac("sha1", "s3cret").update(expectUser).digest("base64"), JSON.stringify(minted));
  const before = warns.length;
  const bad = iceServersFor(loadVoiceIceEnv({ TURN_URLS: "turn:t.example:3478" }, w), "p1");
  const badUrl = iceServersFor(loadVoiceIceEnv({ TURN_URLS: "http://x", TURN_USERNAME: "u", TURN_CREDENTIAL: "c" }, w), "p1");
  check("ICE: TURN without credentials or with a bad URL is dropped with a warning (STUN kept)", bad.length === 1 && badUrl.length === 1 && warns.length === before + 2, warns.slice(before).join(" | "));
}

console.log(failures ? `\n${failures} check(s) FAILED` : "\nAll social checks passed.");
process.exit(failures ? 1 : 0);
