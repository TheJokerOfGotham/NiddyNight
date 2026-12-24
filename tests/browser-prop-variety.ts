/**
 * Prop variety in real (headless) Chromium, two players in the warm-up lobby:
 *   npm run test:browser-prop-variety   (CLIENT_URL / SERVER_URL; the server must run with TEST_HOOKS=1)
 *
 * Covers what the network and unit tests can't see: animated parts drawn on
 * every client (clock pendulum, scarecrow arms, rocking chairs) without any
 * network traffic of their own; a cupboard opened by one player swinging its
 * doors open on the other player's screen; the sounds each client derives
 * (cupboard creak, birds, clock ticking, a watering can's water trail as a
 * copy moves); and that animated originals and copies follow the same rules.
 */
import { chromium, type BrowserContext, type Page } from "playwright";
import { mkdirSync } from "node:fs";
import { FARM_MAP, PROP_FLAG, initPhysics, propType } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";
import { waitFor } from "./support/harness.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const OUT = process.env.OUT ?? "test-artifacts/prop-variety";
mkdirSync(OUT, { recursive: true });
await initPhysics();

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

type Part = { id: string; motion: string; angle: number; open: number };
type PartState = { key: string; type: string; flags: number; visible: boolean; parts: Part[] };
type Snap = {
  sessionId: string;
  camera: { x: number; y: number; z: number };
  local: { x: number; y: number; z: number; prop: number } | null;
  propFx: { sounds: Record<string, number>; flocks: number; wet: number; parts: PartState[] };
  fps: number;
};
type Player = { name: string; ctx: BrowserContext; page: Page; id: string };
const snap = (p: Page) => p.evaluate(() => (window as any).__niddy.snapshot()) as Promise<Snap>;
const teleport = (p: Page, x: number, y: number, z: number) => p.evaluate(([a, b, c]) => (window as any).__niddy.teleport(a, b, c), [x, y, z]);
const setLook = (p: Page, yaw: number, pitch = 0) => p.evaluate(([y, q]) => (window as any).__niddy.setLook(y, q), [yaw, pitch]);
const pose = async (p: Page, id: number) => ((await p.evaluate(() => (window as any).__niddy.props())) as { poses: Array<{ x: number; y: number; z: number; yaw: number }> }).poses[id]!;
const partsOf = async (p: Page, key: string) => (await snap(p)).propFx.parts.find((e) => e.key === key);
const idOf = (type: string, x: number, z: number) => FARM_MAP.props.filter((q) => q.type === type).sort((a, b) => Math.hypot(a.pos[0] - x, a.pos[2] - z) - Math.hypot(b.pos[0] - x, b.pos[2] - z))[0]!.id;

async function openPlayer(name: string): Promise<Player> {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 }, deviceScaleFactor: 1 });
  await ctx.addInitScript("window.__name = (f) => f;");
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name} pageerror]`, e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log(`[${name} console.error]`, m.text()); });
  page.setDefaultTimeout(60000);
  await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip&dog=0&quality=low`);
  await page.fill("#name-input", name);
  return { name, ctx, page, id: "" };
}
async function enter(p: Player, code?: string): Promise<void> {
  if (code) {
    await p.page.click("#join-open");
    await p.page.fill("#code-input", code);
    await p.page.click("#join-btn");
  } else await p.page.click("#create-btn");
  await p.page.waitForSelector("#hud:not([hidden])");
  await p.page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
  await waitFor(async () => (await snap(p.page))?.local != null, 8000);
  p.id = (await snap(p.page)).sessionId;
}
async function goTo(p: Player, x: number, y: number, z: number): Promise<void> {
  await teleport(p.page, x, y, z);
  await waitFor(async () => { const l = (await snap(p.page)).local!; return Math.hypot(l.x - x, l.z - z) < 0.3; }, 4000);
  await sleep(400);
  // The camera is there too: it glides after a teleport, and what we aim at is judged from it.
  await waitFor(async () => { const s = await snap(p.page), l = s.local!; return Math.hypot(s.camera.x - l.x, s.camera.z - l.z) < 0.02; }, 2000);
}
/** The furthest a prop's first part went each way in about a second and a half (two readings alone can fall on either side of a turn). */
async function swing(page: Page, prop: number): Promise<[number, number]> {
  const seen: number[] = [];
  for (let i = 0; i < 12; i++) { seen.push((await partsOf(page, String(prop)))?.parts[0]?.angle ?? 0); await sleep(120); }
  return [Math.min(...seen), Math.max(...seen)];
}
async function pressE(p: Player): Promise<void> {
  await p.page.keyboard.down("KeyE");
  await sleep(120);
  await p.page.keyboard.up("KeyE");
  await sleep(300);
}

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
try {
  const alice = await openPlayer("Alice");
  await enter(alice);
  const code = (await alice.page.textContent("#room-code"))!.trim();
  const bob = await openPlayer("Bob");
  await enter(bob, code);

  // ------------------------------------------------------------------ ambient part animation
  console.log("\n— Animated parts —");
  const clock = idOf("grandfather_clock", -17.5, 5.7);
  const cp = await pose(bob.page, clock);
  await goTo(bob, cp.x + 2.2, cp.y, cp.z);
  await setLook(bob.page, Math.atan2(-(cp.x - (cp.x + 2.2)), 0), 0);
  const [a1, a2] = await swing(bob.page, clock);
  const amp = propType("grandfather_clock").parts[0]!.amp;
  check("the grandfather clock's pendulum swings (within its amplitude)", Math.abs(a2 - a1) > 0.01 && Math.abs(a1) <= amp + 1e-6 && Math.abs(a2) <= amp + 1e-6, `${a1.toFixed(3)} → ${a2.toFixed(3)} rad (amp ${amp})`);
  const t0 = (await snap(bob.page)).propFx.sounds.tick ?? 0;
  await sleep(2600);
  const t1 = (await snap(bob.page)).propFx.sounds.tick ?? 0;
  check("...and ticks with each swing while you are near it (about once a second)", t1 - t0 >= 2 && t1 - t0 <= 8, `${t1 - t0} ticks in 2.6 s`);
  await bob.page.screenshot({ path: `${OUT}/01-clock.png` });

  const scare = idOf("scarecrow", -19.3, -34.9);
  const sp = await pose(bob.page, scare);
  await goTo(bob, sp.x + 3, 0, sp.z + 3);
  const [s1, s2] = await swing(bob.page, scare);
  check("a scarecrow's arms sway in the wind", Math.abs(s2 - s1) > 0.002, `${s1.toFixed(3)} → ${s2.toFixed(3)} rad`);

  // ------------------------------------------------------------------ cupboard doors seen by the other player
  console.log("\n— Cupboard doors —");
  const cup = idOf("cupboard", -10.4, 4.6);
  const up = await pose(alice.page, cup);
  const r = propType("cupboard").collision.radius;
  const front = { x: up.x - Math.sin(up.yaw) * (r + 0.6), z: up.z - Math.cos(up.yaw) * (r + 0.6) };
  await goTo(alice, front.x, up.y, front.z);
  await goTo(bob, up.x - Math.sin(up.yaw) * (r + 2.2), up.y, up.z - Math.cos(up.yaw) * (r + 2.2));
  await setLook(bob.page, up.yaw + Math.PI, -0.1);
  const c0 = (await snap(bob.page)).propFx.sounds.cupboard ?? 0;
  await pressE(alice);
  const openOnBob = await waitFor(async () => { const e = await partsOf(bob.page, String(cup)); return !!e && (e.flags & PROP_FLAG.doorsOpen) !== 0 && e.parts.every((q) => q.open >= 0.99); }, 3000);
  const eb = await partsOf(bob.page, String(cup));
  const ampD = propType("cupboard").parts.map((q) => q.amp);
  check("Alice opens the kitchen cupboard: on Bob's screen both doors swing fully open", openOnBob && eb!.parts.every((q, i) => Math.abs(q.angle - ampD[i]!) < 1e-3), JSON.stringify(eb?.parts.map((q) => q.angle.toFixed(2))));
  check("...with the creak heard by Bob", ((await snap(bob.page)).propFx.sounds.cupboard ?? 0) > c0);
  await bob.page.screenshot({ path: `${OUT}/02-cupboard-open.png` });

  // ------------------------------------------------------------------ birds
  console.log("\n— Birdhouse —");
  const bh = idOf("birdhouse", -24.5, 19.5);
  const bp = await pose(alice.page, bh);
  await goTo(alice, bp.x + 1.0, bp.y, bp.z);
  await goTo(bob, bp.x + 4, bp.y, bp.z + 4);
  const f0 = (await snap(bob.page)).propFx.flocks;
  await pressE(alice);
  const flew = await waitFor(async () => (await snap(bob.page)).propFx.flocks > f0, 3000);
  check("Alice disturbs a birdhouse: Bob sees and hears the birds burst out", flew && ((await snap(bob.page)).propFx.sounds.birds ?? 0) > 0);
  await bob.page.screenshot({ path: `${OUT}/03-birds.png` });

  // ------------------------------------------------------------------ watering can: trail on the other client
  console.log("\n— Watering can —");
  const can = idOf("watering_can", 4.1, -3.5);
  const wp = await pose(alice.page, can);
  await goTo(alice, wp.x + 1.6, wp.y, wp.z);
  // Look at the can and click (transform), as a player would.
  const cam = (await snap(alice.page)).camera;
  await setLook(alice.page, Math.atan2(-(wp.x - cam.x), -(wp.z - cam.z)), Math.atan2(wp.y + 0.2 - cam.y, Math.hypot(wp.x - cam.x, wp.z - cam.z)));
  await sleep(300);
  await alice.page.evaluate(() => (window as any).__niddy.click());
  const isCan = await waitFor(async () => (await snap(alice.page)).local!.prop === can, 3000);
  check("(setup) Alice becomes a watering can", isCan, isCan ? "" : JSON.stringify({ crosshair: (await snap(alice.page) as any).crosshair, camNow: (await snap(alice.page)).camera, cam, can: wp, dog: (await snap(alice.page) as any).dog }));
  const al = (await snap(alice.page)).local!;
  await goTo(bob, al.x + 3, 0, al.z + 3);
  const w0 = (await snap(bob.page)).propFx.wet;
  await setLook(alice.page, Math.PI / 2);
  await alice.page.keyboard.down("KeyW");
  await sleep(1500);
  await alice.page.keyboard.up("KeyW");
  const w1 = (await snap(bob.page)).propFx.wet;
  check("as the can moves, Bob sees a short water trail behind it", w1 > w0 && w1 >= 2, `${w0} → ${w1} wet patches`);
  await bob.page.screenshot({ path: `${OUT}/04-water-trail.png` });
  check("...which dries up after a few seconds", await waitFor(async () => (await snap(bob.page)).propFx.wet === 0, 9000));

  // ------------------------------------------------------------------ a copy's doors, on its own player's screen
  console.log("\n— A cupboard copy —");
  await alice.page.keyboard.down("KeyR");
  await sleep(150);
  await alice.page.keyboard.up("KeyR");
  await waitFor(async () => (await snap(alice.page)).local!.prop === -1, 3000);
  await goTo(alice, front.x, up.y, front.z);
  const c2 = (await snap(alice.page)).camera;
  await setLook(alice.page, Math.atan2(-(up.x - c2.x), -(up.z - c2.z)), Math.atan2(up.y + 0.6 - c2.y, Math.hypot(up.x - c2.x, up.z - c2.z)));
  await sleep(300);
  await alice.page.evaluate(() => (window as any).__niddy.click());
  const isCup = await waitFor(async () => (await snap(alice.page)).local!.prop === cup, 3000);
  check("(setup) Alice becomes a copy of the cupboard", isCup);
  await sleep(600);
  const own = await partsOf(alice.page, alice.id);
  const onBob = await partsOf(bob.page, alice.id);
  const orig = await partsOf(bob.page, String(cup));
  check("the copy has the same animated doors as the original, on every screen", own?.parts.length === 2 && onBob?.parts.length === 2 && orig?.parts.length === 2 && own.type === "cupboard");
  // Bob stands on the far side of the copy from the original and presses E: the copy's doors open.
  const ac = (await snap(alice.page)).local!;
  const ox = ac.x - up.x, oz = ac.z - up.z, ol = Math.hypot(ox, oz) || 1;
  await goTo(bob, ac.x + (ox / ol) * (r + 0.55), up.y, ac.z + (oz / ol) * (r + 0.55));
  await pressE(bob);
  const copyOpen = await waitFor(async () => { const e = await partsOf(alice.page, alice.id); return !!e && (e.flags & PROP_FLAG.doorsOpen) !== 0 && e.parts.every((q) => q.open >= 0.99); }, 3000);
  const bobSees = await partsOf(bob.page, alice.id);
  check("Bob opens the copy's doors: they swing open on Alice's own screen and on Bob's", copyOpen && !!bobSees && (bobSees.flags & PROP_FLAG.doorsOpen) !== 0,
    `copy ${JSON.stringify((await partsOf(alice.page, alice.id))?.parts.map((q) => q.open.toFixed(2)))}, original flags ${(await partsOf(bob.page, String(cup)))?.flags}`);
  await alice.page.screenshot({ path: `${OUT}/05-copy-doors-open.png` });
  const fps = (await snap(bob.page)).fps;
  check("frame rate stays playable with the props animating (headless)", fps > 15, `${fps.toFixed(0)} fps`);
} finally {
  await browser.close();
}
console.log(failures === 0 ? "\nAll prop variety browser checks passed." : `\n${failures} prop variety browser check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
