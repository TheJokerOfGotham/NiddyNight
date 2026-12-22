/**
 * Client/server performance on this machine's GPU.
 *   npm run dev:server && npm run dev:client
 *   CLIENT_URL=http://localhost:5173 SERVER_URL=ws://localhost:2567 npm run test:perf
 *
 * Five SDK bots run around the yard in the same room so the measured client
 * renders and interpolates 5 remote players; then, in a second room, five bots
 * transform into yard props and keep moving, so the client drives 5
 * player-controlled prop instances every frame.
 */
import { chromium, type Page } from "playwright";
import { Client, type Room } from "@colyseus/sdk";
import { mkdirSync } from "node:fs";
import { Button, ClientMessage, FARM_MAP, ROOM_NAME, doorCenter, initPhysics, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";
import { NetBot } from "./support/netBot.js";

const OUT = process.env.OUT ?? "test-artifacts/m3";
mkdirSync(OUT, { recursive: true });
await initPhysics();

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const W = Number(process.env.WIDTH ?? 1920), H = Number(process.env.HEIGHT ?? 1080);
// Milestone 7: QUALITY=low/medium/high (unset = the client default, Medium).
const QUALITY = process.env.QUALITY ? `&quality=${process.env.QUALITY}` : "";

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await ctx.addInitScript("window.__name = (f) => f;");
const page = await ctx.newPage();
await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip${QUALITY}`);
await page.waitForFunction(() => !!(window as any).__niddy);
const gpu = await page.evaluate(() => {
  const gl = document.createElement("canvas").getContext("webgl2")!;
  return gl.getParameter(gl.getExtension("WEBGL_debug_renderer_info")!.UNMASKED_RENDERER_WEBGL);
});
console.log(`GPU: ${gpu}\nViewport: ${W}x${H} @1x\n`);

/**
 * Frame cost = renderer.benchmark(): N frames rendered back to back, then a GPU
 * sync, so the number is the real CPU+GPU cost of a frame on this machine.
 * (rAF-based fps is unreliable with vsync disabled in headless Chromium.)
 */
async function measure(p: Page) {
  await p.waitForTimeout(600);
  return p.evaluate(() => {
    const n = (window as any).__niddy;
    n.benchmark(20); // warm-up
    const ms = Math.min(n.benchmark(120), n.benchmark(120));
    const info = n.renderInfo();
    return { ms, calls: info.calls, tris: info.triangles, sim: info.simCpuMs };
  });
}
const row = (name: string, r: Awaited<ReturnType<typeof measure>>) =>
  console.log(`${name.padEnd(34)} frame ${r.ms.toFixed(2).padStart(6)} ms  (≈${Math.round(1000 / r.ms).toString().padStart(4)} fps max)   draw calls ${String(r.calls).padStart(2)}   triangles ${r.tris}`);

// --- Free-camera views of the heaviest areas (lobby, no room) ---
await page.evaluate(() => { document.getElementById("lobby")!.hidden = true; });
const views: Record<string, number[]> = {
  "overview (whole farm in view)": [-4, 48, 46, Math.atan2(2, 58), -0.68],
  "farmhouse attic": [-11.5, 5.3, 10.4, 1.55, -0.05],
  "root cellar room 1": [-30.25, -1.0, -3.4, 0.1, -0.2],
  "cornfield, standing in a path": [-31, 1.6, -18.5, 0, -0.05],
  "yard, looking at the farmhouse": [-6, 1.7, -7, 2.4, 0],
  "farmhouse living room": [-17.6, 2.0, 4.8, 2.0, -0.08],
  "barn interior": [7.2, 1.7, -3.5, -1.1, 0],
  "silo yard": [12, 1.7, -21, -0.85, 0.05],
};
console.log("Free camera (lobby):");
const propCost: string[] = [];
for (const [name, v] of Object.entries(views)) {
  await page.evaluate((c) => (window as any).__niddy.setCamera(...c), v);
  const withProps = await measure(page);
  row(name, withProps);
  // Same view, same session, props hidden: isolates what the props cost (GPU clocks vary between runs).
  // AB=0 skips it, so a run renders exactly as much as the Milestone 2 baseline did (the iGPU heats up).
  if (process.env.AB === "0") continue;
  await page.evaluate(() => (window as any).__niddy.setVisible("props", false));
  const without = await measure(page);
  await page.evaluate(() => (window as any).__niddy.setVisible("props", true));
  propCost.push(`${name.padEnd(34)} with props ${withProps.ms.toFixed(2)} ms, without ${without.ms.toFixed(2)} ms  (props: ${(withProps.ms - without.ms >= 0 ? "+" : "")}${(withProps.ms - without.ms).toFixed(2)} ms)`);
}
if (propCost.length) {
  console.log("\nCost of the props batch (A/B in the same session):");
  for (const l of propCost) console.log(l);
}

// --- In a room with 5 remote players moving around ---
await page.evaluate(() => { document.getElementById("lobby")!.hidden = false; });
await page.fill("#name-input", "Perf");
await page.click("#create-btn");
await page.waitForSelector("#hud:not([hidden])");
const code = (await page.textContent("#room-code"))!.trim();
const bots = await Promise.all([1, 2, 3, 4, 5].map((i) => new Client(SERVER_URL).joinById<NetRoomState>(code, { name: `Bot${i}` })));
let seq = 0;
const timer = setInterval(() => {
  seq += 2;
  const t = Date.now() / 1000;
  bots.forEach((b, i) => {
    const yaw = t * 0.8 + i * 1.3;
    const btn = Button.Forward | (i % 2 ? Button.Sprint : 0) | (Math.floor(t * 2 + i) % 7 === 0 ? Button.Jump : 0);
    b.send(ClientMessage.Input, [[seq - 1, btn, yaw, 0], [seq, btn, yaw, 0]]);
  });
}, 1000 / 30);
await page.evaluate(() => { document.getElementById("pause")!.hidden = true; (window as any).__niddy.setLook(0, -0.05); });
await page.waitForTimeout(1500);
const remotes = await page.evaluate(() => Object.values((window as any).__niddy.snapshot().remotes).filter((r: any) => r.visible).length);
console.log(`\nIn a room (${remotes} remote players visible and moving):`);
const inRoom = await measure(page);
await page.screenshot({ path: `${OUT}/perf-yard-5-players.png` });
row("yard, 5 players running around", inRoom);
console.log(`game logic per frame (prediction + interpolation + camera): ${inRoom.sim.toFixed(3)} ms`);

clearInterval(timer);
for (const b of bots) await b.leave(true);

// --- Second room: five players transformed into props, moving ---
const ctx2 = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
await ctx2.addInitScript("window.__name = (f) => f;");
const page2 = await ctx2.newPage();
const host = (await new Client(SERVER_URL).create(ROOM_NAME, { name: "PropBot1" })) as Room<any, NetRoomState>;
const propBots = [new NetBot("PropBot1", host)];
for (let i = 2; i <= 5; i++) propBots.push(new NetBot(`PropBot${i}`, (await new Client(SERVER_URL).joinById(host.roomId, { name: `PropBot${i}` })) as Room<any, NetRoomState>));
await Promise.all(propBots.map((b) => b.init()));
const near = (type: string, x: number, z: number) => FARM_MAP.props.filter((p) => p.type === type).sort((a, b) => Math.hypot(a.pos[0] - x, a.pos[2] - z) - Math.hypot(b.pos[0] - x, b.pos[2] - z))[0]!.id;
const plan: Array<[number, number, number]> = [
  [-4.6, 1.2, near("drum", -6.5, 3)], [-7.5, -7.4, near("tire", -9.5, -9)], [-4.4, -13.8, near("sack", -4.4, -16.2)],
  [2.4, -11.0, near("tire", 4.6, -11.6)], [-4.5, 11.5, near("wheelbarrow", -5.4, 13.9)],
];
// The garden bench stands in the straight way to the wheelbarrow.
const AROUND_BENCH: Array<[number, number]> = [[-2.5, 6], [-2.5, 10.5]];
const results = await Promise.all(propBots.map(async (b, i) => { await b.walk([...(i === 4 ? AROUND_BENCH : []), [plan[i]![0], plan[i]![1]]]); return b.transform(plan[i]![2]); }));
console.log(`\nIn a room with 5 players transformed into props (${results.filter((r) => r.ok).length}/5 transformed), all moving:`);
await page2.goto(`${CLIENT_URL}/?debug=1&lineup=skip${QUALITY}`);
await page2.fill("#name-input", "Perf");
await page2.click("#join-open");
await page2.fill("#code-input", host.roomId);
await page2.click("#join-btn");
await page2.waitForSelector("#hud:not([hidden])");
await page2.evaluate(() => { document.getElementById("pause")!.hidden = true; (window as any).__niddy.setLook(Math.PI * 0.85, -0.12); });
let running = true;
const loops = propBots.map(async (b, i) => { let k = 0; while (running) await b.tick(Button.Forward, Math.sin(k++ / 20 + i) * 2.5); });
await page2.waitForTimeout(1500);
const props = await measure(page2);
await page2.screenshot({ path: `${OUT}/perf-yard-5-prop-players.png` });
row("yard, 5 prop players moving", props);
console.log(`game logic per frame (prediction + interpolation + camera + crosshair + props): ${props.sim.toFixed(3)} ms`);
running = false;
await Promise.all(loops);
for (const b of propBots) await b.room.leave(true);

// --- Third room (needs a TEST_HOOKS=1 server): a live round with Milestone 6 effects all at once ---
if (process.env.CHAOS !== "0") {
  const ctx3 = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctx3.addInitScript("window.__name = (f) => f;");
  const page3 = await ctx3.newPage();
  await page3.goto(`${CLIENT_URL}/?debug=1&lineup=skip&hunter=1&fast=1&thunder=3${QUALITY}`);
  await page3.fill("#name-input", "PerfHunter");
  await page3.click("#create-btn");
  await page3.waitForSelector("#hud:not([hidden])");
  const code = (await page3.textContent("#room-code"))!.trim();
  const cb: NetBot[] = [];
  for (let i = 1; i <= 5; i++) cb.push(new NetBot(`Chaos${i}`, (await new Client(SERVER_URL).joinById(code, { name: `Chaos${i}` })) as Room<any, NetRoomState>));
  await Promise.all(cb.map((b) => b.init()));
  await page3.evaluate(() => { document.getElementById("pause")!.hidden = true; (window as any).__niddy.ready(); });
  cb.forEach((b) => b.setReady(true));
  await page3.waitForFunction(() => (window as any).__niddy.snapshot().phase === "active", null, { timeout: 20000 });
  const tp = async (b: NetBot, at: Vec3) => {
    const seq = b.server.spawnSeq;
    b.room.send(ClientMessage.TestTeleport, [at[0], at[1], at[2]]);
    const t0 = Date.now();
    while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
    await b.settle(6);
  };
  // Three disguised survivors in the yard, each dropping a decoy and bursting around.
  const disguises: Array<[Vec3, number]> = [[[-4.6, 0, 1.2], near("drum", -6.5, 3)], [[-7.5, 0, -7.4], near("tire", -9.5, -9)], [[2.4, 0, -11.0], near("tire", 4.6, -11.6)]];
  await Promise.all(disguises.map(async ([at, prop], i) => { await tp(cb[i]!, at); await cb[i]!.transform(prop, { force: true }); await tp(cb[i]!, [-2 + i * 2.5, 0, -8]); await cb[i]!.tick(Button.Ability1, 0); }));
  // Lights off in the barn, the house breaker flickering back on, a door swinging, the bell ringing.
  const ix = FARM_MAP.interactives;
  await tp(cb[3]!, ix.switches.find((x) => x.group === "barn")!.stand);
  await cb[3]!.tick(Button.Interact, 0);
  const front = doorCenter(ix.doors.find((d) => d.id === "house_front")!);
  await tp(cb[4]!, [front[0], front[1], front[2] - 1.1]);
  await page3.evaluate(() => (window as any).__niddy.teleport(-1, 0, -2));
  await page3.waitForTimeout(800);
  await page3.evaluate(() => (window as any).__niddy.setLook(Math.PI * 0.95, -0.15));
  let go = true;
  const chaos = [
    ...cb.slice(0, 3).map(async (b, i) => { let k = 0; while (go) await b.tick(Button.Forward | (k++ % 40 === 0 ? Button.Ability2 : 0), Math.sin(k / 15 + i) * 2.5); }),
    (async () => { let k = 0; while (go) await cb[4]!.tick(k++ % 40 === 0 ? Button.Interact : 0, Math.PI); })(), // the front door opens and closes
    (async () => { while (go) await cb[3]!.tick(0, 0); })(),
  ];
  await page3.waitForTimeout(1500);
  // The hunter scans and slams while we measure (pulse, shockwave, dust, shake).
  await page3.keyboard.press("KeyQ");
  await page3.keyboard.press("KeyF");
  await page3.waitForTimeout(250);
  const fx = await measure(page3);
  const st = await page3.evaluate(() => { const s = (window as any).__niddy.snapshot(); return { decoys: Object.keys(s.decoys).length, copies: s.copies.length, effects: s.effectsActive, lights: s.lights.map((l: any) => l.on) }; });
  await page3.screenshot({ path: `${OUT}/perf-round-with-effects.png` });
  console.log(`\nA live round with Milestone 6 effects at once (${st.copies} prop copies incl. ${st.decoys} decoys, ${st.effects} particle bursts, lights ${JSON.stringify(st.lights)}, door swinging, thunder every 3 s, scan + slam):`);
  row("yard, round with effects", fx);
  console.log(`game logic per frame (all of the above): ${fx.sim.toFixed(3)} ms`);
  go = false;
  await Promise.all(chaos);
  for (const b of cb) await b.room.leave(true);
}
await browser.close();
