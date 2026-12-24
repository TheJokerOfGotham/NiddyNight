/**
 * Milestone 6 in real (headless) Chromium:
 *   npm run test:browser-chaos     (CLIENT_URL / SERVER_URL; the server must run with TEST_HOOKS=1)
 *
 * A six-player round: the hunter and a survivor in browser pages (real keys:
 * Q, F, E, M, W) plus four SDK bots, short test timings and thunder every
 * 10 s. Checks what only the real client shows: the decoy drawn exactly like
 * a copy, the scan radar and pulse, the slam's shockwave, burst, door
 * prompts and swinging leaves, lights going dark (measured in pixels),
 * the bell, thunder heard by everyone at once, the camping meter and the
 * survivors' alert, the volume slider and mute. Screenshots go to
 * test-artifacts/m6/.
 */
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { Client, type Room } from "@colyseus/sdk";
import { mkdirSync } from "node:fs";
import { BALANCE, Button, ClientMessage, FAST_TEST_TIMING, FARM_MAP, doorCenter, initPhysics, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";
import { NetBot, prisonAt } from "./support/netBot.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const OUT = process.env.OUT ?? "test-artifacts/m6";
mkdirSync(OUT, { recursive: true });
await initPhysics();
const T = FAST_TEST_TIMING;
const AB = BALANCE.abilities;
const ix = FARM_MAP.interactives;

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn: () => Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn().catch(() => false)) return true;
    await sleep(80);
  }
  return fn().catch(() => false);
}
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Snap = any;
const snap = (p: Page) => p.evaluate(() => (window as any).__niddy.snapshot()) as Promise<Snap>;
const setLook = (p: Page, yaw: number, pitch = 0) => p.evaluate(([y, pt]) => (window as any).__niddy.setLook(y, pt), [yaw, pitch]);
const teleport = (p: Page, x: number, y: number, z: number) => p.evaluate(([a, b, c]) => (window as any).__niddy.teleport(a, b, c), [x, y, z]);
const click = (p: Page) => p.evaluate(() => (window as any).__niddy.click());
const text = async (p: Page, sel: string) => ((await p.isHidden(sel)) ? "" : ((await p.textContent(sel)) ?? "").trim());
const errors: string[] = [];

async function openPlayer(browser: Browser, name: string, query = ""): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  await ctx.addInitScript("window.__name = (f) => f;");
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { errors.push(`${name}: ${e.message}`); console.log(`[${name} pageerror]`, e.message); });
  page.setDefaultTimeout(60000);
  await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip${query}`);
  await page.fill("#name-input", name);
  return { ctx, page };
}
async function lookAt(p: Page, t: { x: number; y: number; z: number }) {
  const c = (await snap(p)).camera;
  const dx = t.x - c.x, dy = t.y - c.y, dz = t.z - c.z;
  await setLook(p, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
  await sleep(150);
}
/** Mean luminance of the middle of the screen (renders a frame first). */
async function luminance(p: Page): Promise<number> {
  const px = (await p.evaluate(() => (window as any).__niddy.readPixels(330, 170, 300, 200))) as number[];
  let sum = 0;
  for (let i = 0; i < px.length; i += 4) sum += 0.2126 * px[i]! + 0.7152 * px[i + 1]! + 0.0722 * px[i + 2]!;
  return sum / (px.length / 4);
}
async function botTo(b: NetBot, at: Vec3, dx = 0, dz = 0) {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0] + dx, at[1], at[2] + dz]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}
async function botPress(b: NetBot, button: number) {
  await b.tick(button, 0);
  await b.tick(0, 0);
  await b.settle(4);
}

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
const hunter = await openPlayer(browser, "Hunter", "&hunter=1&fast=1&thunder=10");
await hunter.page.click("#create-btn");
await hunter.page.waitForSelector("#hud:not([hidden])");
const code = (await hunter.page.textContent("#room-code"))!.trim();
const surv = await openPlayer(browser, "Survivor");
await surv.page.click("#join-open");
await surv.page.fill("#code-input", code);
await surv.page.click("#join-btn");
await surv.page.waitForSelector("#hud:not([hidden])");
for (const p of [hunter.page, surv.page]) await p.evaluate(() => { document.getElementById("pause")!.hidden = true; });
const bots: NetBot[] = [];
for (const n of ["Bot1", "Bot2", "Bot3", "Bot4"]) {
  const b = new NetBot(n, (await new Client(SERVER_URL).joinById(code, { name: n })) as Room<any, NetRoomState>);
  await b.init();
  bots.push(b);
}
const [B1, B2, B3] = bots as [NetBot, NetBot, NetBot, NetBot];
await waitFor(async () => (await snap(hunter.page))?.local != null && (await snap(surv.page))?.local != null, 5000);
await surv.page.evaluate(() => (window as any).__niddy.pickRole("survivor"));
await sleep(300);
await surv.page.keyboard.press("Enter");
await hunter.page.evaluate(() => (window as any).__niddy.ready());
bots.forEach((b) => b.setReady(true));
const live = await waitFor(async () => (await snap(hunter.page)).phase === "active" && (await snap(surv.page)).phase === "active", 15000);
check("six players: the round is live (2 browsers + 4 bots)", live);
// Bots out of the way of the camera until they're needed.
const parked: Vec3[] = [[-30, 0, -40], [-26, 0, -42], [36, 0, -30], [34, 0, 16]];
await Promise.all(bots.map((b, i) => botTo(b, parked[i]!)));
/** The ability slots on screen: id, key, count, ready or not. */
const slots = (p: Page) => p.evaluate(() => Array.from(document.querySelectorAll<HTMLElement>("#abilities:not([hidden]) .ab")).map((e) => `${e.dataset.ability}:${e.querySelector(".ab-key")!.textContent}${e.querySelector(".ab-n")?.textContent ?? ""}:${e.classList.contains("ready") ? "ready" : "wait"}`).join(" "));
const ab = await slots(hunter.page);
check("hunter HUD: Q Scan and F Slam slots, both ready", ab === "scan:Q:ready slam:F:ready", ab);
const sab = await slots(surv.page);
check("survivor HUD: no slots until there is a disguise to use them with", sab === "", sab);

// ---------------- disguise, decoy (Q), burst (F)
const drum = FARM_MAP.props.find((p) => p.type === "drum" && p.pos[0] === -6.5)!;
await teleport(surv.page, -4.6, 0, 1.2);
await sleep(700);
await lookAt(surv.page, { x: drum.pos[0], y: 0.45, z: drum.pos[2] });
await click(surv.page);
const disguised = await waitFor(async () => (await snap(surv.page)).local.prop === drum.id, 3000);
await teleport(surv.page, -2, 0, -6);
await sleep(800);
await setLook(surv.page, Math.PI, -0.3);
await surv.page.keyboard.press("KeyQ"); // the real key
// The survivor's client receives its own decoy; the hunter's receives two anonymous drums (copy + decoy) once in sight.
const farAway = Object.keys((await snap(hunter.page)).entities).length;
const decoyOut = await waitFor(async () => Object.keys((await snap(surv.page)).entities).length === 1, 4000);
await sleep(400);
const sDecoy = await snap(surv.page);
check("Q drops a decoy: the survivor's screen draws it as a copy of the drum", disguised && decoyOut && sDecoy.copies.filter((k: string) => k.startsWith("entity:")).length === 1);
check("the hunter, across the farm and out of sight, is sent neither drum", farAway === 0);
const decoyId = Object.keys(sDecoy.entities)[0]!;
const dpos = sDecoy.entities[decoyId];
check("survivor HUD: one decoy left", /decoy:Q1:/.test(await slots(surv.page)));
// Hunter's view: the decoy and the disguised survivor side by side.
await teleport(hunter.page, -2.5, 0, -1.2);
await sleep(900);
const sp = (await snap(surv.page)).local;
await lookAt(hunter.page, { x: (sp.x + dpos.x) / 2, y: 0.5, z: (sp.z + dpos.z) / 2 });
await waitFor(async () => Object.keys((await snap(hunter.page)).entities).length === 2, 3000);
await sleep(300);
const hDecoy = await snap(hunter.page);
check("in sight, the hunter's screen draws two identical drums: both anonymous entities, neither tied to the player", hDecoy.copies.filter((k: string) => k.startsWith("entity:")).length === 2 && !hDecoy.copies.includes(sDecoy.sessionId) && !hDecoy.remotes[sDecoy.sessionId].inPlay);
check("the decoy uses the same prop geometry as the survivor's copy (indistinguishable on screen)", dpos.prop !== -1 && (await hunter.page.evaluate(() => (window as any).__niddy.props().copies)).filter((c: any) => c.type === "drum").length === 2);
await hunter.page.screenshot({ path: `${OUT}/01-hunter-view-survivor-and-decoy.png` });
check("the hunter's crosshair and HUD reveal nothing about which drum is which", (await snap(hunter.page)).crosshair.state === "none");
// The hunter destroys the decoy with real clicks: the drum must leave both screens with the last hit.
const drums = async (p: Page) => (await snap(p)).copies.filter((k: string) => k.startsWith("entity:")).length;
let blows = 0;
for (; blows < 6 && (await snap(hunter.page)).entities[decoyId]; blows++) {
  const d = (await snap(hunter.page)).entities[decoyId], s = (await snap(surv.page)).local;
  // From beside it as the survivor sees it: they are neither in the way of the swing nor where the decoy is knocked to.
  const away = Math.atan2(d.x - s.x, d.z - s.z) + Math.PI / 2;
  await teleport(hunter.page, d.x + Math.sin(away) * 1.6, 0, d.z + Math.cos(away) * 1.6);
  await sleep(500);
  await lookAt(hunter.page, { x: d.x, y: 0.4, z: d.z });
  await click(hunter.page);
  await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 100);
}
const cleared = await waitFor(async () => (await drums(hunter.page)) === 1 && (await drums(surv.page)) === 0, 1500);
check("a decoy the hunter destroys disappears from both screens; the survivor's own drum stays", cleared && blows === Math.ceil(BALANCE.propHealth.medium / BALANCE.melee.damage), `${blows} hits`);
await hunter.page.screenshot({ path: `${OUT}/01b-hunter-destroyed-decoy.png` });
check("the hunter is told it was a decoy", /It was a decoy/.test(await text(hunter.page, "#feed")));
await teleport(hunter.page, -2.5, 0, -1.2); // out of the way of the burst
await sleep(300);
// Burst: hold W, tap F.
const x0 = (await snap(surv.page)).local;
await setLook(surv.page, -Math.PI / 2, -0.3);
await surv.page.keyboard.down("KeyW");
await surv.page.keyboard.press("KeyF");
await sleep(350);
await surv.page.keyboard.up("KeyW");
await sleep(300);
const x1 = await snap(surv.page);
check("F bursts the disguised survivor forward (dust puff), then the slot cools down", x1.local.x - x0.x > 1.6 && x1.skill.cd > 0 && /burst:F:wait/.test(await slots(surv.page)), `${(x1.local.x - x0.x).toFixed(2)} m`);
await surv.page.screenshot({ path: `${OUT}/02-survivor-burst.png` });

// ---------------- hunter: scan (Q) and slam (F)
const sNow = (await snap(surv.page)).local;
await teleport(hunter.page, sNow.x, 0, sNow.z + 2.6);
await sleep(900);
await lookAt(hunter.page, { x: sNow.x, y: 0.4, z: sNow.z });
await hunter.page.keyboard.press("KeyQ");
const hunterId = (await snap(hunter.page)).sessionId;
const scanAnim = await waitFor(async () => (await snap(surv.page)).remotes[hunterId]?.anim === "scan", 1500);
const radar = await waitFor(async () => !(await hunter.page.isHidden("#scan")), 2000);
const scanText = await text(hunter.page, "#scan-text");
await sleep(150);
await hunter.page.screenshot({ path: `${OUT}/03-hunter-scan-radar.png` });
check("Q: the hunter's radar shows how many disguised survivors are near, and roughly where (not who)", radar && /^1 hiding$/.test(scanText) && (await hunter.page.locator("#scan .q.lit").count()) >= 1, scanText);
const pulseSeen = await waitFor(async () => (await snap(surv.page)).fx.scan, 1500);
check("the survivor sees the pulse and is warned they were picked up", pulseSeen && /scan found you/.test(await text(surv.page, "#feed")));
await surv.page.screenshot({ path: `${OUT}/04-survivor-sees-scan-pulse.png` });
await sleep((AB.scan.resultSeconds + 0.3) * 1000);
check("the radar disappears after a few seconds (no lasting marker)", await hunter.page.isHidden("#scan"));
// Slam: instant, and the survivor sees the shockwave.
const waveSeen = surv.page.waitForFunction(() => (window as any).__niddy.snapshot().fx.wave, undefined, { polling: "raf", timeout: 1500 }).then(() => true, () => false);
await hunter.page.keyboard.press("KeyF");
const slamAnim = waitFor(async () => (await snap(surv.page)).remotes[hunterId]?.anim === "slam", 1500);
const wave = await waveSeen;
await surv.page.screenshot({ path: `${OUT}/05-survivor-sees-slam-shockwave.png` });
const hurt = await waitFor(async () => (await snap(surv.page)).me.propHealth === BALANCE.propHealth.medium - AB.slam.damage, 3000);
await sleep(150);
await hunter.page.screenshot({ path: `${OUT}/06-hunter-slam-impact.png` });
check("F: everyone sees the slam's shockwave", wave);
check("animation: the survivor's screen plays the hunter's scan and slam animations", scanAnim && (await slamAnim));
check("the shockwave hits the survivor in range (a little off the disguise, none off their health)", hurt && (await surv.page.getAttribute("#health", "aria-valuenow")) === String(BALANCE.survivor.maxHealth) && (await surv.page.getAttribute("#prop-health", "aria-valuenow")) === String(BALANCE.propHealth.medium - AB.slam.damage));

// ---------------- doors
const fi = ix.doors.findIndex((d) => d.id === "house_front");
const fc = doorCenter(ix.doors[fi]!);
await teleport(surv.page, fc[0] + 0.2, fc[1], fc[2] - 1.2);
await sleep(900);
const prompt = await text(surv.page, "#prompt");
await lookAt(surv.page, { x: fc[0], y: fc[1] + 1, z: fc[2] });
await surv.page.keyboard.press("KeyE");
const closed = await waitFor(async () => (await snap(hunter.page)).doors[fi].open === false && (await snap(surv.page)).doors[fi].openness === 0, 2500);
await sleep(200);
await surv.page.screenshot({ path: `${OUT}/07-front-door-closed.png` });
check("E at a door: the prompt is its key and a verb; the leaf swings shut on both screens", /^E\s*Close$/.test(prompt) && closed, prompt);
await sleep(600);
await surv.page.keyboard.press("KeyE");
check("E again opens it", await waitFor(async () => (await snap(hunter.page)).doors[fi].openness === 1, 2500));

// ---------------- lights (measured in pixels)
await teleport(surv.page, -21.5, FARM_MAP.interactives.doors[fi]!.hinge[1], 7.2);
await sleep(900);
await setLook(surv.page, Math.PI / 2, -0.15);
await sleep(400);
const lit = await luminance(surv.page);
await surv.page.screenshot({ path: `${OUT}/08-living-room-lit.png` });
const sw = ix.switches.find((s) => s.group === "house")!;
await botTo(B1, sw.stand);
await botPress(B1, Button.Interact);
const dark = await waitFor(async () => (await snap(surv.page)).lights[ix.lightGroups.indexOf("house")].level < 0.05, 3000);
await sleep(300);
const dim = await luminance(surv.page);
await surv.page.screenshot({ path: `${OUT}/09-living-room-breaker-off.png` });
check("the farmhouse breaker darkens the house for everyone (measured on screen), but not to black", dark && dim < lit * 0.8 && dim > 2, `luminance ${lit.toFixed(1)} -> ${dim.toFixed(1)}`);
check("other light groups stay on", (await snap(hunter.page)).lights.filter((l: any, i: number) => i !== ix.lightGroups.indexOf("house")).every((l: any) => l.on));
await botPress(B1, Button.Interact);
const relit = await waitFor(async () => (await snap(surv.page)).lights[ix.lightGroups.indexOf("house")].on, 2000);
const clicks = (await snap(surv.page)).lightClicks;
check("pressed again a moment later (no cooldown): the lights are back; everyone heard them go off and on", relit && clicks.off === 1 && clicks.on === 1, JSON.stringify(clicks));

// ---------------- distraction: the bell
const bell = ix.devices.find((d) => d.kind === "bell")!;
await teleport(surv.page, bell.point[0] + 3.5, 0, bell.point[2] - 2.5);
await sleep(900);
await lookAt(surv.page, { x: bell.point[0], y: 2.2, z: bell.point[2] });
await botTo(B2, bell.stand);
await botPress(B2, Button.Interact);
await botTo(B2, parked[1]!); // and away before it goes off
const rung = await waitFor(async () => (await snap(surv.page)).devices[ix.devices.indexOf(bell)] > 0, (BALANCE.environment.distraction.armDelayTicks / 60) * 1000 + 2500);
await sleep(500);
await surv.page.screenshot({ path: `${OUT}/10-farm-bell-ringing.png` });
check("a bot rigs the bell; it rings for everyone a moment later", rung && (await snap(hunter.page)).devices[ix.devices.indexOf(bell)] > 0);

// ---------------- weather: the same rain for everyone (a function of the server tick)
const [w1, w2] = await Promise.all([hunter.page.evaluate(() => (window as any).__niddy.weather()), surv.page.evaluate(() => (window as any).__niddy.weather())]);
check("weather: both players have the same rain at the same moment (derived from the server tick)", Math.abs(w1.rain - w2.rain) < 0.02, `${w1.rain.toFixed(3)} vs ${w2.rain.toFixed(3)}`);

// ---------------- thunder
const thunder = await waitFor(async () => (await snap(surv.page)).thunders.length > 0 && (await snap(hunter.page)).thunders.length > 0, 14000);
const ht = (await snap(hunter.page)).thunders, st = (await snap(surv.page)).thunders;
check("distant thunder: both players hear the same rolls (server-timed)", thunder && ht[ht.length - 1] === st[st.length - 1], `${ht.length} / ${st.length}`);

// ---------------- camping the cage
const barrel = FARM_MAP.props.filter((p) => p.type === "barrel").sort((a, b) => Math.hypot(a.pos[0] - 13.4, a.pos[2] - 5.2) - Math.hypot(b.pos[0] - 13.4, b.pos[2] - 5.2))[0]!;
await botTo(B3, [barrel.pos[0] + 1.8, 0, barrel.pos[2]]);
const t = await B3.transform(barrel.id, { force: true });
await botTo(B3, [8, 0, 8]);
for (let i = 0; i < 9 && B3.server.status === "active"; i++) {
  await teleport(hunter.page, B3.server.x, 0, B3.server.z + 1.6);
  await sleep(700);
  await lookAt(hunter.page, { x: B3.server.x, y: 0.45, z: B3.server.z });
  await click(hunter.page);
  await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 300);
}
await teleport(hunter.page, B3.server.x, 0, B3.server.z + 1.4);
await sleep(700);
await lookAt(hunter.page, { x: B3.server.x, y: 0.4, z: B3.server.z });
await hunter.page.keyboard.down("KeyE");
const carried = await waitFor(async () => B3.server.status === "carried", (T.captureTicks / 60) * 1000 + 3000);
await hunter.page.keyboard.up("KeyE");
// Carry the bot to the barn cage's lock and hold E to lock it in.
const cageLock = FARM_MAP.round.prisons[0]!.lock.stand;
await teleport(hunter.page, cageLock[0], cageLock[1], cageLock[2]);
await sleep(700);
await hunter.page.keyboard.down("KeyE");
const caged = await waitFor(async () => B3.server.status === "captured", (T.imprisonTicks / 60) * 1000 + 3000);
await hunter.page.keyboard.up("KeyE");
check("the hunter downs, carries and locks up a disguised bot", t.ok && carried && caged);
// No anti-camping since Milestone 8: the hunter waiting at a prison gets no meter, survivors no alert.
const held = prisonAt(B3.server.x, B3.server.z) ?? { index: 0, site: FARM_MAP.round.prisons[0]! };
const cage = held.site.area;
await teleport(hunter.page, (cage.minX + cage.maxX) / 2 + 2.5, 0, cage.maxZ + 2.2);
await sleep(800);
await lookAt(hunter.page, { x: (cage.minX + cage.maxX) / 2, y: 1, z: (cage.minZ + cage.maxZ) / 2 });
await teleport(surv.page, held.site.lock.stand[0] - 4, 0, held.site.lock.stand[2]);
await sleep(600);
await lookAt(surv.page, { x: held.site.lock.stand[0], y: 1.2, z: held.site.lock.stand[2] });
await sleep(4000);
await hunter.page.screenshot({ path: `${OUT}/11-hunter-waiting-at-prison.png` });
const alert = `${await text(surv.page, "#notice")} ${await text(surv.page, "#feed")}`.trim();
await surv.page.screenshot({ path: `${OUT}/12-survivor-at-prison.png` });
const campUi = await hunter.page.evaluate(() => !!document.getElementById("camp"));
check("no anti-camping: no meter for the hunter waiting at a prison, no alert for survivors", !campUi && !/guard/i.test(alert), alert || "no alert");
check("the captured bot is held in a prison", !!prisonAt(B3.server.x, B3.server.z), held.site.id);

// ---------------- audio settings: master, ambience, effects, mute; remembered across a reload
await surv.page.evaluate(() => { document.getElementById("pause")!.hidden = false; });
await surv.page.evaluate(() => {
  for (const [id, v] of [["volume", "35"], ["vol-ambient", "60"], ["vol-effects", "80"]] as const) {
    const el = document.getElementById(id) as HTMLInputElement; el.value = v; el.dispatchEvent(new Event("input"));
  }
});
await surv.page.screenshot({ path: `${OUT}/13-pause-menu-audio.png` });
await surv.page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
await surv.page.keyboard.press("KeyN");
const vol = (await snap(surv.page)).volume;
const stored = await surv.page.evaluate(() => { try { return JSON.parse(localStorage.getItem("niddynight.audio") ?? "null"); } catch { return null; } });
check("audio: master, ambience and effects volumes and mute apply and are stored", Math.abs(vol.volume - 0.35) < 1e-6 && Math.abs(vol.ambient - 0.6) < 1e-6 && Math.abs(vol.effects - 0.8) < 1e-6 && vol.muted && stored?.master === 0.35 && stored?.ambient === 0.6 && stored?.effects === 0.8 && stored?.muted === true, JSON.stringify(stored));
// A fresh page in the same browser profile gets them back.
const again = await surv.ctx.newPage();
await again.goto(`${CLIENT_URL}/?debug=1&lineup=skip`);
await again.waitForFunction(() => !!(window as any).__niddy);
const restored = await again.evaluate(() => [(document.getElementById("vol-ambient") as HTMLInputElement).value, (document.getElementById("vol-effects") as HTMLInputElement).value, JSON.parse(localStorage.getItem("niddynight.audio") ?? "{}").muted]);
check("audio settings persist across page loads", restored[2] === true && JSON.stringify(stored) === JSON.stringify(await again.evaluate(() => JSON.parse(localStorage.getItem("niddynight.audio") ?? "null"))), JSON.stringify(restored));
await again.close();

check("no page errors", errors.length === 0, errors.join(" | "));
for (const b of bots) await b.room.leave(true);
await hunter.ctx.close();
await surv.ctx.close();
await browser.close();
console.log(failures === 0 ? "\nAll browser chaos checks passed." : `\n${failures} browser chaos check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
