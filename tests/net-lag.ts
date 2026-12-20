/**
 * Hits on a running survivor over a slow connection:  npm run test:net-lag
 *
 * Starts its own servers (LAG_PORT, default 2581, and the ports after it), each with its own
 * simulated round trip. The hunter bot aims and swings by what a real client has on screen: the survivor as
 * they were INTERPOLATION_DELAY_MS before the newest state that has arrived. Survivors sprint straight
 * away from a hunter who stands still, so a swing judged by where they are now comes too late.
 */
import { Client, type Room } from "@colyseus/sdk";
import { spawn, type ChildProcess } from "node:child_process";
import { BALANCE, Button, ClientMessage, FIXED_DT_MS, INTERPOLATION_DELAY_MS, ROOM_NAME, ServerMessage, initPhysics, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { NetBot } from "./support/netBot.js";

const PORT = Number(process.env.LAG_PORT ?? 2581);
const M = BALANCE.melee;
await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

async function startServer(port: number, latency: number): Promise<ChildProcess> {
  const server = spawn(process.execPath, ["--import", "tsx", "--conditions=source", "server/src/index.ts"], {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", TEST_HOOKS: "1", SIMULATED_LATENCY_MS: String(latency) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("server did not start")), 20000);
    server.stdout!.on("data", (d: Buffer) => { if (d.toString().includes("listening")) { clearTimeout(timer); resolve(); } });
  });
  return server;
}

/** Open ground in the yard: the hunter's spot, and the way (+x) the survivors run. */
const SPOT: Vec3 = [Number(process.env.SX ?? 0), 0, Number(process.env.SZ ?? 0)];
/** Two survivors, twice each: two hits don't down anyone, and few bots keep their timing honest. */
const SURVIVORS = 2, RUNS = 2 * SURVIVORS;

/** Share of swings that hit, taken when the survivor is `at` metres away on the hunter's screen. */
async function measure(port: number, at: number, answersProbes = true): Promise<{ hits: number; swings: number; probes: number }> {
  const url = `ws://127.0.0.1:${port}`;
  const host = (await new Client(url).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true, layoutSeed: 7 })) as Room<any, NetRoomState>;
  const h = new NetBot("Hunter", host);
  const sv: NetBot[] = [];
  for (let i = 0; i < SURVIVORS; i++) sv.push(new NetBot(`S${i}`, (await new Client(url).joinById(host.roomId, { name: `S${i}` })) as Room<any, NetRoomState>));
  const all = [h, ...sv];
  h.answersProbes = answersProbes;
  await Promise.all(all.map((b) => b.init()));
  all.forEach((b) => b.setReady(true));
  const idle = async (until: () => boolean, ms: number) => { const end = Date.now() + ms; while (Date.now() < end && !until()) await Promise.all(all.map((b) => b.tick(0, 0))); return until(); };
  if (!(await idle(() => host.state.phase === "active", 30000))) throw new Error("the round didn't start");
  const tp = (b: NetBot, p: Vec3) => b.room.send(ClientMessage.TestTeleport, p);
  tp(h, SPOT);
  sv.forEach((s, i) => tp(s, [SPOT[0] - 8, 0, SPOT[2] - 6 + i * 3]));
  await idle(() => false, 3500); // long enough to have measured the ping
  let hits = 0, swings = 0, listening = () => {};
  host.onStateChange(() => listening());
  for (const s of [...sv, ...sv]) {
    // Every state the hunter receives about them, by server tick.
    const seen: Array<{ t: number; x: number; y: number; z: number }> = [];
    let offset = -Infinity;
    const note = () => {
      const v = h.seen(s.id), t = host.state.tick;
      if (!v?.hasBody || seen.at(-1)?.t === t) return;
      seen.push({ t, x: v.x, y: v.y, z: v.z });
      offset = Math.max(offset, t * FIXED_DT_MS - performance.now());
    };
    listening = note;
    const shown = () => {
      const t = (performance.now() + offset - INTERPOLATION_DELAY_MS) / FIXED_DT_MS;
      const i = seen.findIndex((e) => e.t >= t);
      // Nothing newer has arrived: they are held where they were last seen.
      if (i < 0) return seen.at(-1) ?? null;
      if (i === 0) return null;
      const a = seen[i - 1]!, b = seen[i]!, k = (t - a.t) / (b.t - a.t);
      return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
    };
    tp(s, [SPOT[0] + 0.9, 0, SPOT[2]]);
    await idle(() => Math.abs(s.server.x - SPOT[0] - 0.9) < 0.3, 2000);
    await idle(() => false, 500);
    const before = h.hits.length;
    let swung = false;
    for (let i = 0; i < 60; i++) {
      const p = shown(), me = h.server;
      const d = p ? Math.hypot(p.x - me.x, p.z - me.z) : 0;
      const go = !swung && p !== null && d >= at;
      if (go) { swung = true; swings++; }
      await Promise.all([
        h.tick(go ? Button.Attack : 0, p ? Math.atan2(-(p.x - me.x), -(p.z - me.z)) : 0, -0.1),
        s.tick(i < 45 ? Button.Forward | Button.Sprint : 0, -Math.PI / 2),
      ]);
    }
    await idle(() => false, 400);
    if (h.hits.length > before) hits++;
    tp(s, [SPOT[0] - 8, 0, SPOT[2] + 8]);
    await idle(() => false, 400);
  }
  const probes = all.map((b) => b.received.filter((m) => m.type === ServerMessage.Probe).length);
  if (probes.slice(1).some((n) => n > 0)) throw new Error("a survivor was probed");
  await Promise.all(all.map((b) => b.room.leave().catch(() => 0)));
  return { hits, swings, probes: probes[0]! };
}

const servers: ChildProcess[] = [];
try {
  // Centre to centre. A body's near side is ~0.35 m closer than its middle, plus the padding.
  const inReach = 2.2, outOfReach = M.range + 1.6;
  const pings = [0, 80, 150];
  servers.push(...(await Promise.all(pings.map((ms, i) => startServer(PORT + i, ms)))));
  const near = Promise.all(pings.map((_, i) => measure(PORT + i, inReach)));
  const far = Promise.all(pings.map((_, i) => measure(PORT + i, outOfReach)));
  const mute = measure(PORT + 2, inReach, false);
  const [n, f, q] = await Promise.all([near, far, mute]);
  pings.forEach((ms, i) => {
    check(`${ms} ms: a sprinter in reach on the hunter's screen is hit`, n[i]!.swings === RUNS && n[i]!.hits >= RUNS - 1, `${n[i]!.hits}/${n[i]!.swings}`);
    check(`${ms} ms: one out of reach there isn't`, f[i]!.swings === RUNS && f[i]!.hits === 0, `${f[i]!.hits}/${f[i]!.swings}`);
  });
  check("the hunter is probed, nobody else", n.every((r) => r.probes > 5));
  check("a client that doesn't answer gets no allowance", q.swings === RUNS && q.hits <= 1, `${q.hits}/${q.swings} at 150 ms`);
} finally {
  servers.forEach((s) => s.kill());
}
console.log(failures === 0 ? "\nAll lag checks passed." : `\n${failures} lag check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
