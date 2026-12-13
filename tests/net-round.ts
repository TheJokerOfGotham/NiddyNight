/**
 * Full rounds over the real protocol:  npm run test:net-round
 *
 * Starts its own servers with TEST_HOOKS=1 (ports ROUND_PORT, default 2573,
 * and ROUND_PORT+1 with 80 ms latency). Rooms use the short test timings
 * (FAST_TEST_TIMING: 3 s head start, 3 s per objective, 2 s rescue...) so a
 * whole round takes about a minute; bots use the teleport hook to get around
 * quickly. Everything else is the real thing: input frames, the server's
 * judgement, state sync to every client.
 *
 *  A. Six players, lobby -> results: head start, objectives (interrupted,
 *     contested, completed), the gate opening, a survivor downed, captured,
 *     reconnecting in the cage, rescued and protected, escapes, a permanent
 *     second capture, survivors' win with the right results, back to the lobby.
 *  B. Disconnects in every phase: countdown, head start (hunter), active
 *     (while working, downed, captured; the last survivor), results.
 *  C. The same core flow with 80 ms latency and 5% of input messages lost.
 *  D. Hunter wins: everyone captured; time runs out without an escape.
 */
import { Client, type Room } from "@colyseus/sdk";
import { spawn, type ChildProcess } from "node:child_process";
import {
  BALANCE, Button, ClientMessage, FAST_TEST_TIMING, FARM_MAP, NO_PROP, ROOM_NAME, initPhysics, type NetRoomState, type Vec3,
} from "@niddynight/shared";
import { NetBot, sleep } from "./support/netBot.js";

const PORT = Number(process.env.ROUND_PORT ?? 2573);
const T = FAST_TEST_TIMING;
const sites = FARM_MAP.round;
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

async function startServer(port: number, latency: number): Promise<ChildProcess> {
  const server = spawn(process.execPath, ["--import", "tsx", "--conditions=source", "server/src/index.ts"], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", TEST_HOOKS: "1", SIMULATED_LATENCY_MS: String(latency) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start")), 15000);
    server.stdout!.on("data", (d: Buffer) => { if (d.toString().includes("listening")) { clearTimeout(timer); resolve(); } });
  });
  return server;
}

/** A room with `n` bots; the first asks to be the hunter. */
async function room(url: string, n: number, names: string[] = [], extra: Record<string, unknown> = {}): Promise<NetBot[]> {
  const host = (await new Client(url).create(ROOM_NAME, { name: names[0] ?? "Hunter", preferHunter: true, fastRound: true, ...extra })) as R;
  const bots = [new NetBot(names[0] ?? "Hunter", host)];
  for (let i = 1; i < n; i++) {
    const name = names[i] ?? `S${i}`;
    bots.push(new NetBot(name, (await new Client(url).joinById(host.roomId, { name })) as R));
  }
  await Promise.all(bots.map((b) => b.init()));
  return bots;
}

async function startRound(bots: NetBot[]): Promise<boolean> {
  bots.forEach((b) => b.setReady(true));
  return waitFor(() => bots.every((b) => b.room.state.phase === "preparation"), 6000);
}
const goLive = (bots: NetBot[]) => waitFor(() => bots.every((b) => b.room.state.phase === "active"), (T.preparationTicks / 60) * 1000 + 3000);

/** Teleport (test hook) and wait until the server has moved us and we've settled. */
async function tp(b: NetBot, at: Vec3, dx = 0, dz = 0): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0] + dx, at[1], at[2] + dz]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}
/** A status as each client knows it: exact for the team, the coarse public one for the hunter. */
const statusOn = (bots: NetBot[], id: string) => bots.map((b) => { const v = b.seen(id); return !v ? "gone" : v.hasTeam ? v.status : `public:${v.publicStatus}`; });
const coarse = (s: string) => `public:${s === "active" || s === "downed" ? "in_play" : s}`;
/** Everyone agrees on a status: survivors see it exactly, the hunter sees only its public form (downed = "in play"). */
const everyone = (bots: NetBot[], id: string, s: string) => statusOn(bots, id).every((x) => x === s || x === coarse(s));

/** Hunter downs a (disguised) survivor: approach, swing until downed. */
async function down(h: NetBot, v: NetBot): Promise<void> {
  for (let i = 0; i < 6 && v.server.status === "active"; i++) {
    await tp(h, [v.server.x, 0, v.server.z + 1.6]);
    const aim = h.aimAtPlayer(v.id);
    await h.swing(aim.yaw, aim.pitch);
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 120);
  }
}
/** Hunter captures a downed survivor (hold E next to them). */
async function capture(h: NetBot, v: NetBot): Promise<boolean> {
  await tp(h, [v.server.x, 0, v.server.z + 1.4]);
  const aim = h.aimAtPlayer(v.id);
  for (let i = 0; i < ((T.captureTicks / 60) * 30 + 15) && v.server.status === "downed"; i++) await h.tick(Button.Interact, aim.yaw, aim.pitch);
  await h.tick(0, aim.yaw);
  return waitFor(() => v.server.status === "captured" || v.server.status === "eliminated", 2000);
}
/** A survivor disguises as the nearest copyable prop of a type. */
async function disguise(s: NetBot, type: string, near: [number, number]): Promise<boolean> {
  const p = FARM_MAP.props.filter((q) => q.type === type).sort((a, b) => Math.hypot(a.pos[0] - near[0], a.pos[2] - near[1]) - Math.hypot(b.pos[0] - near[0], b.pos[2] - near[1]))[0]!;
  await tp(s, [p.pos[0] + 1.8, 0, p.pos[2]]);
  const r = await s.transform(p.id, { force: true });
  return r.ok;
}

const servers: ChildProcess[] = [];
try {
  servers.push(await startServer(PORT, 0));
  const URL = `ws://127.0.0.1:${PORT}`;

  // =================================================================== A. full round
  section("A. Full six-player round, lobby to results");
  const all = await room(URL, 6);
  const [H, S1, S2, S3, S4, S5] = all as [NetBot, NetBot, NetBot, NetBot, NetBot, NetBot];
  const survivors = all.slice(1);
  check("six players in the lobby", H.room.state.players.size === 6 && H.room.state.phase === "lobby");
  const prep = await startRound(all);
  check("all ready: the round starts with the survivors' head start", prep && H.server.role === "hunter" && survivors.every((s) => s.server.role === "survivor" && s.server.status === "active"));
  const timers = all.map((b) => b.room.state.phaseEndsTick);
  check("every client has the same server-owned phase timer", timers.every((t) => t === timers[0]) && timers[0]! > H.room.state.tick);
  // Gate closed: standing in the escape zone does nothing.
  const zone = sites.escape.zone;
  const inZone: Vec3 = [(zone.minX + zone.maxX) / 2, 0, (zone.minZ + zone.maxZ) / 2];
  const transformedInPrep = await disguise(S5, "drum", [-6.5, 3]);
  check("survivors can disguise during the head start", transformedInPrep);
  const live = await goLive(all);
  check("the round goes live for everyone after the head start", live && all.every((b) => b.events.some((e) => e.kind === "hunter_released")));
  await tp(S5, inZone);
  for (let i = 0; i < 120; i++) await S5.tick(0, 0);
  check("escape refused while the gate is closed", S5.server.status === "active" && !H.room.state.escapeOpen);

  // Objectives: fuse box (S1), generator (S2, interrupted once), auger (S3 + S4 contesting).
  const [fuse, gen, auger] = sites.objectives as [typeof sites.objectives[0], typeof sites.objectives[0], typeof sites.objectives[0]];
  await Promise.all([tp(S1, fuse.stand), tp(S2, gen.stand), tp(S3, auger.stand), tp(S4, auger.stand, 0.4, 0.2)]);
  // S2 works 1 s, steps away (interrupted, progress kept).
  await S2.hold(30);
  await tp(S2, gen.stand, -3); // stepping away mid-channel, out of range (E still held right after)
  await S2.hold(10);
  await S2.tick(0, 0);
  await sleep(250);
  const p1 = H.room.state.objectives.at(1)!.progress;
  await S2.hold(30); // E held, but off the station: nothing happens
  await S2.tick(0, 0);
  await sleep(250);
  const kept = H.room.state.objectives.at(1)!.progress;
  check("moving off an objective interrupts it and keeps the progress", p1 > 0.2 && Math.abs(kept - p1) < 0.01 && S2.server.action === "" && !H.room.state.objectives.at(1)!.busy,
    `progress ${(p1 * 100).toFixed(0)}% -> ${(kept * 100).toFixed(0)}%`);
  await tp(S2, gen.stand);
  await S2.tick(0, 0);
  const workAll = (ticks: number) => Promise.all([S1.hold(ticks), S2.hold(ticks), S3.hold(ticks), S4.hold(ticks)]);
  const contestedAt = workAll(10);
  await sleep(200);
  const auger3 = S1.seen(S3.id)!.action, auger4 = S1.seen(S4.id)!.action;
  await contestedAt;
  check("two survivors on one station: only one of them works it", [auger3, auger4].filter((a) => a === "objective").length === 1, `S3 ${auger3 || "-"}, S4 ${auger4 || "-"}`);
  check("everyone sees a station being worked (it's a risk)", all.every((b) => b.room.state.objectives.at(0)!.busy || b.room.state.objectives.at(0)!.progress > 0));
  await workAll((T.objectiveWorkTicks / 60) * 30 + 10);
  const opened = await waitFor(() => all.every((b) => b.room.state.escapeOpen && b.room.state.objectivesDone === 3), 3000);
  check("three objectives done: the gate opens for everyone, survivors are told", opened && survivors.every((s) => s.events.some((e) => e.kind === "escape_open")), `objectives ${H.room.state.objectivesDone}/${BALANCE.objectives.required}`);

  // S1: disguised, downed, captured.
  await disguise(S1, "barrel", [13.4, 5.2]);
  await down(H, S1);
  const downed = await waitFor(() => everyone(all, S1.id, "downed"), 2000);
  check("three hits down the survivor for everyone; the copy stays", downed && S1.server.prop !== NO_PROP);
  check("teammates are told someone is down (the hunter isn't)", S3.events.some((e) => e.kind === "downed" && e.who === S1.id) && !H.events.some((e) => e.kind === "downed"));
  const captured = await capture(H, S1);
  const sp = S1.server;
  const area = sites.holding.area;
  check("the hunter captures them: into the barn cage, copy removed", captured && everyone(all, S1.id, "captured") && sp.prop === NO_PROP && sp.x > area.minX && sp.x < area.maxX && sp.z > area.minZ && sp.z < area.maxZ);
  // Reconnect while captured.
  void S1.room.leave(false);
  const dropped = await waitFor(() => H.seen(S1.id)?.connected === false, 4000);
  const back = await waitFor(() => H.seen(S1.id)?.connected === true, 8000);
  await sleep(300);
  check("reconnecting while captured: same player, still in the cage, no duplicates", dropped && back && H.room.state.players.size === 6 && everyone(all, S1.id, "captured"));

  // S4 rescues S1.
  await tp(S4, sites.holding.lock.stand);
  await S4.hold((T.rescueTicks / 60) * 30 + 10);
  const rescued = await waitFor(() => everyone(all, S1.id, "active"), 2000);
  check("a teammate rescues them at the cage lock: back with reduced health", rescued && S1.server.health === BALANCE.rescue.health && S1.server.protectedUntil > H.room.state.tick - 120);
  await S1.settle(6);
  const hp = S1.server.health;
  await tp(H, [S1.server.x, 0, S1.server.z + 1.5]);
  const aim = H.aimAtPlayer(S1.id);
  await H.swing(aim.yaw, aim.pitch);
  await sleep(300);
  check("the rescued survivor is protected for a moment", S1.server.health === hp);

  // Escapes: S2, S3, S4, S5 go through the gate.
  await Promise.all([S2, S3, S4, S5].map((s, i) => tp(s, inZone, (i % 2) * 0.8 - 0.4, Math.floor(i / 2) * 0.8 - 0.4)));
  await Promise.all([S2, S3, S4, S5].map(async (s) => { for (let i = 0; i < (T.escapeTicks / 60) * 30 + 20; i++) await s.tick(0, 0); }));
  const esc = await waitFor(() => [S2, S3, S4, S5].every((s) => everyone(all, s.id, "escaped")), 3000);
  check("four survivors escape through the open gate", esc && [S2, S3, S4, S5].every((s) => !s.server.alive));
  check("the round goes on while a survivor is still in play", H.room.state.phase === "active");
  // S1 gets downed and captured again: the second capture is permanent -> nobody left in play.
  await sleep((BALANCE.rescue.protectionTicks / 60) * 1000);
  await disguise(S1, "barrel", [13.4, 5.2]);
  await down(H, S1);
  await capture(H, S1);
  const over = await waitFor(() => all.every((b) => b.room.state.phase === "ended"), 3000);
  const st = H.room.state;
  check("the second capture is permanent; with nobody left in play the round ends", everyone(all, S1.id, "eliminated") && over);
  check("survivors win: results show escapes, captures, objectives and duration", st.winner === "survivors" && st.result === "escaped" && st.escapedCount === 4 && st.capturedCount === 1 && st.objectivesDone === 3 && st.roundSeconds > 10,
    `winner ${st.winner}, escaped ${st.escapedCount}, captured ${st.capturedCount}, objectives ${st.objectivesDone}, ${st.roundSeconds} s`);
  const resultsSame = all.filter((b) => b.room.connection.isOpen).every((b) => b.room.state.winner === st.winner && b.room.state.escapedCount === 4);
  check("every client gets the same results", resultsSame);
  const lobby = await waitFor(() => all.every((b) => b.room.state.phase === "lobby"), (T.endedHoldTicks / 60) * 1000 + 3000);
  let reset = true;
  H.room.state.players.forEach((p, id) => { const v = H.seen(id)!; if (v.status !== "none" || p.role !== "none" || !p.alive || v.prop !== NO_PROP) reset = false; });
  check("after the results everyone is back in the lobby, fully reset", lobby && reset && !H.room.state.escapeOpen && H.room.state.objectivesDone === 0);
  for (const b of all) await b.room.leave(true);

  // =================================================================== B. disconnects
  section("B. Disconnects in every phase");
  {
    const b = await room(URL, 4);
    b.forEach((x) => x.setReady(true));
    await waitFor(() => b[0]!.room.state.phase === "countdown", 3000);
    await b[3]!.room.leave(true);
    const back = await waitFor(() => b[0]!.room.state.phase === "lobby", 2000);
    check("countdown: a player leaving cancels the start", back);
    for (const x of b.slice(0, 3)) await x.room.leave(true);
  }
  {
    const b = await room(URL, 4);
    await startRound(b);
    await b[0]!.room.leave(true); // the hunter, during the head start
    const ended = await waitFor(() => b[1]!.room.state.phase === "ended", 3000);
    check("head start: the hunter leaving ends the round, survivors win", ended && b[1]!.room.state.result === "hunter_left" && b[1]!.room.state.winner === "survivors");
    for (const x of b.slice(1)) await x.room.leave(true);
  }
  {
    const b = await room(URL, 5);
    const [h, w, d, c, last] = b as [NetBot, NetBot, NetBot, NetBot, NetBot];
    await startRound(b);
    await goLive(b);
    // Leaving while working an objective.
    await tp(w, fuse.stand);
    await w.hold(20);
    const wasBusy = h.room.state.objectives.at(0)!.busy;
    await w.room.leave(true);
    await sleep(300);
    check("active: leaving while working frees the station and keeps its progress", wasBusy && !h.room.state.objectives.at(0)!.busy && h.room.state.objectives.at(0)!.progress > 0);
    // Reconnecting while downed.
    await disguise(d, "drum", [-6.5, 3]);
    await down(h, d);
    void d.room.leave(false);
    await waitFor(() => h.seen(d.id)?.connected === false, 4000);
    const back = await waitFor(() => h.seen(d.id)?.connected === true, 8000);
    check("reconnecting while downed: still downed, the copy still there", back && d.server.status === "downed" && d.server.prop !== NO_PROP && h.seen(d.id)!.publicStatus === "in_play");
    // Leaving while downed and while captured: no stale player or prop state.
    await d.room.leave(true);
    await sleep(300);
    const stale = !!h.room.state.bodies?.get(d.id) || !!h.room.state.teams?.get(d.id);
    check("leaving while downed leaves no stale player or copy", !h.seen(d.id) && !stale);
    await disguise(c, "barrel", [13.4, 5.2]);
    await down(h, c);
    await capture(h, c);
    await c.room.leave(true);
    await sleep(300);
    check("leaving while captured empties the cage slot", !h.seen(c.id) && h.room.state.phase === "active");
    // The last survivor leaves.
    await last.room.leave(true);
    const ended = await waitFor(() => h.room.state.phase === "ended", 3000);
    check("the last survivor leaving ends the round", ended && h.room.state.result === "not_enough_players");
    // Leaving during the results doesn't break the return to the lobby.
    const lobby = await waitFor(() => h.room.state.phase === "lobby", (T.endedHoldTicks / 60) * 1000 + 3000);
    check("results: the room still returns to the lobby", lobby);
    await h.room.leave(true);
  }

  // =================================================================== C. latency and loss
  section("C. 80 ms latency, 5% of input messages lost");
  servers.push(await startServer(PORT + 1, 80));
  {
    const b = await room(`ws://127.0.0.1:${PORT + 1}`, 4);
    const [h, x, y, z] = b as [NetBot, NetBot, NetBot, NetBot];
    for (const s of [x, y, z]) s.dropRate = 0.05;
    await startRound(b);
    await goLive(b);
    await Promise.all([tp(x, fuse.stand), tp(y, gen.stand), tp(z, auger.stand)]);
    await Promise.all([x, y, z].map((s) => s.hold((T.objectiveWorkTicks / 60) * 30 + 40)));
    const open = await waitFor(() => h.room.state.escapeOpen, 4000);
    check("objectives complete despite latency and lost inputs", open, `inputs lost: ${x.dropped + y.dropped + z.dropped}`);
    await disguise(x, "drum", [-6.5, 3]);
    await down(h, x);
    const capt = await capture(h, x);
    await tp(y, sites.holding.lock.stand);
    await y.hold((T.rescueTicks / 60) * 30 + 40);
    const resc = await waitFor(() => x.server.status === "active", 3000);
    check("down, capture and rescue work under latency and loss", capt && resc);
    await tp(z, inZone);
    for (let i = 0; i < (T.escapeTicks / 60) * 30 + 40; i++) await z.tick(0, 0);
    check("escape works under latency and loss", await waitFor(() => z.server.status === "escaped", 3000));
    for (const s of b) await s.room.leave(true);
  }

  // =================================================================== D. hunter wins
  section("D. Hunter wins");
  {
    const b = await room(URL, 4);
    const [h, ...sv] = b as [NetBot, NetBot, NetBot, NetBot];
    await startRound(b);
    await goLive(b);
    const spots: Array<[string, [number, number]]> = [["drum", [-6.5, 3]], ["barrel", [13.4, 5.2]], ["crate", [0, 0]]];
    for (let i = 0; i < sv.length; i++) {
      await disguise(sv[i]!, spots[i]![0], spots[i]![1]);
      await down(h, sv[i]!);
      await capture(h, sv[i]!);
      if (i < sv.length - 1) check(`survivor ${i + 1} captured, the round goes on`, h.seen(sv[i]!.id)!.publicStatus === "captured" && h.room.state.phase === "active");
    }
    const ended = await waitFor(() => h.room.state.phase === "ended", 3000);
    const st = h.room.state;
    check("everyone captured: the hunter wins", ended && st.winner === "hunter" && st.result === "all_captured" && st.capturedCount === 3 && st.escapedCount === 0, `${st.winner} / ${st.result}, captured ${st.capturedCount}`);
    for (const x of b) await x.room.leave(true);
  }
  {
    const b = await room(URL, 4, [], { roundSeconds: 8 });
    const [h, x] = b as [NetBot, NetBot];
    await startRound(b);
    await goLive(b);
    await tp(x, fuse.stand);
    await x.hold(60); // some progress, but no escape
    const ended = await waitFor(() => h.room.state.phase === "ended", 12000);
    const st = h.room.state;
    check("time runs out without an escape: the hunter wins", ended && st.winner === "hunter" && st.result === "time_up" && st.escapedCount === 0, `${st.winner} / ${st.result}, ${st.roundSeconds} s`);
    check("time-up results: nobody escaped or captured, survivors still listed as in play", st.capturedCount === 0 && b.slice(1).every((s) => h.seen(s.id)!.publicStatus === "in_play" && s.server.status === "active"));
    for (const y of b) await y.room.leave(true);
  }
} finally {
  for (const s of servers) s.kill("SIGTERM");
}

console.log(failures === 0 ? "\nAll round network checks passed." : `\n${failures} round network check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
