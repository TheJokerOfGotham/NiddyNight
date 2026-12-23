/**
 * Hits on a running survivor, and landings on a running hunter's head, over a slow connection:  npm run test:net-lag
 *
 * Starts its own servers (LAG_PORT, default 2581, and the five ports after it), each with its own
 * simulated round trip. The hunter bot aims and swings by what a real client has on screen: the survivor as
 * they were INTERPOLATION_DELAY_MS before the newest state that has arrived. Survivors sprint straight
 * away from a hunter who stands still, so a swing judged by where they are now comes too late.
 * Then the other way round: the hunter runs, and a disguised survivor jumps and steers so as to come
 * down on the hunter as drawn (or beside them, which must do nothing).
 */
import { Client, type Room } from "@colyseus/sdk";
import { spawn, type ChildProcess } from "node:child_process";
import { BALANCE, Button, ClientMessage, FARM_MAP, FIXED_DT, FIXED_DT_MS, HUNTER_FORM, INTERPOLATION_DELAY_MS, MOVEMENT, ROOM_NAME, ServerMessage, createMoveState, headJumpCrown, headJumpReach, initPhysics, stepMovement, type NetRoomState, type Vec3 } from "@niddynight/shared";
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
async function measure(port: number, at: number, answersProbes = true): Promise<{ hits: number; swings: number; probes: number[] }> {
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
  await Promise.all(all.map((b) => b.room.leave().catch(() => 0)));
  return { hits, swings, probes };
}

/**
 * Head-jumps on a running hunter by one disguised survivor, steering in the air so as to come down `beside`
 * metres to the side of the hunter as drawn: which landed (a stun, or a bonk while the hunter is immune).
 * A try counts only if it tested the rule, whatever came of it: the bot really came down where it aimed on its
 * own screen, and neither its loop nor the states it draws from stalled on the way (this runs in real time).
 */
async function jumps(port: number, type: string, runs: ReadonlyArray<{ sprint: boolean; beside?: boolean }>): Promise<boolean[]> {
  const url = `ws://127.0.0.1:${port}`;
  const host = (await new Client(url).create(ROOM_NAME, { name: "Hunter", preferHunter: true, fastRound: true, layoutSeed: 7 })) as Room<any, NetRoomState>;
  const h = new NetBot("Hunter", host), j = new NetBot("Jumper", (await new Client(url).joinById(host.roomId, { name: "Jumper" })) as Room<any, NetRoomState>);
  const all = [h, j];
  await Promise.all(all.map((b) => b.init()));
  all.forEach((b) => b.setReady(true));
  const idle = async (until: () => boolean, ms: number) => { const end = Date.now() + ms; while (Date.now() < end && !until()) await Promise.all(all.map((b) => b.tick(0, 0))); return until(); };
  if (!(await idle(() => host.state.phase === "active", 30000))) throw new Error("the round didn't start");
  const tp = async (b: NetBot, p: Vec3) => { const seq = b.server.spawnSeq; b.room.send(ClientMessage.TestTeleport, p); await idle(() => b.server.spawnSeq !== seq, 3000); await idle(() => false, 400); };
  // A straight line across the yard the hunter can run along, in this layout.
  const O: Vec3 = [-1, 0, -6], AT = 10;
  let yaw = NaN, dx = 0, dz = 0;
  for (let k = 0; k < 24 && Number.isNaN(yaw); k++) {
    const a = (k / 24) * Math.PI * 2, s = createMoveState(O[0] + Math.sin(a) * AT, 0.92, O[2] + Math.cos(a) * AT);
    let open = true;
    for (let i = 0; i < 160 && open; i++) {
      stepMovement(h.phys, h.collider, s, { buttons: Button.Forward | Button.Sprint, yaw: a, pitch: 0 }, FIXED_DT, HUNTER_FORM.params);
      open = (i < 16 || Math.hypot(s.vx, s.vz) > BALANCE.hunter.sprintSpeed - 0.1) && Math.abs(s.y - 0.92) < 0.05;
    }
    if (open) { yaw = a; dx = -Math.sin(a); dz = -Math.cos(a); }
  }
  if (Number.isNaN(yaw)) throw new Error("no clear line to run along");
  await tp(h, [O[0], 0, O[2] + 20]);
  let disguised = false;
  for (const p of FARM_MAP.props.filter((q) => q.type === type)) {
    const at = host.state.props.at(p.id)!;
    if (disguised || at.y > 0.6) continue;
    await tp(j, [at.x + 1.5, 0, at.z]);
    disguised = (await j.transform(p.id, { force: true })).ok;
  }
  if (!disguised) throw new Error(`no ${type} to become`);
  const seen: Array<{ t: number; x: number; y: number; z: number }> = [];
  let offset = -Infinity;
  j.room.onStateChange(() => {
    const v = j.seen(h.id), t = j.room.state.tick;
    if (!v?.hasBody || seen.at(-1)?.t === t) return;
    seen.push({ t, x: v.x, y: v.y, z: v.z });
    offset = Math.max(offset, t * FIXED_DT_MS - performance.now());
  });
  let starved = false;
  const shown = () => {
    const t = (performance.now() + offset - INTERPOLATION_DELAY_MS) / FIXED_DT_MS;
    const i = seen.findIndex((e) => e.t >= t);
    if (i < 0) starved = true;
    if (i <= 0) return i < 0 ? seen.at(-1)! : seen[0]!;
    const a = seen[i - 1]!, b = seen[i]!, k = (t - a.t) / (b.t - a.t);
    return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, z: a.z + (b.z - a.z) * k };
  };
  const P = j.form.params, G = MOVEMENT.gravity, landed: boolean[] = [];
  for (let i = 0, tries = 0; i < runs.length; ) {
    if (++tries > runs.length + 12) throw new Error(`${type}: too many tries spoiled by a stall or a bad aim (is the machine busy?)`);
    const run = runs[i]!;
    await idle(() => !(h.server.stun > 0), 9000);
    const speed = run.sprint ? BALANCE.hunter.sprintSpeed : BALANCE.hunter.walkSpeed;
    const side = run.beside ? headJumpReach(j.form.shape.radius) + 0.5 : 0;
    await tp(h, [O[0] - dx * AT, 0, O[2] - dz * AT]);
    await tp(j, [O[0] + dz * side, 0, O[2] - dx * side]);
    const before = j.events.length;
    let jumped = -1, last = 0, longest = 0, above = false, off = NaN, late = false;
    for (let k = 0; k < 110 && (jumped < 0 || k < jumped + 45); k++) {
      if (jumped < 0) starved = false;
      const p = shown(), s = j.state, now = performance.now();
      if (jumped >= 0 && Number.isNaN(off)) {
        longest = Math.max(longest, now - last);
        const over = s.y + j.form.centerToBase > headJumpCrown(p.y);
        if (above && !over) late = starved;
        if (above && !over) off = Math.hypot(s.x - p.x - dz * side, s.z - p.z + dx * side);
        above = over;
      }
      last = now;
      // When we come down through the crown, and how far off we'd be by then.
      const vy = jumped < 0 ? P.jumpSpeed : s.vy, disc = vy * vy + 2 * G * (s.y + j.form.centerToBase - headJumpCrown(p.y));
      const T = disc > 0 ? (vy + Math.sqrt(disc)) / G : 0;
      const ex = p.x + dx * speed * T + dz * side - s.x - s.vx * T, ez = p.z + dz * speed * T - dx * side - s.z - s.vz * T, e = Math.hypot(ex, ez);
      let b = 0, y = 0;
      if (jumped < 0 && k > 5 && e < 0.35 * P.airAccel * T * T) { jumped = k; b = Button.Jump; }
      if (jumped >= 0 && T > 0.05 && e / T > P.airAccel * FIXED_DT * 2) { b |= Button.Forward; y = Math.atan2(-ex, -ez); }
      await Promise.all([j.tick(b, y), h.tick(Button.Forward | (run.sprint ? Button.Sprint : 0), yaw)]);
    }
    await idle(() => false, 400);
    if (jumped < 0 || late || longest > 50 || !(off < 0.3)) {
      console.log(`      (try again: ${jumped < 0 ? "never jumped" : `longest step ${longest.toFixed(0)} ms, ${off.toFixed(2)} m off the aim${late ? ", states late" : ""}`})`);
      continue;
    }
    i++;
    landed.push(j.events.slice(before).some((ev) => ev.kind === "stunned" || ev.kind === "head_bonk"));
  }
  await Promise.all(all.map((b) => b.room.leave().catch(() => 0)));
  return landed;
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
  check("everyone in the round is probed, at the same pace whatever their role", n.every((r) => r.probes.every((c) => c > 5 && Math.abs(c - r.probes[0]!) <= 2)), n.map((r) => r.probes.join("/")).join(" "));
  check("a client that doesn't answer gets no allowance", q.swings === RUNS && q.hits <= 1, `${q.hits}/${q.swings} at 150 ms`);
  servers.splice(0).forEach((s) => s.kill());

  const jumpPings = [0, 100, 200], runs = [{ sprint: false }, { sprint: true }, { sprint: true }, { sprint: true, beside: true }];
  servers.push(...(await Promise.all(jumpPings.map((ms, i) => startServer(PORT + pings.length + i, ms)))));
  for (const type of ["bucket", "hay_bale"]) {
    const got = await Promise.all(jumpPings.map((_, i) => jumps(PORT + pings.length + i, type, runs)));
    jumpPings.forEach((ms, i) => {
      check(`${ms} ms: a ${type} landing on a running hunter as drawn (walk, sprint, sprint) stuns them`, got[i]!.slice(0, 3).every(Boolean), got[i]!.slice(0, 3).join(","));
      check(`${ms} ms: a ${type} landing half a metre beside them doesn't`, !got[i]![3]);
    });
  }
} finally {
  servers.forEach((s) => s.kill());
}
console.log(failures === 0 ? "\nAll lag checks passed." : `\n${failures} lag check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
