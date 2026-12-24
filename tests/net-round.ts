/**
 * Full rounds over the real protocol:  npm run test:net-round
 *
 * Starts its own servers with TEST_HOOKS=1 (ports ROUND_PORT, default 2573,
 * and ROUND_PORT+1 with 80 ms latency), from source, or the built ones with
 * BUILT_SERVER=1 (after `npm run build`); SERVER_URL is not used. Rooms use the short test timings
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
import type { ChildProcess } from "node:child_process";
import {
  BALANCE, Button, ClientMessage, DoorColliders, FAST_TEST_TIMING, FARM_MAP, NO_PROP, PROP_RULES, PropColliders, ROOM_NAME, createPhysicsWorld, generatePropLayout, initPhysics, propType, type NetRoomState, type Vec3,
} from "@niddynight/shared";
import { NetBot, prisonAt, sleep } from "./support/netBot.js";
import { startServer, waitFor } from "./support/harness.js";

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
type R = Room<any, NetRoomState>;


/** A room with `n` bots; the first asks to be the hunter. Props always lie the same way, so none is ever in a bot's path one time in ten. */
async function room(url: string, n: number, names: string[] = [], extra: Record<string, unknown> = {}): Promise<NetBot[]> {
  const host = (await new Client(url).create(ROOM_NAME, { name: names[0] ?? "Hunter", preferHunter: true, fastRound: true, calmDog: true, layoutSeed: 7, ...extra })) as R;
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
const coarse = (s: string) => `public:${s === "active" || s === "downed" || s === "carried" ? "in_play" : s}`;
/** Everyone agrees on a status: survivors see it exactly, the hunter sees only its public form (downed = "in play"). */
const everyone = (bots: NetBot[], id: string, s: string) => statusOn(bots, id).every((x) => x === s || x === coarse(s));

/** Hunter downs a (disguised) survivor: approach, swing until downed. */
async function down(h: NetBot, v: NetBot): Promise<void> {
  // Its disguise first, then the human.
  for (let i = 0; i < 9 && v.server.status === "active"; i++) {
    await tp(h, [v.server.x, 0, v.server.z + 1.6]);
    const aim = h.aimAtPlayer(v.id);
    await h.swing(aim.yaw, aim.pitch);
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 120);
  }
}
/**
 * Hold E until it is done, for `ticks` network ticks a try. A shove or a lost input
 * breaks a hold; like a player, the bot lets go, steps back to where it stood and tries again. The rules of
 * interruption have checks of their own (section A and round-unit).
 */
async function holdUntil(b: NetBot, done: () => boolean, ticks: number, yaw = 0, pitch = 0): Promise<boolean> {
  const at: Vec3 = [b.server.x, b.server.y - b.form.centerToBase, b.server.z];
  for (let k = 0; k < 4 && !done(); k++) {
    if (k > 0) await tp(b, at);
    const { health, x, z } = b.server;
    for (let i = 0; i < ticks && !done(); i++) await b.tick(Button.Interact, yaw, pitch);
    await b.tick(0, yaw);
    if (await waitFor(done, 1000)) break;
    console.log(`      [${b.name}] hold ${k + 1} was broken: health ${health} -> ${b.server.health}, moved ${Math.hypot(b.server.x - x, b.server.z - z).toFixed(2)} m`);
  }
  return done();
}
/** Hunter picks a downed survivor up (hold E next to them): they're carried. */
async function pickUp(h: NetBot, v: NetBot): Promise<boolean> {
  // A bowled-over drum or barrel may still be rolling to a stop: step up once it is at rest.
  await waitFor(() => Math.hypot(v.server.vx, v.server.vz) < 0.05, 5000);
  await tp(h, [v.server.x, 0, v.server.z + 1.4]);
  const aim = h.aimAtPlayer(v.id);
  await holdUntil(h, () => v.server.status !== "downed", (T.captureTicks / 60) * 30 + 15, aim.yaw, aim.pitch);
  return v.server.status === "carried";
}
/** Prison with room nearest to a point. */
function nearestFreePrison(h: NetBot, x: number, z: number): number {
  let best = 0, bd = Infinity;
  sites.prisons.forEach((p, i) => {
    if ((h.room.state.prisons.at(i)?.count ?? 0) >= p.slots.length) return;
    const d = Math.hypot(p.lock.stand[0] - x, p.lock.stand[2] - z);
    if (d < bd) { bd = d; best = i; }
  });
  return best;
}
/** Hunter, carrying someone, goes to a prison's lock and holds E there until they're locked in. */
async function lockUp(h: NetBot, v: NetBot, prison: number): Promise<boolean> {
  await tp(h, sites.prisons[prison]!.lock.stand);
  await holdUntil(h, () => v.server.status !== "carried", (T.imprisonTicks / 60) * 30 + 15);
  return v.server.status === "captured" || v.server.status === "eliminated";
}
/** Hunter captures a downed survivor: picks them up and locks them in a prison (by default the nearest with room). */
async function capture(h: NetBot, v: NetBot, prison?: number): Promise<boolean> {
  if (!(await pickUp(h, v))) return false;
  return lockUp(h, v, prison ?? nearestFreePrison(h, v.server.x, v.server.z));
}
/** A survivor opens an escape gate at its switch (the gates must have power). */
async function openGate(s: NetBot, gate: number): Promise<boolean> {
  await tp(s, sites.escapes[gate]!.lever.stand);
  return holdUntil(s, () => !!s.room.state.gates.at(gate)?.done, (T.gateWorkTicks / 60) * 30 + 20);
}
/** A survivor disguises as the nearest copyable prop of a type. */
async function disguise(s: NetBot, type: string, near: [number, number]): Promise<boolean> {
  const p = FARM_MAP.props.filter((q) => q.type === type).sort((a, b) => Math.hypot(a.pos[0] - near[0], a.pos[2] - near[1]) - Math.hypot(b.pos[0] - near[0], b.pos[2] - near[1]))[0]!;
  await tp(s, [p.pos[0] + 1.8, 0, p.pos[2]]);
  const r = await s.transform(p.id, { force: true });
  return r.ok;
}

/** Which sections to run: `npm run test:net-round -- B F` (none named: all). */
const wanted = process.argv.slice(2);
const part = (id: string): boolean => wanted.length === 0 || wanted.includes(id);

const servers: ChildProcess[] = [];
try {
  if (["A", "B", "D", "E", "F", "G"].some(part)) servers.push(await startServer(PORT));
  const URL = `ws://127.0.0.1:${PORT}`;
  const zone = sites.escapes[0]!.zone;
  const inZone: Vec3 = [(zone.minX + zone.maxX) / 2, 0, (zone.minZ + zone.maxZ) / 2];
  const fuse = sites.objectives[0]!;

  // =================================================================== A. full round
  if (part("A")) {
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
    const transformedInPrep = await disguise(S5, "drum", [-6.5, 3]);
    check("survivors can disguise during the head start", transformedInPrep);
    const live = await goLive(all);
    check("the round goes live for everyone after the head start", live && all.every((b) => b.events.some((e) => e.kind === "hunter_released")));
    await tp(S5, inZone);
    for (let i = 0; i < 120; i++) await S5.tick(0, 0);
    check("escape refused while the gate is closed", S5.server.status === "active" && !H.room.state.escapeOpen);

    // Objectives: fuse box (S1), generator (S2, interrupted once), auger (S3 + S4 together); then two more machines.
    const [, gen, auger] = sites.objectives as [typeof sites.objectives[0], typeof sites.objectives[0], typeof sites.objectives[0]];
    await Promise.all([tp(S1, fuse.stand), tp(S2, gen.stand), tp(S3, auger.stand), tp(S4, auger.stand, 0.4, 0.2)]);
    // S2 works a moment, steps away (interrupted, progress kept).
    await S2.hold(20);
    await tp(S2, gen.stand, -3); // stepping away mid-channel, out of range (E still held right after)
    await S2.hold(10);
    await S2.tick(0, 0);
    await sleep(250);
    const p1 = H.room.state.objectives.at(1)!.progress;
    await S2.hold(30); // E held, but off the machine: nothing happens
    await S2.tick(0, 0);
    await sleep(250);
    const kept = H.room.state.objectives.at(1)!.progress;
    check("moving off a machine interrupts it and keeps the progress", p1 > 0.15 && Math.abs(kept - p1) < 0.01 && S2.server.action === "" && !H.room.state.objectives.at(1)!.busy,
      `progress ${(p1 * 100).toFixed(0)}% -> ${(kept * 100).toFixed(0)}%`);
    await tp(S2, gen.stand);
    await S2.tick(0, 0);
    /** Hold E (answering skill checks) until each bot's machine is done, or a cap. */
    const workUntil = async (pairs: Array<[NetBot, number]>, capTicks: number) => {
      for (let i = 0; i < capTicks && pairs.some(([, k]) => !H.room.state.objectives.at(k)!.done); i++) {
        await Promise.all(pairs.map(([b, k]) => (H.room.state.objectives.at(k)!.done ? b.tick(0, 0) : b.tick(Button.Interact, 0, 0))));
      }
      await Promise.all(pairs.map(([b]) => b.tick(0, 0)));
    };
    const contested = Promise.all([S3.hold(12), S4.hold(12)]);
    await sleep(250);
    const auger3 = S1.seen(S3.id)!.action, auger4 = S1.seen(S4.id)!.action;
    await contested;
    check("two survivors on one machine: both work it together", auger3 === "objective" && auger4 === "objective", `S3 ${auger3 || "-"}, S4 ${auger4 || "-"}`);
    const cap = Math.round((T.objectiveWorkTicks / 60) * 30 * 4);
    await workUntil([[S1, 0], [S2, 1], [S3, 2], [S4, 2]], cap);
    const three = H.room.state.objectivesDone;
    const checksSeen = survivors.reduce((n, b) => n + b.skillChecks.length, 0);
    const okSeen = survivors.reduce((n, b) => n + b.events.filter((e) => e.kind === "skill_ok").length, 0);
    check("skill checks run during repairs; each is sent only to the survivor working (the hunter gets none)", checksSeen > 0 && H.skillChecks.length === 0 && okSeen > 0 && !H.events.some((e) => e.kind === "skill_ok"), `${checksSeen} checks, ${okSeen} hit`);
    check("three of seven machines done: the doors stay shut", three === 3 && all.every((b) => !b.room.state.escapeOpen));
    const [m4, m5] = [sites.objectives[3]!, sites.objectives[4]!];
    await Promise.all([tp(S1, m4.stand), tp(S2, m5.stand)]);
    await workUntil([[S1, 3], [S2, 4]], cap);
    const powered = await waitFor(() => all.every((b) => b.room.state.gatesPowered && b.room.state.objectivesDone === BALANCE.objectives.required), 3000);
    check(`${BALANCE.objectives.required} of ${sites.objectives.length} machines done: the gate switches get power for everyone (gates still shut), everyone is told`, powered && all.every((b) => !b.room.state.escapeOpen && b.events.some((e) => e.kind === "gates_powered")), `machines ${H.room.state.objectivesDone}/${BALANCE.objectives.required}`);

    // S1: disguised, downed, picked up, carried, locked up.
    await disguise(S1, "barrel", [13.4, 5.2]);
    await down(H, S1);
    const downed = await waitFor(() => everyone(all, S1.id, "downed"), 2000);
    check("the hunter breaks the disguise, then downs the survivor for everyone (in human form)", downed && await waitFor(() => S1.server.prop === NO_PROP, 1000));
    check("teammates are told someone is down (the hunter isn't)", S3.events.some((e) => e.kind === "downed" && e.who === S1.id) && !H.events.some((e) => e.kind === "downed"));
    check("everyone who sees the downed survivor sees the collapse (body flag), the hunter included, still only \"in play\" for them",
      await waitFor(() => H.seen(S1.id)?.downed === true && S3.seen(S1.id)?.downed === true, 1000) && H.seen(S1.id)!.publicStatus === "in_play");
    // Downed survivors crawl: movement keys only, slowly (sprint and jump held: ignored). Away from the
    // barn wall (north) and past the hunter standing 1.6 m to the south.
    const d0 = { x: S1.server.x, y: S1.server.y, z: S1.server.z };
    const crawlYaw = Math.PI - 0.6;
    for (let i = 0; i < 30; i++) await S1.tick(Button.Forward | Button.Sprint | Button.Jump, crawlYaw, 0);
    await S1.tick(0, crawlYaw);
    await sleep(300);
    const crawled = Math.hypot(S1.server.x - d0.x, S1.server.z - d0.z);
    check("a downed survivor crawls slowly (no sprint, no jump) and stays down", crawled > 0.4 && crawled < BALANCE.downed.crawlSpeed * 1.15 && Math.abs(S1.server.y - d0.y) < 0.15 && S1.server.status === "downed", `${crawled.toFixed(2)} m in 1 s`);
    const rt = S1.server.recoverTick ?? 0, dt0 = S1.server.downedTick ?? 0;
    check("the time to get up is sent to the survivor and their team, never the hunter",
      rt - dt0 === T.downedRecoverTicks && S3.seen(S1.id)?.recoverTick === rt && H.seen(S1.id)?.recoverTick === undefined, `${dt0} -> ${rt}`);
    const picked = await pickUp(H, S1);
    check("the hunter picks them up: carried for everyone, the hunter knows, everyone is told", picked && everyone(all, S1.id, "carried") && !!H.server.carrying && all.every((b) => b.events.some((e) => e.kind === "picked_up" && e.who === S1.id)));
    // Carried: the body rides on the hunter's shoulder as the hunter walks (sprint held: refused).
    let sprinted = false;
    const c0 = H.maxCorrection, n0 = H.corrections;
    H.maxCorrection = 0;
    let carryPace = 0;
    for (let i = 0; i < 30; i++) { await H.tick(Button.Forward | Button.Sprint, 0, 0); if (H.server.sprinting) sprinted = true; carryPace = Math.max(carryPace, Math.hypot(H.server.vx, H.server.vz)); }
    await sleep(200);
    const ride = Math.hypot(S1.server.x - H.server.x, S1.server.z - H.server.z);
    const above = S1.server.y - H.server.y;
    check("a hunter carrying a survivor can't sprint", !sprinted && H.server.carrying === true);
    check("...walks at BALANCE.carry.speedFactor of their speed, and predicts it", Math.abs(carryPace - BALANCE.hunter.walkSpeed * BALANCE.carry.speedFactor) < 0.05 && H.corrections === n0 && H.maxCorrection < 0.01, `${carryPace.toFixed(2)} m/s, ${H.corrections - n0} corrections, largest ${(H.maxCorrection * 1000).toFixed(1)} mm`);
    const floor = H.server.y, n1 = H.corrections;
    let rose = 0;
    for (let i = 0; i < 30; i++) { await H.tick(i % 6 < 3 ? Button.Jump : 0, 0, 0); rose = Math.max(rose, H.server.y - floor, H.state.y - floor); }
    check("...and can't jump, on the server or in their own prediction", rose < 0.05 && H.corrections === n1 && H.server.carrying === true, `rose ${rose.toFixed(2)} m, ${H.corrections - n1} corrections`);
    H.maxCorrection = Math.max(c0, H.maxCorrection);
    check("the carried survivor rides on the hunter's shoulder as they walk", ride < 1.2 && above > 0.3 && S1.server.prop === NO_PROP, `${ride.toFixed(2)} m behind, ${above.toFixed(2)} m above`);
    const pi = nearestFreePrison(H, H.server.x, H.server.z);
    const captured = await lockUp(H, S1, pi);
    const sp = S1.server;
    const prison = prisonAt(sp.x, sp.z);
    check("the hunter locks them in a prison at its lock: captured, copy removed", captured && everyone(all, S1.id, "captured") && sp.prop === NO_PROP && prison?.index === pi && !H.server.carrying, prison?.site.id ?? `at ${sp.x.toFixed(1)}, ${sp.z.toFixed(1)}`);
    let freePace = 0;
    await tp(H, [0, 0, -13]);
    for (let i = 0; i < 15; i++) { await H.tick(Button.Forward, Math.PI, 0); freePace = Math.max(freePace, Math.hypot(H.server.vx, H.server.vz)); }
    await H.settle();
    check("having locked them up, the hunter walks at full speed again", Math.abs(freePace - BALANCE.hunter.walkSpeed) < 0.05, `${freePace.toFixed(2)} m/s`);
    const ground = H.server.y;
    let leap = 0;
    for (let i = 0; i < 15; i++) { await H.tick(Button.Jump, 0, 0); leap = Math.max(leap, H.server.y - ground); }
    await H.settle();
    check("...and can jump again", leap > 0.5, `${leap.toFixed(2)} m`);
    // Reconnect while captured.
    void S1.room.leave(false);
    const dropped = await waitFor(() => H.seen(S1.id)?.connected === false, 4000);
    const back = await waitFor(() => H.seen(S1.id)?.connected === true, 8000);
    await sleep(300);
    check("reconnecting while captured: same player, still in the cage, no duplicates", dropped && back && H.room.state.players.size === 6 && everyone(all, S1.id, "captured"));

    // S4 rescues S1.
    await tp(S4, (prisonAt(S1.server.x, S1.server.z) ?? { site: sites.prisons[0]! }).site.lock.stand);
    await holdUntil(S4, () => S1.server.status !== "captured", (T.rescueTicks / 60) * 30 + 10);
    const rescued = await waitFor(() => everyone(all, S1.id, "active"), 2000);
    check("a teammate rescues them at the cage lock: back with reduced health", rescued && S1.server.health === BALANCE.rescue.health && S1.server.protectedUntil > H.room.state.tick - 120);
    await S1.settle(6);
    const hp = S1.server.health;
    await tp(H, [S1.server.x, 0, S1.server.z + 1.5]);
    const aim = H.aimAtPlayer(S1.id);
    await H.swing(aim.yaw, aim.pitch);
    await sleep(300);
    check("the rescued survivor is protected for a moment", S1.server.health === hp, `${hp} -> ${S1.server.health}`);

    // A small disguise breaks on the first hit. The survivor is back in human form for
    // everyone at once, has paid only the fixed penalty in human health, and can't disguise again straight away.
    const smallOk = await disguise(S2, "bucket", [0, 0]);
    const s2hp = S2.server.health, s2hurts = S2.hurts.length;
    const pool = await waitFor(() => [S1, S3, S4, S5].every((b) => b.seen(S2.id)?.propHealth === BALANCE.propHealth.small), 2000) && H.seen(S2.id)?.propHealth === undefined;
    for (let i = 0; i < 4 && S2.server.prop !== NO_PROP; i++) {
      await tp(H, [S2.server.x, 0, S2.server.z + 1.6]);
      const a2 = H.aimAtPlayer(S2.id);
      await H.swing(a2.yaw, a2.pitch);
      await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 150);
    }
    const brokeAll = await waitFor(() => [S1, S3, S4, S5].every((b) => b.seen(S2.id)?.prop === NO_PROP), 2000);
    const lastHurt = S2.hurts.at(-1);
    check("a small disguise (its pool synced to the team only) breaks on the first hit: human form for everyone, the fixed penalty off human health", smallOk && pool && brokeAll && S2.server.prop === NO_PROP && S2.server.status === "active" &&
      S2.server.health === s2hp - BALANCE.propHealth.breakPenalty && S2.server.propHealth === 0 && S2.hurts.length === s2hurts + 1 && !!lastHurt?.disguiseBroken,
      `health ${s2hp} -> ${S2.server.health}, hits ${S2.hurts.length - s2hurts}`);
    const again = await S2.transform(FARM_MAP.props.filter((q) => q.type === "bucket").sort((a, b) => Math.hypot(a.pos[0] - S2.server.x, a.pos[2] - S2.server.z) - Math.hypot(b.pos[0] - S2.server.x, b.pos[2] - S2.server.z))[0]!.id, { force: true });
    check("...and can't put on a new disguise for a few seconds", !again.ok && again.code === "disguise_broken", JSON.stringify(again));

    // The gate: shut until someone opens it at its switch (fast rounds: a few seconds of work).
    await tp(S3, inZone);
    for (let i = 0; i < 120; i++) await S3.tick(0, 0);
    const shutStill = S3.server.status === "active";
    const gateOpened = await openGate(S5, 0);
    check("a powered gate stays shut until a survivor opens it at its switch; then it's open for everyone", shutStill && gateOpened && all.every((b) => b.room.state.gates.at(0)?.done && !b.room.state.gates.at(1)?.done && b.room.state.escapeOpen) && all.every((b) => b.events.some((e) => e.kind === "escape_open" && e.gate === 0)));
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
    check("survivors win: results show escapes, captures, objectives and duration", st.winner === "survivors" && st.result === "escaped" && st.escapedCount === 4 && st.capturedCount === 1 && st.objectivesDone === BALANCE.objectives.required && st.roundSeconds > 10,
      `winner ${st.winner}, escaped ${st.escapedCount}, captured ${st.capturedCount}, objectives ${st.objectivesDone}, ${st.roundSeconds} s`);
    const resultsSame = all.filter((b) => b.room.connection.isOpen).every((b) => b.room.state.winner === st.winner && b.room.state.escapedCount === 4);
    check("every client gets the same results", resultsSame);
    const lobby = await waitFor(() => all.every((b) => b.room.state.phase === "lobby"), (T.endedHoldTicks / 60) * 1000 + 3000);
    let reset = true;
    H.room.state.players.forEach((p, id) => { const v = H.seen(id)!; if (v.status !== "none" || p.role !== "none" || !p.alive || v.prop !== NO_PROP) reset = false; });
    check("after the results everyone is back in the lobby, fully reset", lobby && reset && !H.room.state.escapeOpen && !H.room.state.gatesPowered && H.room.state.objectivesDone === 0);
    for (const b of all) await b.room.leave(true);
  }

  // =================================================================== B. disconnects
  if (part("B")) {
    section("B. Disconnects in every phase");
    {
      // Exactly the minimum: one leaving drops the room below it.
      const b = await room(URL, BALANCE.match.minPlayers);
      b.forEach((x) => x.setReady(true));
      await waitFor(() => b[0]!.room.state.phase === "countdown", 3000);
      await b[b.length - 1]!.room.leave(true);
      const back = await waitFor(() => b[0]!.room.state.phase === "lobby", 2000);
      check("countdown: a player leaving cancels the start (below the minimum)", back);
      for (const x of b.slice(0, -1)) await x.room.leave(true);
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
      // A skill check pauses the work (nobody busy) and may start by now, depending on chance and the timer's pace: work through it.
      const station = () => h.room.state.objectives.at(0)!;
      for (let i = 0; i < 100 && !station().busy; i++) await w.hold(1);
      const wasBusy = station().busy, workDone = station().progress;
      await w.room.leave(true);
      await sleep(300);
      check("active: leaving while working frees the station and keeps its progress", wasBusy && !station().busy && workDone > 0 && station().progress >= workDone,
        `busy ${wasBusy} -> ${station().busy}, progress ${(workDone * 100).toFixed(0)}% -> ${(station().progress * 100).toFixed(0)}%`);
      // Reconnecting while downed.
      await disguise(d, "drum", [-6.5, 3]);
      await down(h, d);
      void d.room.leave(false);
      await waitFor(() => h.seen(d.id)?.connected === false, 4000);
      const back = await waitFor(() => h.seen(d.id)?.connected === true, 8000);
      check("reconnecting while downed: still downed, in human form", back && d.server.status === "downed" && d.server.prop === NO_PROP && h.seen(d.id)!.publicStatus === "in_play");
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
  }

  // =================================================================== C. latency and loss
  if (part("C")) {
    section("C. 80 ms latency, 5% of input messages lost");
    servers.push(await startServer(PORT + 1, { latency: 80 }));
    {
      const b = await room(`ws://127.0.0.1:${PORT + 1}`, 4);
      const [h, x, y, z] = b as [NetBot, NetBot, NetBot, NetBot];
      for (const s of [x, y, z]) s.dropRate = 0.05;
      await startRound(b);
      await goLive(b);
      for (const [ms, mz] of [[[0, 1, 2], [x, y, z]], [[3, 4], [x, y]]] as Array<[number[], NetBot[]]>) {
        await Promise.all(mz.map((bot, k) => tp(bot, sites.objectives[ms[k]!]!.stand)));
        for (let i = 0; i < (T.objectiveWorkTicks / 60) * 30 * 5 && ms.some((k) => !h.room.state.objectives.at(k)!.done); i++) {
          await Promise.all(mz.map((bot, k) => bot.tick(h.room.state.objectives.at(ms[k]!)!.done ? 0 : Button.Interact, 0, 0)));
        }
        await Promise.all(mz.map((bot) => bot.tick(0, 0)));
      }
      const open = await waitFor(() => h.room.state.gatesPowered, 4000);
      check("objectives complete despite latency and lost inputs", open, `inputs lost: ${x.dropped + y.dropped + z.dropped}`);
      await disguise(x, "drum", [-6.5, 3]);
      await down(h, x);
      // The change of pace while walking: the client hears of a pick-up or a drop a round trip late, so it is off by
      // the change of pace over the frames it had not heard back about (their number depends on the machine and its timers), never more.
      await tp(h, [x.server.x, 0, x.server.z + 2]);
      const was = h.maxCorrection;
      const onTheMove = async (until: () => boolean) => {
        h.maxCorrection = 0;
        const n = h.corrections;
        for (let i = 0; i < 6; i++) await h.tick(Button.Forward, 0, 0);
        for (let i = 0; i < 2; i++) await h.tick(Button.Forward | Button.Interact, 0, 0);
        for (let i = 0; i < 20; i++) await h.tick(Button.Forward, 0, 0);
        const most = (BALANCE.hunter.walkSpeed * (1 - BALANCE.carry.speedFactor) * h.maxCorrectionFrames) / 60 + 0.01;
        return { ok: until(), off: h.maxCorrection, most, corrections: h.corrections - n, pace: Math.hypot(h.state.vx, h.state.vz) };
      };
      const grab = await onTheMove(() => h.server.carrying === true), drop = await onTheMove(() => h.server.carrying === false);
      h.maxCorrection = Math.max(was, h.maxCorrection);
      check("picking up and putting down on the move: the hunter's prediction is corrected by no more than the news was late, then agrees",
        grab.ok && drop.ok && grab.off <= grab.most && drop.off <= drop.most && Math.abs(grab.pace - BALANCE.hunter.walkSpeed * BALANCE.carry.speedFactor) < 0.05 && Math.abs(drop.pace - BALANCE.hunter.walkSpeed) < 0.05,
        `${grab.corrections} + ${drop.corrections} corrections, largest ${(grab.off * 1000).toFixed(0)} of at most ${(grab.most * 1000).toFixed(0)} and ${(drop.off * 1000).toFixed(0)} of at most ${(drop.most * 1000).toFixed(0)} mm, ${grab.pace.toFixed(2)} then ${drop.pace.toFixed(2)} m/s`);
      const capt = await capture(h, x);
      await tp(y, (prisonAt(x.server.x, x.server.z) ?? { site: sites.prisons[0]! }).site.lock.stand);
      await holdUntil(y, () => x.server.status !== "captured", (T.rescueTicks / 60) * 30 + 40);
      const resc = await waitFor(() => x.server.status === "active", 3000);
      check("down, capture and rescue work under latency and loss", capt && resc, `captured ${capt} · rescued ${resc} · x ${x.server.status}`);
      const gateOk = await openGate(z, 0);
      await tp(z, inZone);
      for (let i = 0; i < (T.escapeTicks / 60) * 30 + 40; i++) await z.tick(0, 0);
      check("opening the gate and escaping work under latency and loss", gateOk && await waitFor(() => z.server.status === "escaped", 3000));
      for (const s of b) await s.room.leave(true);
    }
  }

  // =================================================================== D. hunter wins
  if (part("D")) {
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
  }

  // =================================================================== E. skill checks, prisons and doors over the network
  if (part("E")) {
    section("E. Skill checks, four prisons, two doors");
    {
      const b = await room(URL, 5);
      const [h, x, y, z, w] = b as [NetBot, NetBot, NetBot, NetBot, NetBot];
      await startRound(b);
      await goLive(b);
      // A miss: the bot presses too early. Everyone hears the bang; only the hunter gets told where (via the event's machine index).
      x.skillMode = "early";
      await tp(x, sites.objectives[5]!.stand);
      for (let i = 0; i < 200 && !b.every((q) => q.events.some((e) => e.kind === "machine_fail")); i++) await x.tick(Button.Interact, 0, 0);
      await x.tick(0, 0);
      const failed = await waitFor(() => b.every((q) => q.events.some((e) => e.kind === "machine_fail" && e.objective === 5)), 2000);
      const fail = h.events.find((e) => e.kind === "machine_fail");
      check("a missed skill check: the machine bangs for everyone (no name attached), the survivor is told privately", failed && !!fail && fail.who === undefined && x.events.some((e) => e.kind === "skill_miss") && !y.events.some((e) => e.kind === "skill_miss"));
      // Mashing E through a check: the first press is judged (usually in the lead-in), so mashing fails.
      y.skillMode = "hold";
      await tp(y, sites.objectives[6]!.stand);
      const before = y.skillChecks.length;
      for (let i = 0; i < 300 && y.skillChecks.length === before; i++) await y.tick(Button.Interact, 0, 0);
      let mashMiss = false;
      for (let i = 0; i < 120 && !mashMiss; i++) {
        await y.tick(i % 2 === 0 ? 0 : Button.Interact, 0, 0);
        mashMiss = y.events.some((e) => e.kind === "skill_miss");
      }
      await y.tick(0, 0);
      check("mashing E during a skill check fails it (the server judges the first fresh press by its frame)", y.skillChecks.length > before && mashMiss && !y.events.some((e) => e.kind === "skill_ok"));
      // Skill checks for a co-worker: each survivor on the same machine gets their own.
      x.skillMode = "auto";
      y.skillMode = "auto";
      await Promise.all([tp(z, sites.objectives[0]!.stand), tp(w, sites.objectives[0]!.stand, 0.4, 0.2)]);
      for (let i = 0; i < 400 && !(z.skillChecks.length && w.skillChecks.length) && !h.room.state.objectives.at(0)!.done; i++) await Promise.all([z.tick(Button.Interact, 0, 0), w.tick(Button.Interact, 0, 0)]);
      await Promise.all([z.tick(0, 0), w.tick(0, 0)]);
      check("two survivors on one machine get their own skill checks", z.skillChecks.length > 0 && w.skillChecks.length > 0 && z.skillChecks[0]!.id !== w.skillChecks[0]!.id, `${z.skillChecks.length} + ${w.skillChecks.length}`);
      // Every client gets four prison counters; captures go to the nearest prison.
      check("every client sees four prisons", b.every((q) => q.room.state.prisons.length === sites.prisons.length));
      const far = sites.prisons[1]!;
      await tp(z, [far.release[0] + 2.5 * Math.sign(far.release[0] - far.lock.stand[0] || 1), 0, far.release[2]]);
      await disguise(z, "drum", [z.server.x, z.server.z]);
      await tp(z, [far.lock.stand[0] + (far.lock.stand[0] - far.release[0]) * 0.8, 0, far.lock.stand[2] + (far.lock.stand[2] - far.release[2]) * 0.8]);
      await down(h, z);
      const zc = await capture(h, z, 1);
      const zp = prisonAt(z.server.x, z.server.z);
      const counts = () => { const c: number[] = []; h.room.state.prisons.forEach((q) => c.push(q.count)); return c; };
      check("the hunter locks them in the prison they took them to (the west pen); every client's counters agree", zc && zp?.index === 1 && b.every((q) => q.room.state.prisons.at(1)?.count === 1), `${zp?.site.id ?? "none"}, counts ${counts().join("/")}`);
      for (const q of b) await q.room.leave(true);
    }
  }

  // =================================================================== F. head-jump rescue over the network
  if (part("F")) {
    section("F. Head-jump: the hunter drops the survivor they carry");
    {
      const b = await room(URL, 4);
      const [h, x, y, z] = b as [NetBot, NetBot, NetBot, NetBot];
      await startRound(b);
      await goLive(b);
      // z is locked up first: a head-jump must never free a prisoner.
      await disguise(z, "crate", [0, 0]);
      await down(h, z);
      const zIn = await capture(h, z);
      await disguise(x, "drum", [-6.5, 3]);
      await down(h, x);
      const capt = await pickUp(h, x);
      // y disguises as a small prop and jumps onto the hunter's head from right beside them.
      const small = FARM_MAP.props.find((p) => propType(p.type).size === "small")!;
      await tp(y, [small.pos[0] + 1.6, 0, small.pos[2]]);
      const r = await y.transform(small.id, { force: true });
      await tp(h, [-1, 0, -6]);
      await tp(y, [-1 + 0.25, 0, -6]);
      await y.tick(Button.Jump, 0, 0);
      for (let i = 0; i < 40; i++) await y.tick(0, 0, 0);
      const stunned = await waitFor(() => b.every((q) => q.events.some((e) => e.kind === "stunned" && e.who === h.id)), 2000);
      const freed = await waitFor(() => x.server.status === "active", 2000);
      const drop = Math.hypot(x.server.x - h.server.x, x.server.z - h.server.z);
      check("a disguised survivor lands on the hunter's head: everyone is told, the carried survivor is dropped beside the hunter, free", capt && r.ok && stunned && freed && drop < 3 && !h.server.carrying && b.every((q) => q.events.some((e) => e.kind === "jump_rescue" && e.who === x.id)),
        `pick-up ${capt}, transform ${r.ok}, stunned ${stunned}, freed ${freed}, ${drop.toFixed(2)} m from the hunter`);
      check("...and the prisoner stays locked up", zIn && z.server.status === "captured" && everyone(b, z.id, "captured"));
      const ev = h.events.find((e) => e.kind === "stunned");
      check("the stun event names the hunter only, never the jumper", !!ev && ev.who === h.id && !JSON.stringify(h.events.filter((e) => e.kind === "stunned" || e.kind === "jump_rescue")).includes(y.id));
      check("the hunter's own (predicted) state carries the stun", h.server.stun > 0 && h.server.stun <= BALANCE.headJump.stunTicks, `${h.server.stun} ticks`);
      // Stunned: walking, swinging and capturing do nothing.
      const p0 = { x: h.server.x, z: h.server.z };
      for (let i = 0; i < 30; i++) await h.tick(Button.Forward | Button.Sprint, 0, 0);
      await sleep(150);
      const still = Math.hypot(h.server.x - p0.x, h.server.z - p0.z) < 0.05;
      const hpBefore = y.server.health;
      const aim = h.aimAtPlayer(y.id);
      await h.swing(aim.yaw, aim.pitch);
      await sleep(300);
      check("a stunned hunter can't move or hit", still && y.server.health === hpBefore, `moved ${Math.hypot(h.server.x - p0.x, h.server.z - p0.z).toFixed(2)} m`);
      const over = await waitFor(() => h.server.stun === 0, (BALANCE.headJump.stunTicks / 60) * 1000 + 2000);
      for (let i = 0; i < 30; i++) await h.tick(Button.Forward, 0, 0);
      await sleep(150);
      check("after the stun the hunter moves again", over && Math.hypot(h.server.x - p0.x, h.server.z - p0.z) > 0.5);
      // The same survivor can't stun again right away (immunity, then their cooldown): a bonk only.
      await tp(h, [-1, 0, -6]);
      await tp(y, [-1 + 0.25, 0, -6]);
      await y.tick(Button.Jump, 0, 0);
      for (let i = 0; i < 40; i++) await y.tick(0, 0, 0);
      const bonk = await waitFor(() => b.every((q) => q.events.some((e) => e.kind === "head_bonk")), 2000);
      if (BALANCE.headJump.cooldownTicks > BALANCE.headJump.stunTicks + BALANCE.headJump.immunityTicks) {
        check("landing on the head again during the immunity is only a bonk (no stun-lock)", bonk && h.server.stun === 0 && h.events.filter((e) => e.kind === "stunned").length === 1);
      } else {
        // Testing branch: a 1 s cooldown leaves only the 3 s immunity, which may have run out by now (timing); headjump-unit covers it.
        console.log("SKIP  second head-jump: cooldown shorter than stun + immunity (testing branch)");
      }
      for (const q of b) await q.room.leave(true);
    }
  }

  // =================================================================== G. seeded prop layouts over the network
  if (part("G")) {
    section("G. Seeded prop layout");
    {
      const phys = createPhysicsWorld(FARM_MAP);
      const pc = new PropColliders(phys, FARM_MAP.props);
      const dc = new DoorColliders(phys, FARM_MAP.interactives.doors);
      const expected = generatePropLayout(FARM_MAP, 4242, phys, (c) => pc.propOf(c) === undefined && !dc.isDoor(c)).poses;
      const b = await room(URL, 4, [], { layoutSeed: 4242 });
      const lobbySeed = b[0]!.room.state.layoutSeed;
      await startRound(b);
      const laid = await waitFor(() => b.every((q) => q.room.state.layoutSeed === 4242), 3000);
      await sleep(300);
      const posesOf = (q: NetBot) => { const out: string[] = []; q.room.state.props.forEach((p) => out.push(`${p.x},${p.y},${p.z},${p.yaw}`)); return out; };
      const ref = posesOf(b[0]!);
      const exp = expected.map((p) => `${p.x},${p.y},${p.z},${p.yaw}`);
      check("the round starts with the seeded layout; every client has exactly the server's poses", lobbySeed === 0 && laid && b.every((q) => JSON.stringify(posesOf(q)) === JSON.stringify(ref)) && JSON.stringify(ref) === JSON.stringify(exp),
        `seed ${b[0]!.room.state.layoutSeed}, ${ref.length} props`);
      const movedIds = expected.map((p, i) => ({ p, i })).filter(({ p, i }) => Math.hypot(p.x - FARM_MAP.props[i]!.pos[0], p.z - FARM_MAP.props[i]!.pos[2]) > 0.3 && propType(FARM_MAP.props[i]!.type).size === "small" && FARM_MAP.props[i]!.pos[1] === 0);
      check("most props stand somewhere new", expected.filter((p, i) => p.x !== Math.fround(Math.round(FARM_MAP.props[i]!.pos[0] * 100) / 100) || p.z !== Math.fround(Math.round(FARM_MAP.props[i]!.pos[2] * 100) / 100)).length > FARM_MAP.props.length * 0.5);
      // Transform into a prop that moved: the copy starts at its new pose (the bot's prediction world mirrors the layout).
      const s = b[1]!;
      const target = movedIds[0]!;
      await tp(s, [target.p.x + 1.6, target.p.y, target.p.z]);
      const r = await s.transform(target.i, { force: true });
      await s.settle(10);
      {
        // The copy appears beside the prop's NEW pose (not its authored one, not on it).
        const r0 = propType(FARM_MAP.props[target.i]!.type).collision.radius;
        const apart = Math.hypot(s.server.x - target.p.x, s.server.z - target.p.z);
        const fromAuthored = Math.hypot(s.server.x - FARM_MAP.props[target.i]!.pos[0], s.server.z - FARM_MAP.props[target.i]!.pos[2]);
        check("transforming into a moved prop: the copy appears beside its new pose", r.ok && apart >= 2 * r0 + PROP_RULES.copyGap - 1e-3 && apart <= 2 * r0 + PROP_RULES.copyGap + Math.max(...PROP_RULES.copyRingExtras) + 1e-3,
          `prop #${target.i} ${FARM_MAP.props[target.i]!.type}, ${r.ok ? "ok" : JSON.stringify(r)}, ${apart.toFixed(2)} m from the new pose, ${fromAuthored.toFixed(2)} m from the authored one`);
      }
      for (const q of b) await q.room.leave(true);
      // Without the hook, each round picks its own seed.
      const c = await room(URL, 4, [], { layoutSeed: undefined });
      await startRound(c);
      const s1 = await waitFor(() => c[0]!.room.state.layoutSeed !== 0, 3000) ? c[0]!.room.state.layoutSeed : 0;
      check("without a fixed seed each match gets a random one", s1 !== 0, `seed ${s1}`);
      for (const q of c) await q.room.leave(true);
    }
  }
} finally {
  for (const s of servers) s.kill("SIGTERM");
}

console.log(failures === 0 ? "\nAll round network checks passed." : `\n${failures} round network check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
