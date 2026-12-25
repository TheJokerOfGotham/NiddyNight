/**
 * Takes the How to play screenshots (client/public/tutorial/) in the real game, at High:
 *   npm run tutorial:shots -- [out dir] [shot ...]
 * Needs a server with TEST_HOOKS=1 (SERVER_URL) and a client (CLIENT_URL). Two browser players and four bots
 * are put in place for each picture. Afterwards look at every picture and at the marks drawn over it
 * (client/src/ui/tutorialSlides.ts): it prints where the parts of the HUD are, in the slides' own 960x540.
 */
import { Client, type Room } from "@colyseus/sdk";
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium, type Page } from "playwright";
import { BALANCE, Button, ClientMessage, COWS, FARM_MAP, ROOM_NAME, cowStool, initPhysics, type NetRoomState } from "@niddynight/shared";
import { BROWSER_ARGS } from "../tests/browserArgs.js";
import { atRest, waitFor } from "../tests/support/harness.js";
import { NetBot, sleep } from "../tests/support/netBot.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const [out = "client/public/tutorial", ...only] = process.argv.slice(2);
mkdirSync(out, { recursive: true });
await initPhysics();
const wanted = (...names: string[]) => only.length === 0 || names.some((n) => only.includes(n));
/** A quiet moment of the shared weather: a clear sky after rain, so nothing is hidden behind streaks. */
const WEATHER_TICK = Number(process.env.WEATHER ?? 27000);
/** Slides are laid out for 960x540; the picture has half as many pixels again each way, as many as the game draws. */
const SCALE = 1.5;

type At = { x: number; y: number; z: number };
const browser = await chromium.launch({ headless: true, args: [...BROWSER_ARGS, "--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });
const call = (p: Page, fn: string, ...args: unknown[]) => p.evaluate(([f, a]) => (window as any).__niddy[f as string](...(a as unknown[])), [fn, args] as const) as Promise<any>;
const snap = (p: Page) => call(p, "snapshot");

async function open(name: string, code: string, query = ""): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: SCALE });
  await ctx.addInitScript("window.__name = (f) => f;");
  const p = await ctx.newPage();
  p.setDefaultTimeout(60000);
  await p.goto(`${CLIENT_URL}/?debug=1&quality=high${query}`);
  await p.waitForFunction(() => !!(window as any).__niddy);
  await p.fill("#name-input", name);
  await p.click("#join-open");
  await p.fill("#code-input", code);
  await p.click("#join-btn");
  await p.waitForSelector("#hud:not([hidden])");
  return p;
}
/** No menu over the game, and the weather held. */
const clear = (p: Page) => p.evaluate((t) => { document.exitPointerLock(); document.getElementById("pause")!.hidden = true; (window as any).__niddy.setWeatherTick(t); }, WEATHER_TICK);

const HUD = ["#round-info", "#abilities", "#minimap", "#prompt", "#guide", "#guide-prison", "#feed", "#health", "#crosshair", "#lp-pick-survivor", "#lp-pick-hunter", "#ln-enter", "#scan", "#round-timer", "#round-pips", "#round-left", "#round-status", "#prop-health", "#hit-bars", "#notice", "#skillcheck", "#action", "#blind-text", "#milk-health", "#ln-tags"];
async function shot(p: Page, name: string, points: Record<string, At> = {}): Promise<void> {
  if (!wanted(name)) return;
  await clear(p);
  await p.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  const png = await p.screenshot({ type: "png" });
  const where = await p.evaluate(([sel, pts]) => {
    const o: Record<string, unknown> = {};
    for (const s of sel) { const e = document.querySelector<HTMLElement>(s); const r = e?.getBoundingClientRect(); if (r && (r.width || r.height) && !e!.hidden) o[s] = [r.x, r.y, r.width, r.height].map(Math.round); }
    for (const [k, v] of Object.entries(pts)) { const q = (window as any).__niddy.project(v.x, v.y, v.z); o[k] = q && [Math.round(q.x), Math.round(q.y)]; }
    return o;
  }, [HUD, points] as const);
  // The browser is the WebP encoder: nothing to install.
  const webp = await p.evaluate(async (b64) => {
    const im = new Image();
    im.src = `data:image/png;base64,${b64}`;
    await im.decode();
    const c = document.createElement("canvas");
    c.width = im.width; c.height = im.height;
    c.getContext("2d")!.drawImage(im, 0, 0);
    return c.toDataURL("image/webp", 0.82).split(",")[1]!;
  }, png.toString("base64"));
  const file = Buffer.from(webp, "base64");
  writeFileSync(`${out}/${name}.webp`, file);
  console.log(`${name.padEnd(12)} ${(file.length / 1024).toFixed(0)} KB  ${JSON.stringify(where)}`);
}
async function lookAt(p: Page, t: At, settle = 500): Promise<void> {
  const c = await atRest(async () => (await snap(p)).camera as At);
  const dx = t.x - c.x, dy = t.y - c.y, dz = t.z - c.z;
  await call(p, "setLook", Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
  await sleep(settle);
}
async function go(p: Page, x: number, y: number, z: number): Promise<void> {
  await call(p, "teleport", x, y, z);
  await waitFor(async () => { const l = (await snap(p)).local as At; return Math.hypot(l.x - x, l.z - z) < 0.4; }, 3000);
}
const at = (v: readonly number[], y = v[1]!): At => ({ x: v[0]!, y, z: v[2]! });

/** A round with everyone in it. The bot Sam makes the room, so the props always lie the same way. */
async function room(options: Record<string, unknown>, query: string) {
  const join = (name: string, id?: string) => (id ? new Client(SERVER_URL).joinById(id, { name }) : new Client(SERVER_URL).create(ROOM_NAME, { name, calmDog: true, layoutSeed: 7, ...options })) as Promise<Room<any, NetRoomState>>;
  const sam = new NetBot("Sam", await join("Sam")), code = sam.room.roomId;
  const rook = await open("Rook", code, `&hunter=1${query}`), maya = await open("Maya", code, query);
  const bots = [sam];
  for (const n of ["Priya", "Leo", "Kenji"]) bots.push(new NetBot(n, await join(n, code)));
  await Promise.all(bots.map((b) => b.init()));
  // Bots nobody is directing keep still but keep talking to the server.
  const busy = new Set<NetBot>();
  let on = true;
  void Promise.all(bots.map(async (b) => { while (on) { if (busy.has(b)) await sleep(30); else await b.tick(0, 0); } }));
  const direct = async <T>(b: NetBot, act: () => Promise<T>): Promise<T> => { busy.add(b); await sleep(60); try { return await act(); } finally { busy.delete(b); } };
  const place = (b: NetBot, x: number, y: number, z: number, yaw = 0) => direct(b, async () => {
    const seq = b.server.spawnSeq;
    b.room.send(ClientMessage.TestTeleport, [x, y, z]);
    for (const end = Date.now() + 3000; b.server.spawnSeq === seq && Date.now() < end;) await b.tick(0, yaw);
    for (let i = 0; i < 10; i++) await b.tick(0, yaw);
  });
  const become = async (b: NetBot, type: string, x: number, z: number) => {
    const near = FARM_MAP.props.filter((q) => q.type === type).map((q) => ({ id: q.id, p: b.room.state.props.at(q.id)! })).sort((q, r) => Math.hypot(q.p.x - x, q.p.z - z) - Math.hypot(r.p.x - x, r.p.z - z))[0]!;
    await place(b, near.p.x + 1.7, near.p.y, near.p.z);
    const r = await direct(b, () => b.transform(near.id, { force: true }));
    if (!r.ok) console.log(`${b.name} did not become a ${type}: ${r.code}`);
  };
  const start = async () => {
    await call(maya, "pickRole", "survivor");
    for (const p of [rook, maya]) { await call(p, "enterFarm"); await sleep(200); await clear(p); await call(p, "ready"); }
    bots.forEach((b) => b.setReady(true));
    if (!(await waitFor(async () => (await snap(maya)).phase === "preparation", 15000))) throw new Error("the round did not start");
  };
  const live = () => waitFor(async () => (await snap(rook)).phase === "active", 40000);
  const end = async () => { on = false; for (const b of bots) await b.room.leave(true); await rook.context().close(); await maya.context().close(); };
  return { rook, maya, bots: bots as [NetBot, NetBot, NetBot, NetBot], direct, place, become, start, live, end };
}

if (wanted("lineup", "s-goal", "h-blind", "s-disguise", "s-repair", "h-machine", "h-spot", "h-scan", "h-swing", "s-danger", "s-milk")) {
  const { rook, maya, bots: [sam, priya, leo, kenji], direct, place, become, start, live, end } = await room({}, "");
  // ---- the lineup
  await call(maya, "pickRole", "survivor");
  for (const b of [sam, priya]) b.setReady(true);
  await sleep(2500);
  await shot(maya, "lineup");
  // ---- the head start
  await start();
  await sleep(1500);
  await shot(rook, "h-blind");
  await go(maya, 18.5, 0, 1);
  await lookAt(maya, { x: 15.6, y: 1.3, z: -7.5 }, 900);
  await shot(maya, "s-goal");
  const drum = FARM_MAP.props.find((p) => p.type === "drum")!, d = sam.room.state.props.at(drum.id)!;
  await go(maya, d.x + 1.9, 0, d.z + 1.6);
  await lookAt(maya, { x: d.x, y: 0.55, z: d.z }, 900);
  await shot(maya, "s-disguise", { drum: { x: d.x, y: 0.45, z: d.z } });
  await live();

  // ---- a machine
  const gen = FARM_MAP.round.objectives.find((o) => o.id === "generator")!;
  await go(rook, 84, 0, -80);
  for (const b of [priya, leo, kenji]) await place(b, -30, 0, -40 - b.name.length * 2);
  await go(maya, gen.stand[0] - 0.2, gen.stand[1], gen.stand[2] + 0.6);
  await lookAt(maya, { x: gen.point[0], y: gen.point[1] + 0.35, z: gen.point[2] });
  if (wanted("s-repair")) {
    await clear(maya);
    await maya.waitForSelector("#prompt:not([hidden])");
    await maya.keyboard.down("KeyE");
    if (!(await waitFor(async () => { const s = (await snap(maya)).skillCheck; return !!s && s.needle > 0.25; }, 15000))) console.log("no skill check came up:", JSON.stringify((await snap(maya)).me));
    await shot(maya, "s-repair", { lamp: at(gen.lamp) });
    await maya.keyboard.up("KeyE");
  }
  await go(maya, 60, 0, 3.5);
  await go(rook, gen.stand[0] - 2.6, 0, gen.stand[2] + 2.3);
  if (wanted("h-machine")) {
    await place(sam, gen.stand[0], gen.stand[1], gen.stand[2]);
    let work = true;
    const working = direct(sam, async () => { while (work) await sam.tick(Button.Interact, Math.atan2(-(gen.point[0] - gen.stand[0]), -(gen.point[2] - gen.stand[2]))); });
    await lookAt(rook, { x: gen.stand[0], y: 1.05, z: gen.stand[2] }, 1200);
    await shot(rook, "h-machine", { head: { x: gen.stand[0], y: 1.9, z: gen.stand[2] }, feet: { x: gen.stand[0], y: 0, z: gen.stand[2] } });
    work = false;
    await working;
  }
  await place(sam, -30, 0, -44);

  // ---- props that may be somebody: one real drum, one Priya
  await become(priya, "drum", d.x, d.z);
  await place(priya, d.x + 2.1, 0, d.z - 1.2, 0.6);
  await go(rook, d.x + 2.6, 0, d.z + 2.5);
  await lookAt(rook, { x: d.x + 1, y: 0.6, z: d.z - 0.4 }, 1200);
  const p1 = priya.server;
  await shot(rook, "h-spot", { real: { x: d.x, y: 0.45, z: d.z }, priya: { x: p1.x, y: 0.45, z: p1.z } });
  await lookAt(rook, { x: p1.x, y: 0.6, z: p1.z }, 700);
  await rook.keyboard.press("KeyQ");
  await sleep(700);
  await shot(rook, "h-scan", { priya: { x: p1.x, y: 0.45, z: p1.z } });
  if (wanted("h-swing")) {
    await sleep(3500);
    await go(rook, p1.x + 0.9, 0, p1.z + 1.35);
    await lookAt(rook, { x: p1.x, y: 0.55, z: p1.z }, 700);
    await call(rook, "click");
    await sleep(260);
    await shot(rook, "h-swing", { priya: { x: priya.server.x, y: 0.45, z: priya.server.z } });
  }

  // ---- the hunter close by, seen from inside a drum
  if (wanted("s-danger")) {
    await place(priya, -30, 0, -48);
    // A barrel: the drum is taken by Priya, and only one player can be a copy of a prop.
    const barrel = FARM_MAP.props.filter((p) => p.type === "barrel")[2]!, b = sam.room.state.props.at(barrel.id)!;
    const isBarrel = async () => (await snap(maya)).local.prop === barrel.id;
    await go(maya, b.x + 0.4, 0, b.z - 1.7);
    for (let i = 0; i < 3 && !(await isBarrel()); i++) {
      await lookAt(maya, { x: b.x, y: 0.5, z: b.z });
      await call(maya, "click");
      await waitFor(isBarrel, 1500);
    }
    if (!(await isBarrel())) console.log("Maya is not a barrel:", JSON.stringify((await snap(maya)).crosshair));
    await go(maya, -1.5, 0, 2);
    await go(rook, -1.5 - 2.2, 0, 2 - 5.2);
    await lookAt(rook, { x: -1.5, y: 1, z: 2 }, 600);
    await call(maya, "setLook", Math.atan2(1.4, 5.2), -0.12);
    await sleep(3500); // the dark edges come up
    const h = (await snap(rook)).local as At;
    await shot(maya, "s-danger", { head: { x: h.x, y: 2.0, z: h.z }, feet: { x: h.x, y: 0, z: h.z } });
    await maya.keyboard.down("KeyR"); await sleep(600); await maya.keyboard.up("KeyR");
  }
  // ---- milking
  if (wanted("s-milk")) {
    await go(rook, 60, 0, 3.5);
    const cow = COWS[0]!, stool = cowStool(cow);
    await go(maya, stool.x + 0.1, 0, stool.z + 0.5);
    await sleep(400);
    await maya.keyboard.press("KeyE");
    await sleep(3500);
    await shot(maya, "s-milk");
  }
  await end();
}

if (wanted("h-carry", "s-rescue", "s-escape")) {
  const { rook, maya, bots: [sam, priya, leo, kenji], direct, place, start, live, end } = await room({ fastRound: true, roundSeconds: 420 }, "&lineup=skip");
  await start();
  await live();
  const pen = FARM_MAP.round.prisons.find((p) => p.id === "pasture_cage")!, stand = pen.lock.stand;
  await go(maya, -30, 0, -40);
  // ---- Kenji is caught
  await place(kenji, 60, 0, 6);
  for (let i = 0; i < 9 && kenji.server.status === "active"; i++) {
    await go(rook, kenji.server.x, 0, kenji.server.z + 1.5);
    await lookAt(rook, { x: kenji.server.x, y: 1, z: kenji.server.z }, 150);
    await call(rook, "click");
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 200);
  }
  for (let i = 0; i < 4 && kenji.server.status === "downed"; i++) {
    await go(rook, kenji.server.x, 0, kenji.server.z + 1.3);
    await lookAt(rook, { x: kenji.server.x, y: 0.3, z: kenji.server.z }, 300);
    await rook.keyboard.press("KeyE");
    await waitFor(() => kenji.server.status === "carried", 1500);
  }
  console.log("Kenji:", kenji.server.status);
  await go(rook, stand[0] - 0.3, stand[1], stand[2] - 0.5);
  await lookAt(rook, { x: pen.lock.point[0] + 0.3, y: 1.25, z: pen.lock.point[2] }, 1200);
  await shot(rook, "h-carry", { lamp: at(pen.lamp) });
  await go(rook, stand[0], stand[1], stand[2]);
  await rook.keyboard.down("KeyE");
  await waitFor(() => kenji.server.status === "captured", 6000);
  await rook.keyboard.up("KeyE");
  await go(rook, 84, 0, -80);
  // ---- Maya at the lock
  await go(maya, stand[0], stand[1], stand[2]);
  await direct(kenji, async () => { for (let i = 0; i < 20; i++) await kenji.tick(Button.Forward, 0); }); // up to the bars
  await lookAt(maya, { x: pen.lock.point[0], y: 1.2, z: pen.lock.point[2] }, 300);
  await maya.keyboard.down("KeyE");
  await waitFor(async () => (await snap(maya)).me.actionProgress > 0.45, 4000);
  await shot(maya, "s-rescue", { lamp: at(pen.lamp), kenji: { x: kenji.server.x, y: 1.7, z: kenji.server.z } });
  await maya.keyboard.up("KeyE");
  // ---- five machines, then a gate
  if (wanted("s-escape")) {
    const jobs = [...FARM_MAP.round.objectives];
    const crew = [sam, priya, leo];
    await Promise.all(crew.map(async (b) => {
      for (let o = jobs.shift(); o && sam.room.state.objectivesDone < BALANCE.objectives.required; o = jobs.shift()) {
        const i = FARM_MAP.round.objectives.indexOf(o);
        await place(b, o.stand[0], o.stand[1], o.stand[2]);
        await direct(b, async () => { for (const t = Date.now() + 40000; !b.room.state.objectives.at(i)!.done && !b.room.state.gatesPowered && Date.now() < t;) await b.tick(Button.Interact, 0); });
      }
    }));
    const gate = FARM_MAP.round.escapes[0]!;
    await place(sam, gate.lever.stand[0], gate.lever.stand[1], gate.lever.stand[2]);
    await direct(sam, async () => { for (const t = Date.now() + 15000; !sam.room.state.gates.at(0)!.done && Date.now() < t;) await sam.tick(Button.Interact, 0); });
    await place(sam, -30, 0, -44);
    await go(maya, 19.2, 0, -73.5);
    const mid = { x: (gate.zone.minX + gate.zone.maxX) / 2, y: 0, z: (gate.zone.minZ + gate.zone.maxZ) / 2 };
    await lookAt(maya, { ...mid, y: 1 }, 1500);
    await shot(maya, "s-escape", { zone: mid });
  }
  await end();
}
await browser.close();
process.exit(0);
