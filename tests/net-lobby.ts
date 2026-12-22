/**
 * Lobby role selection, voice-chat permissions and hunter-proximity levels over
 * the real protocol:  npm run test:net-lobby
 *
 * Starts its own server with TEST_HOOKS=1 (port LOBBY_PORT, default 2579). SDK
 * clients stand in for browsers: they pick roles, exchange (fake) WebRTC
 * signals through the server and read the voice peer lists and dread levels
 * the server sends. Real audio over WebRTC is covered by tests/browser-voice.ts.
 */
import { Client, type Room } from "@colyseus/sdk";
import { spawn } from "node:child_process";
import {
  BALANCE, Button, ClientMessage, FAST_TEST_TIMING, PROXIMITY, ROOM_NAME, TESTING_SHORT_TIMERS, VOICE, dreadLevel, initPhysics, type NetRoomState,
} from "@niddynight/shared";
import { NetBot, sleep } from "./support/netBot.js";

const PORT = Number(process.env.LOBBY_PORT ?? 2579);
const URL = `ws://127.0.0.1:${PORT}`;
await initPhysics();

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
async function waitFor(pred: () => boolean, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (pred()) return true;
    await sleep(25);
  }
  return pred();
}
type R = Room<any, NetRoomState>;

const server = spawn(process.execPath, ["--import", "tsx", "--conditions=source", "server/src/index.ts"], {
  env: { ...process.env, PORT: String(PORT), HOST: "127.0.0.1", TEST_HOOKS: "1", SIMULATED_LATENCY_MS: "0" },
  stdio: ["ignore", "pipe", "pipe"],
});
await new Promise<void>((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error("server did not start")), 15000);
  server.stdout.on("data", (d: Buffer) => { if (d.toString().includes("listening")) { clearTimeout(timer); resolve(); } });
});

/** A fresh room of `n` bots (nobody has picked a role). */
async function room(n: number, extra: Record<string, unknown> = {}): Promise<NetBot[]> {
  const host = (await new Client(URL).create(ROOM_NAME, { name: "P0", fastRound: true, ...extra })) as R;
  const bots = [new NetBot("P0", host)];
  for (let i = 1; i < n; i++) bots.push(new NetBot(`P${i}`, (await new Client(URL).joinById(host.roomId, { name: `P${i}` })) as R));
  await Promise.all(bots.map((b) => b.init()));
  return bots;
}
const pickOf = (viewer: NetBot, id: string) => viewer.room.state.players.get(id)?.pick ?? "?";
const picksSeenAlike = (bots: NetBot[]) => {
  const views = bots.map((v) => bots.map((b) => `${b.id}:${pickOf(v, b.id)}`).join(","));
  return views.every((x) => x === views[0]);
};
const latestPeers = (b: NetBot) => (b.voicePeers.at(-1) ?? []).join(",");
const idsOf = (bots: NetBot[]) => bots.map((b) => b.id).sort().join(",");
const noticesOf = (b: NetBot, code: string) => b.notices.filter((n) => n.code === code).length;
const leaveAll = async (bots: NetBot[]) => { for (const b of bots) if (b.room.connection.isOpen) await b.room.leave(true); };

try {
  // =================================================================== roles
  section("Role selection");
  {
    const b = await room(5);
    const [A, B, C, D, E] = b as [NetBot, NetBot, NetBot, NetBot, NetBot];
    check("everyone starts without a role", b.every((x) => pickOf(A, x.id) === ""));
    B.setReady(false);
    B.room.send(ClientMessage.Ready, true); // straight to the server, no pick first
    await waitFor(() => noticesOf(B, "pick_role") > 0, 1500);
    check("ready without a pick is refused (notice: pick a role)", noticesOf(B, "pick_role") === 1 && A.room.state.players.get(B.id)?.ready === false);

    A.pickRole("hunter");
    await waitFor(() => b.every((v) => pickOf(v, A.id) === "hunter"), 2000);
    check("a hunter pick reaches every client", b.every((v) => pickOf(v, A.id) === "hunter"));
    B.pickRole("hunter");
    await waitFor(() => noticesOf(B, "hunter_taken") > 0, 1500);
    await sleep(150);
    check("the hunter slot is exclusive: a second request is refused with a notice", noticesOf(B, "hunter_taken") === 1 && pickOf(A, B.id) === "" && pickOf(A, A.id) === "hunter");

    // Switching frees the slot for someone else.
    A.pickRole("survivor");
    await waitFor(() => pickOf(B, A.id) === "survivor", 1500);
    B.pickRole("hunter");
    await waitFor(() => b.every((v) => pickOf(v, B.id) === "hunter"), 1500);
    check("switching to survivor frees the slot; another player takes it", pickOf(C, A.id) === "survivor" && pickOf(C, B.id) === "hunter");

    // Simultaneous requests: three players ask in the same instant; exactly one gets it.
    B.pickRole("survivor");
    await waitFor(() => pickOf(A, B.id) === "survivor", 1500);
    const takenBefore = [C, D, E].map((x) => noticesOf(x, "hunter_taken"));
    C.pickRole("hunter"); D.pickRole("hunter"); E.pickRole("hunter");
    await sleep(500);
    const hunters = b.filter((x) => pickOf(A, x.id) === "hunter");
    const refused = [C, D, E].filter((x, i) => noticesOf(x, "hunter_taken") > takenBefore[i]!).length;
    check("simultaneous hunter requests: exactly one wins, the others are told it's taken", hunters.length === 1 && refused === 2, hunters.map((x) => x.name).join(","));
    check("every client sees the same picks", picksSeenAlike(b));
    const winner = hunters[0]!;

    // The hunter leaving frees the slot.
    const others = b.filter((x) => x !== winner);
    await winner.room.leave(true);
    await waitFor(() => !A.room.state.players.get(winner.id), 2000);
    const free = others.every((v) => { let any = false; v.room.state.players.forEach((p) => { if (p.pick === "hunter") any = true; }); return !any; });
    check("the hunter leaving frees the slot for everyone", free);

    // Changing your name: cleaned like at joining, seen by everyone, junk ignored.
    const named = others[0]!, nameSeen = () => others.map((v) => v.room.state.players.get(named.id)?.name);
    named.room.send(ClientMessage.Rename, "  New\u0007 name that is far too long  ");
    const cleaned = "New name that is";
    const renamed = await waitFor(() => nameSeen().every((x) => x === cleaned), 1500);
    for (const junk of ["", "   ", 7, { name: "x" }, null]) named.room.send(ClientMessage.Rename, junk);
    await sleep(300);
    check("a new name is cleaned and seen by everyone; empty or invalid ones change nothing", renamed && nameSeen().every((x) => x === cleaned), nameSeen().join(","));

    // Invalid assignments are ignored.
    const loser = others.find((x) => pickOf(A, x.id) === "")!;
    loser.room.send(ClientMessage.PickRole, "spectator");
    loser.room.send(ClientMessage.PickRole, { role: "hunter" });
    loser.room.send(ClientMessage.PickRole, 7);
    await sleep(300);
    check("invalid role requests change nothing", pickOf(A, loser.id) === "" && loser.room.connection.isOpen);

    // Start rules: everyone must pick, exactly one hunter.
    others.forEach((x) => x.setReady(true)); // anyone without a pick picks survivor first
    await sleep(800);
    check("four ready survivors and no hunter: no match", A.room.state.phase === "lobby" && others.every((x) => pickOf(A, x.id) === "survivor"));
    others[0]!.pickRole("hunter");
    const counting = await waitFor(() => A.room.state.phase === "countdown", 2000);
    check("one of them picks hunter: the countdown starts", counting);
    others[1]!.pickRole("survivor"); // no-op, already survivor
    others[0]!.pickRole("survivor");
    const cancelled = await waitFor(() => A.room.state.phase === "lobby", 1500);
    check("the hunter switching during the countdown cancels it", cancelled);
    others[0]!.pickRole("hunter");
    const live = await waitFor(() => others.every((x) => x.room.state.phase === "preparation"), (BALANCE.match.countdownTicks / 60) * 1000 + 3000);
    const roles = others.map((x) => A.room.state.players.get(x.id)?.role);
    check("the match starts with the picker as hunter, the rest survivors", live && roles[0] === "hunter" && roles.slice(1).every((r) => r === "survivor"), roles.join(","));
    named.room.send(ClientMessage.Rename, "Too late");
    others[1]!.pickRole("hunter");
    await waitFor(() => noticesOf(others[1]!, "role_locked") > 0, 1500);
    check("names are locked during a match", nameSeen().every((x) => x === cleaned), nameSeen().join(","));
    check("roles are locked during a match", noticesOf(others[1]!, "role_locked") === 1 && pickOf(A, others[1]!.id) === "survivor");
    await leaveAll(b);
  }

  // =================================================================== voice
  section("Voice permissions (signalling relay)");
  {
    const b = await room(5);
    const [H, S1, S2, S3, S4] = b as [NetBot, NetBot, NetBot, NetBot, NetBot];
    const createdAt = Date.now();
    H.pickRole("hunter");
    await waitFor(() => b.every((x) => x.voicePeers.length > 0 && latestPeers(x) === idsOf(b.filter((y) => y !== x))), 3000);
    check("lobby: everyone may talk to everyone", b.every((x) => latestPeers(x) === idsOf(b.filter((y) => y !== x))));

    // Signals between allowed pairs are relayed with the sender filled in by the server.
    const before = S1.voiceSignals.length;
    H.room.send(ClientMessage.VoiceSignal, { to: S1.id, kind: "offer", sdp: "v=0 fake-offer", from: S2.id });
    await waitFor(() => S1.voiceSignals.length > before, 1500);
    const got = S1.voiceSignals.at(-1);
    check("lobby: hunter → survivor offer relayed, sender stamped by the server (not spoofable)", got?.kind === "offer" && got.from === H.id && (got as { sdp?: string }).sdp === "v=0 fake-offer");
    S1.room.send(ClientMessage.VoiceSignal, { to: H.id, kind: "ice", candidates: ["candidate:1 1 udp 1 10.0.0.1 5000 typ host"] });
    await waitFor(() => H.voiceSignals.some((s) => s.kind === "ice" && s.from === S1.id), 1500);
    check("lobby: ICE candidates relayed back", H.voiceSignals.some((s) => s.kind === "ice" && s.from === S1.id));

    // Mic state is public.
    S2.room.send(ClientMessage.VoiceMic, "muted");
    S3.room.send(ClientMessage.VoiceMic, "blocked");
    S4.room.send(ClientMessage.VoiceMic, "shouting");
    await waitFor(() => H.room.state.players.get(S2.id)?.mic === "muted", 1500);
    check("mic state (muted / no permission) is shown to everyone; junk ignored",
      b.every((v) => v.room.state.players.get(S2.id)?.mic === "muted" && v.room.state.players.get(S3.id)?.mic === "blocked" && v.room.state.players.get(S4.id)?.mic === "off"));

    // A dropped player leaves everyone's list; reconnecting brings them back and re-sends their own list.
    await sleep(Math.max(0, 5500 - (Date.now() - createdAt))); // the SDK only auto-reconnects to rooms up 5 s or more
    const listsBefore = S4.voicePeers.length;
    void S4.room.leave(false);
    await waitFor(() => H.room.state.players.get(S4.id)?.connected === false, 4000);
    const out = await waitFor(() => latestPeers(H) === idsOf([S1, S2, S3]), 1500);
    const back = await waitFor(() => H.room.state.players.get(S4.id)?.connected === true, 8000);
    const restored = await waitFor(() => latestPeers(H) === idsOf([S1, S2, S3, S4]) && S4.voicePeers.length > listsBefore && latestPeers(S4) === idsOf([H, S1, S2, S3]), 2000);
    check("disconnect: removed from the others' lists; reconnect: restored, own list re-sent", out && back && restored);

    // Round: survivors only.
    b.forEach((x) => x.setReady(true));
    await waitFor(() => b.every((x) => x.room.state.phase === "preparation"), (BALANCE.match.countdownTicks / 60) * 1000 + 4000);
    const team = await waitFor(() => latestPeers(H) === "" && [S1, S2, S3, S4].every((s) => latestPeers(s) === idsOf([S1, S2, S3, S4].filter((y) => y !== s))), 1500);
    check("in a match: survivors talk to survivors; the hunter has nobody", team, `hunter [${latestPeers(H)}]`);
    const hb = S1.voiceSignals.length, sb = H.voiceSignals.length;
    H.room.send(ClientMessage.VoiceSignal, { to: S1.id, kind: "offer", sdp: "v=0 sneaky" });
    S2.room.send(ClientMessage.VoiceSignal, { to: H.id, kind: "answer", sdp: "v=0 sneaky" });
    S3.room.send(ClientMessage.VoiceSignal, { to: S4.id, kind: "offer", sdp: "v=0 team" });
    await waitFor(() => S4.voiceSignals.some((s) => s.from === S3.id && (s as { sdp?: string }).sdp === "v=0 team"), 1500);
    await sleep(200);
    check("the server refuses hunter ↔ survivor signals in both directions", S1.voiceSignals.length === hb && H.voiceSignals.length === sb);
    check("survivor ↔ survivor signals still relayed", S4.voiceSignals.some((s) => s.from === S3.id));
    H.room.send(ClientMessage.VoiceSignal, { to: S1.id, kind: "bye" });
    await waitFor(() => S1.voiceSignals.length > hb, 1000);
    check("a hang-up (bye) always goes through", S1.voiceSignals.at(-1)?.kind === "bye");

    // Global voice, both ways.
    S1.room.send(ClientMessage.VoiceMode, true);
    const globalOn = await waitFor(() => b.every((x) => x.room.state.voiceGlobal) && latestPeers(H) === idsOf([S1, S2, S3, S4]), 1500);
    check("Global Voice on: everyone hears everyone, all clients see the mode", globalOn && b.every((x) => x.events.some((e) => e.kind === "voice_mode" && e.global === true && e.who === S1.id)));
    const gb = S2.voiceSignals.length;
    H.room.send(ClientMessage.VoiceSignal, { to: S2.id, kind: "offer", sdp: "v=0 global" });
    await waitFor(() => S2.voiceSignals.length > gb, 1500);
    check("Global Voice: hunter ↔ survivor signals relayed", S2.voiceSignals.at(-1)?.from === H.id);
    const S2before = S2.voicePeers.length;
    S1.room.send(ClientMessage.VoiceMode, false);
    await waitFor(() => noticesOf(S1, "voice_cooldown") > 0, 1000);
    check("toggling again straight away: refused (cooldown), mode unchanged", noticesOf(S1, "voice_cooldown") === 1 && H.room.state.voiceGlobal);
    H.room.send(ClientMessage.VoiceMode, false);
    const globalOff = await waitFor(() => b.every((x) => !x.room.state.voiceGlobal) && latestPeers(H) === "" && latestPeers(S2) === idsOf([S1, S3, S4]), 1500);
    check("Global Voice off (by anyone): back to survivors only", globalOff && b.every((x) => x.events.some((e) => e.kind === "voice_mode" && e.global === false)));
    check("lists sent only on change (no flood)", S2.voicePeers.length - S2before <= 2, `${S2.voicePeers.length - S2before} lists`);

    // Malformed signals are dropped; a flood of them disconnects the sender.
    S3.room.send(ClientMessage.VoiceSignal, { to: S4.id, kind: "offer", sdp: "x".repeat(VOICE.maxSdp + 1000) });
    S3.room.send(ClientMessage.VoiceSignal, "junk");
    await sleep(300);
    S3.room.send(ClientMessage.VoiceSignal, { to: S4.id, kind: "offer", sdp: "o".repeat(VOICE.maxSdp) });
    await waitFor(() => S4.voiceSignals.some((s) => (s as { sdp?: string }).sdp?.length === VOICE.maxSdp), 1500);
    check("the largest allowed SDP gets through the transport", S4.voiceSignals.some((s) => (s as { sdp?: string }).sdp?.length === VOICE.maxSdp));
    check("malformed signals: dropped, sender still connected", S3.room.connection.isOpen && !S4.voiceSignals.some((s) => (s as { sdp?: string }).sdp?.length === VOICE.maxSdp + 1000), `open ${S3.room.connection.isOpen}`);
    await leaveAll(b);
  }

  // =================================================================== dread
  section("Hunter proximity (dread levels)");
  {
    const b = await room(4);
    const [H, S1, S2, S3] = b as [NetBot, NetBot, NetBot, NetBot];
    H.pickRole("hunter");
    await waitFor(() => pickOf(S1, H.id) === "hunter", 1500);
    b.forEach((x) => x.setReady(true));
    await waitFor(() => b.every((x) => x.room.state.phase === "active"), ((BALANCE.match.countdownTicks + FAST_TEST_TIMING.preparationTicks) / 60) * 1000 + 5000);
    await Promise.all(b.map((x) => x.settle(10)));
    check("in the lobby and at the start, nobody gets a level (all far apart)", b.every((x) => x.dread.every((l) => l === 0)), b.map((x) => x.dread.join("/")).join(" "));

    // Put the survivors at known spots, then walk the hunter toward S1.
    const base: [number, number, number] = [-4, 0.1, 6];
    const tp = async (bot: NetBot, at: [number, number, number]) => {
      const seq = bot.server.spawnSeq;
      bot.room.send(ClientMessage.TestTeleport, at);
      await waitFor(() => bot.server.spawnSeq !== seq, 1500);
      await bot.settle(4);
    };
    await tp(S1, base);
    await tp(S2, [base[0] + 40, 0.1, base[2]]);
    await tp(S3, [base[0] - 30, 0.1, base[2] - 30]);
    const seen: Array<[number, number]> = [];
    for (const d of [30, 20, 14, 9, 5, 2]) {
      await tp(H, [base[0], 0.1, base[2] + d]);
      await sleep(250);
      const real = Math.hypot(H.server.x - S1.server.x, H.server.y - S1.server.y, H.server.z - S1.server.z);
      seen.push([d, S1.dread.at(-1) ?? 0]);
      if ((S1.dread.at(-1) ?? 0) !== dreadLevel(real)) check(`level at ${d} m matches the authoritative distance`, false, `${S1.dread.at(-1)} vs ${dreadLevel(real)} at ${real.toFixed(2)} m`);
    }
    const levels = seen.map((s) => s[1]);
    check("dread rises as the hunter approaches (30 → 2 m)", levels[0] === 0 && levels.every((l, i) => i === 0 || l >= levels[i - 1]!) && levels.at(-1) === PROXIMITY.levels, seen.map(([d, l]) => `${d}m:${l}`).join(" "));
    check("only levels are sent (no positions or distances)", S1.dread.every((l) => Number.isInteger(l) && l >= 0 && l <= PROXIMITY.levels));
    check("a far survivor gets nothing; the hunter never gets a level", S2.dread.every((l) => l === 0) && H.dread.length === 0, `S2 ${S2.dread.join("/")} H ${H.dread.join("/")}`);

    // Rate limit: the hunter sprinting past several level boundaries within a few ticks sends at most one update per interval.
    const n0 = S1.dread.length;
    const t0 = Date.now();
    for (const d of [3, 12, 4, 15, 5, 11, 6]) H.room.send(ClientMessage.TestTeleport, [base[0], 0.1, base[2] + d]);
    await sleep(400);
    const sent = S1.dread.length - n0;
    const maxRate = Math.ceil(((Date.now() - t0) / 1000) * (60 / PROXIMITY.minIntervalTicks)) + 1;
    check("updates are rate-limited", sent <= maxRate, `${sent} updates in ${Date.now() - t0} ms (max ${maxRate})`);

    // Standing still: no further messages.
    await tp(H, [base[0], 0.1, base[2] + 8]);
    await sleep(300);
    const steady = S1.dread.length;
    await sleep(600);
    const dist = Math.hypot(H.server.x - S1.server.x, H.server.y - S1.server.y, H.server.z - S1.server.z);
    check("no change, no messages", S1.dread.length === steady && S1.dread.at(-1) === dreadLevel(dist), `${S1.dread.length - steady} extra, level ${S1.dread.at(-1)}`);

    // Reconnecting re-sends the current level.
    const before = S1.dread.length;
    void S1.room.leave(false);
    await waitFor(() => H.room.state.players.get(S1.id)?.connected === false, 4000);
    await waitFor(() => H.room.state.players.get(S1.id)?.connected === true, 8000);
    await waitFor(() => S1.dread.length > before, 1500);
    check("reconnecting: the current level is sent again", S1.dread.length > before && S1.dread.at(-1)! > 0, `${S1.dread.at(-1)}`);

    // The hunter moves away: back to zero.
    await tp(H, [base[0], 0.1, base[2] + 35]);
    await waitFor(() => S1.dread.at(-1) === 0, 1500);
    check("the hunter moves away: back to zero", S1.dread.at(-1) === 0);

    // The hunter leaving ends the round: no hunter, zero.
    await tp(H, [base[0], 0.1, base[2] + 4]);
    await waitFor(() => (S1.dread.at(-1) ?? 0) > 0, 1500);
    await H.room.leave(true);
    const zero = await waitFor(() => S1.dread.at(-1) === 0 && S1.room.state.phase === "ended", 2000);
    check("the hunter leaving: the effect ends", zero && S1.room.state.phase === "ended", `${S1.dread.slice(-4).join("/")} ${S1.room.state.phase}`);
    await leaveAll(b);
  }

  // =================================================================== testing branch: room switches
  section("Testing branch: Short timers and round time limit switches");
  {
    const T = TESTING_SHORT_TIMERS;
    // A normal room (no fast test timing), so the real head start and round limit apply.
    const b = await room(2, { fastRound: false });
    const [H, S] = b as [NetBot, NetBot];
    check("a new room: short timers off, round time limit on", b.every((x) => !x.room.state.shortTimers && x.room.state.timeLimit));
    S.room.send(ClientMessage.ShortTimers, true);
    const on = await waitFor(() => b.every((x) => x.room.state.shortTimers && x.events.some((e) => e.kind === "room_setting" && e.setting === "short_timers" && e.on === true && e.who === S.id)), 1500);
    check("anyone can switch short timers on in the lobby; everyone sees it and who did it", on);
    S.room.send(ClientMessage.TimeLimit, false);
    await waitFor(() => noticesOf(S, "setting_cooldown") === 1, 1000);
    check("switching again straight away: refused (cooldown)", noticesOf(S, "setting_cooldown") === 1 && H.room.state.timeLimit);

    H.pickRole("hunter");
    await waitFor(() => pickOf(S, H.id) === "hunter", 1500);
    b.forEach((x) => x.setReady(true));
    await waitFor(() => b.every((x) => x.room.state.phase === "preparation"), (BALANCE.match.countdownTicks / 60) * 1000 + 4000);
    const st = H.room.state;
    const prep = st.phaseEndsTick - st.tick;
    check("short timers: the head start is short", st.phase === "preparation" && prep <= T.preparationTicks && prep > T.preparationTicks - 60, `${prep} ticks`);
    await sleep(1100); // past the per-player switch cooldown
    S.room.send(ClientMessage.ShortTimers, false);
    await waitFor(() => noticesOf(S, "setting_locked") === 1, 1000);
    check("mid-round the switches are refused and stay as they were", noticesOf(S, "setting_locked") === 1 && b.every((x) => x.room.state.shortTimers));
    await waitFor(() => b.every((x) => x.room.state.phase === "active"), (prep / 60) * 1000 + 3000);
    const left = st.phaseEndsTick - st.tick;
    check("time limit on (the default): the round has the normal limit", st.phase === "active" && left > BALANCE.match.roundTicks - 5 * 60 && left <= BALANCE.match.roundTicks, `${left} ticks`);
    await H.tick(Button.Ability1, 0);
    await H.tick(0, 0);
    const readyAt = () => H.seen(H.id)?.abilityReadyTick ?? 0;
    await waitFor(() => H.scans.length === 1 && readyAt() > 0, 1500);
    const scanCd = readyAt() - st.tick;
    check("short timers: the scan cooldown is short", scanCd > T.scanCooldownTicks - 60 && scanCd <= T.scanCooldownTicks, `${scanCd} ticks`);
    await H.tick(Button.Ability2, 0);
    await waitFor(() => (H.server.skillCd ?? 0) > 0, 1500);
    const slamCd = H.server.skillCd ?? 0;
    check("short timers: the slam cooldown is short (the hunter's body uses the quick slam)", slamCd > T.slamCooldownTicks - 60 && slamCd <= T.slamCooldownTicks, `${slamCd} ticks`);
    await leaveAll(b);
  }
  {
    // Both switches off: the normal head start, then no time limit (the release tick is sent for the count-up clock).
    const b = await room(2, { fastRound: false });
    const [H, S] = b as [NetBot, NetBot];
    H.room.send(ClientMessage.TimeLimit, false);
    check("the time limit switch (by anyone): off for everyone", await waitFor(() => b.every((x) => !x.room.state.timeLimit && x.events.some((e) => e.kind === "room_setting" && e.setting === "time_limit" && e.on === false)), 1500));
    H.pickRole("hunter");
    await waitFor(() => pickOf(S, H.id) === "hunter", 1500);
    b.forEach((x) => x.setReady(true));
    await waitFor(() => b.every((x) => x.room.state.phase === "preparation"), (BALANCE.match.countdownTicks / 60) * 1000 + 4000);
    const st = H.room.state;
    const prep = st.phaseEndsTick - st.tick;
    check("switches off: the normal head start", prep <= BALANCE.match.preparationTicks && prep > BALANCE.match.preparationTicks - 60, `${prep} ticks`);
    await waitFor(() => b.every((x) => x.room.state.phase === "active"), (prep / 60) * 1000 + 3000);
    check("time limit off: no limit (the release tick is sent for the count-up clock)", st.phase === "active" && st.phaseEndsTick <= st.tick, `ends ${st.phaseEndsTick}, now ${st.tick}`);
    await leaveAll(b);
  }
  {
    // Teammates on the minimap: a room switch like the others, on in a new room, lobby only.
    const b = await room(2);
    const [A, B] = b as [NetBot, NetBot];
    check("a new room: teammates on the map on", b.every((x) => x.room.state.teamMap));
    A.room.send(ClientMessage.TeamMap, false);
    check("the teammates-on-map switch (by anyone): off for everyone, with who did it", await waitFor(() => b.every((x) => !x.room.state.teamMap && x.events.some((e) => e.kind === "room_setting" && e.setting === "team_map" && e.on === false && e.who === A.id)), 1500));
    B.room.send(ClientMessage.TeamMap, "yes");
    await sleep(300);
    check("a non-boolean payload is ignored", b.every((x) => !x.room.state.teamMap));
    await leaveAll(b);
  }

} finally {
  server.kill("SIGTERM");
}

console.log(failures === 0 ? "\nAll lobby / voice / proximity network checks passed." : `\n${failures} lobby / voice / proximity check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
