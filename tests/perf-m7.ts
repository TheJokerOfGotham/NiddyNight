/**
 * Milestone 7 performance: every scene at Low, Medium and High.
 *   CLIENT_URL=… SERVER_URL=… SERVER_LOG=<server stdout file> npx tsx --conditions=source tests/perf-m7.ts
 *   (the server must run with TEST_HOOKS=1)
 *
 * Frame cost per scene:
 *  - average: pipelined throughput (300 frames, one GPU sync at the end), the
 *    Milestone 6 method, so the numbers compare with the M6 baseline;
 *  - 95th percentile: 300 frames timed in 5-frame windows, each ending in a
 *    GPU sync. Every sync drains the pipeline, so window times read ~40%
 *    above throughput: a deliberately pessimistic percentile.
 * Also draw calls, triangles, GPU resources (geometries, textures, shader
 * programs) and client game-logic CPU per frame (mean and p95 of the last 240
 * game frames, after 4 s of play).
 * Server tick time comes from the server's own periodic log line.
 */
import { chromium, type Page } from "playwright";
import { Client, type Room } from "@colyseus/sdk";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { Button, ClientMessage, FARM_MAP, doorCenter, initPhysics, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";
import { NetBot, sleep } from "./support/netBot.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const OUT = process.env.OUT ?? "test-artifacts/m7/perf";
const W = Number(process.env.WIDTH ?? 1920), H = Number(process.env.HEIGHT ?? 1080);
mkdirSync(OUT, { recursive: true });
await initPhysics();

const look = (cx: number, cy: number, cz: number, tx: number, ty: number, tz: number) => {
  const dx = tx - cx, dy = ty - cy, dz = tz - cz;
  return [cx, cy, cz, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))] as const;
};
const FREE: Record<string, readonly number[]> = {
  "whole farm (overview)": look(-4, 48, 46, -6, 0, -12),
  "cornfield path": look(-31, 1.7, -17.6, -31, 1.4, -30),
  "farmhouse interior (living room)": look(-17.6, 2.0, 4.8, -25.5, 1.2, 8.7),
  "barn interior": look(7.2, 2.0, -3.5, 22, 1.8, -11),
  // Milestone 8 areas (no M7 baseline: compared against the budgets).
  "M8 orchard lane": look(20, 1.7, -50, 20, 1.4, -80),
  "M8 north cornfield clearing": look(-21, 1.7, -65, -32, 1.2, -65),
  "M8 stable interior": look(53.5, 2.0, 0, 68, 1.6, -4),
  "M8 pasture overview": look(36, 22, 30, 70, 0, -30),
  "M8 whole map (overview)": look(18, 70, 60, 18, 0, -30),
};

interface Row { level: string; scene: string; avg: number; winAvg: number; p95: number; calls: number; tris: number; geos: number; tex: number; progs: number; cpu: number; cpuP95: number }
const rows: Row[] = [];
async function measure(p: Page, level: string, scene: string, before?: () => Promise<void>): Promise<void> {
  // 4 s of normal play first: the client CPU figure is the mean / p95 of the last 240 game frames.
  await p.waitForTimeout(4000);
  // Things that must be on screen during the timed frames (e.g. the hunter's own scan and slam).
  if (before) await before();
  const r = await p.evaluate(() => {
    const cpu = (window as any).__niddy.renderInfo();
    const n = (window as any).__niddy;
    n.benchmark(20);
    // Average: pipelined throughput over 300 frames (the Milestone 6 method, so the numbers compare).
    const avg = Math.min(n.benchmark(150), n.benchmark(150));
    // Distribution: 5-frame GPU-synced windows (each sync drains the pipeline, so these read high).
    const b = n.benchmarkFrames(300);
    const info = n.renderInfo();
    return { avg, frames: b.frames as number[], memory: b.memory, programs: b.programs, calls: info.calls, tris: info.triangles, cpu: cpu.simCpuMs, cpuP95: cpu.simCpuP95 };
  });
  const f = [...r.frames].sort((a, b) => a - b);
  const winAvg = f.reduce((s, v) => s + v, 0) / f.length;
  const avg = r.avg as number;
  const p95 = f[Math.floor(f.length * 0.95)]!;
  const row = { level, scene, avg, winAvg, p95, calls: r.calls, tris: r.tris, geos: r.memory.geometries, tex: r.memory.textures, progs: r.programs, cpu: r.cpu, cpuP95: r.cpuP95 };
  rows.push(row);
  console.log(`${level.padEnd(6)} ${scene.padEnd(44)} avg ${avg.toFixed(2).padStart(6)} ms  win ${winAvg.toFixed(2).padStart(6)}  p95 ${p95.toFixed(2).padStart(6)} ms  calls ${String(row.calls).padStart(3)}  tris ${String(row.tris).padStart(7)}  geo ${row.geos} tex ${row.tex} prog ${row.progs}  cpu ${row.cpu.toFixed(2)} (p95 ${row.cpuP95.toFixed(2)}) ms`);
}

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
const gpu = await (async () => { const p = await browser.newPage(); const g = await p.evaluate(() => { const gl = document.createElement("canvas").getContext("webgl2")!; return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")!.UNMASKED_RENDERER_WEBGL); }); await p.close(); return g; })();
console.log(`GPU: ${gpu}\nViewport: ${W}x${H} @1x\n`);

for (const level of (process.env.LEVELS?.split(",") ?? ["low", "medium", "high"]) as Array<"low" | "medium" | "high">) {
  // ---- free-camera views (no room)
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctx.addInitScript("window.__name = (f) => f;");
  const page = await ctx.newPage();
  await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip&quality=${level}`);
  await page.waitForFunction(() => !!(window as any).__niddy);
  await page.evaluate(() => { document.getElementById("lobby")!.hidden = true; (window as any).__niddy.setRain(false); });
  for (const [name, v] of Object.entries(process.env.AB || process.env.ROUND_ONLY ? {} : FREE)) {
    await page.evaluate((c) => (window as any).__niddy.setCamera(...c), v as number[]);
    await measure(page, level, name);
    if (level === "high" || level === "low") await page.screenshot({ path: `${OUT}/${level}-${name.split(" ")[0]}-${name.split(" ")[1] ?? ""}.png` });
  }
  await ctx.close();

  // ---- a live six-player round from the hunter's view
  const ctx2 = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctx2.addInitScript("window.__name = (f) => f;");
  const hp = await ctx2.newPage();
  await hp.goto(`${CLIENT_URL}/?debug=1&lineup=skip&quality=${level}&hunter=1&fast=1&thunder=3`);
  await hp.fill("#name-input", "PerfHunter");
  await hp.click("#create-btn");
  await hp.waitForSelector("#hud:not([hidden])");
  const code = (await hp.textContent("#room-code"))!.trim();
  const bots: NetBot[] = [];
  for (let i = 1; i <= 5; i++) { const b = new NetBot(`S${i}`, (await new Client(SERVER_URL).joinById(code, { name: `S${i}` })) as Room<any, NetRoomState>); await b.init(); bots.push(b); }
  await hp.evaluate(() => { document.getElementById("pause")!.hidden = true; (window as any).__niddy.ready(); });
  bots.forEach((b) => b.setReady(true));
  await hp.waitForFunction(() => (window as any).__niddy.snapshot()?.phase === "active", null, { timeout: 20000 });
  const tp = async (b: NetBot, at: Vec3) => { const seq = b.server.spawnSeq; b.room.send(ClientMessage.TestTeleport, [at[0], at[1], at[2]]); const t0 = Date.now(); while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0); await b.settle(6); };
  const near = (type: string, x: number, z: number) => FARM_MAP.props.filter((p) => p.type === type).sort((a, b) => Math.hypot(a.pos[0] - x, a.pos[2] - z) - Math.hypot(b.pos[0] - x, b.pos[2] - z))[0]!;
  for (const [i, t, x, z] of [[0, "drum", -6.5, 3], [1, "tire", -9.5, -9], [2, "barrel", 13.4, 5.2]] as const) {
    const p = near(t, x, z);
    await tp(bots[i]!, [p.pos[0] + 1.8, 0, p.pos[2]]);
    await bots[i]!.transform(p.id, { force: true });
  }
  for (let i = 0; i < 5; i++) await tp(bots[i]!, [-4 + i * 1.8, 0, -8 - (i % 2) * 2]);
  await hp.evaluate(() => { (window as any).__niddy.teleport(-1, 0, -1); });
  await sleep(800);
  await hp.evaluate(() => { (window as any).__niddy.setLook(0, -0.12); (window as any).__niddy.setRain(false); });
  let go = true;
  const loops = bots.map(async (b, i) => { let k = 0; while (go) await b.tick(Button.Forward | (i >= 3 && k % 90 < 45 ? Button.Sprint : 0), Math.PI / 2 + Math.sin(k++ / 25 + i) * 1.4); });
  await sleep(1000);
  await measure(hp, level, "6-player round (hunter view, 5 moving, 3 disguised)");
  if (process.env.AB) {
    // Where the round frame goes: point lights, then each named scene object hidden in turn.
    const ab = await hp.evaluate(() => {
      const n = (window as any).__niddy;
      const bench = () => { n.benchmark(30); const r = [n.benchmark(120), n.benchmark(120), n.benchmark(120)].sort((a, b) => a - b); return r[1]; };
      const base = bench();
      const out: Record<string, number> = {};
      for (const k of [11, 6, 0]) { n.limitPointLights(k); bench(); out[`lights ${k}`] = +(base - bench()).toFixed(2); }
      n.limitPointLights(99); bench();
      for (const name of n.sceneObjects() as string[]) { n.setVisible(name, false); out[name] = +(base - bench()).toFixed(2); n.setVisible(name, true); }
      return { base, out };
    });
    console.log(`AB ${level} round: base ${ab.base.toFixed(2)} ms; saved: ${JSON.stringify(ab.out)}`);
  }
  if (level !== "medium") await hp.screenshot({ path: `${OUT}/${level}-round.png` });
  // Everything at once: decoy, scan, slam, barn lights off, a door swinging, rain, thunder every 3 s.
  go = false;
  await Promise.all(loops);
  go = true;
  await bots[0]!.tick(Button.Ability1, 0);
  const sw = FARM_MAP.interactives.switches.find((s) => s.group === "barn")!;
  await tp(bots[3]!, sw.stand);
  await bots[3]!.tick(Button.Interact, 0); await bots[3]!.tick(0, 0);
  const fc = doorCenter(FARM_MAP.interactives.doors.find((d) => d.id === "house_front")!);
  await tp(bots[4]!, [fc[0], fc[1], fc[2] - 1.1]);
  const loops2 = [
    ...bots.slice(0, 3).map(async (b, i) => { let k = 0; while (go) await b.tick(Button.Forward | (k++ % 40 === 0 ? Button.Ability2 : 0), Math.PI / 2 + Math.sin(k / 20 + i)); }),
    (async () => { let k = 0; while (go) await bots[4]!.tick(k++ % 40 === 0 ? Button.Interact : 0, Math.PI); })(),
    (async () => { while (go) await bots[3]!.tick(0, 0); })(),
  ];
  await hp.evaluate(() => (window as any).__niddy.setRain(true));
  await sleep(800);
  await measure(hp, level, "6-player round + every effect at once", async () => {
    await hp.keyboard.press("KeyQ");
    await hp.keyboard.press("KeyF");
    await sleep(200);
  });
  if (level !== "medium") await hp.screenshot({ path: `${OUT}/${level}-round-effects.png` });
  go = false;
  await Promise.all(loops2);
  for (const b of bots) await b.room.leave(true);
  await ctx2.close();
}
await browser.close();

let serverLine = "";
if (process.env.SERVER_LOG) {
  const lines = readFileSync(process.env.SERVER_LOG, "utf8").split("\n").filter((l) => /tick cost.*6 players/.test(l));
  serverLine = lines.slice(-6).join("\n");
  console.log(`\nServer tick (last 6 reports with 6 players):\n${serverLine}`);
}
const table = ["| Level | Scene | Avg ms | Window avg ms | Window p95 ms | Draw calls | Triangles | Geometries | Textures | Programs | Client CPU ms (avg / p95) |", "|---|---|---|---|---|---|---|---|---|---|---|",
  ...rows.map((r) => `| ${r.level} | ${r.scene} | ${r.avg.toFixed(2)} | ${r.winAvg.toFixed(2)} | ${r.p95.toFixed(2)} | ${r.calls} | ${r.tris} | ${r.geos} | ${r.tex} | ${r.progs} | ${r.cpu.toFixed(2)} / ${r.cpuP95.toFixed(2)} |`)].join("\n");
writeFileSync(`${OUT}/perf-m7.md`, `GPU: ${gpu}\nViewport: ${W}x${H} @1x\n\n${table}\n\nServer tick:\n${serverLine}\n`);
process.exit(0);
