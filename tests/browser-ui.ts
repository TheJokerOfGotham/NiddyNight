/**
 * Milestone 7 UI and multiplayer polish in real (headless) Chromium:
 *   npm run test:browser-ui     (CLIENT_URL / SERVER_URL; the server must run with TEST_HOOKS=1)
 *
 *  - Title screen at 1280x720, 1920x1080 and 2560x1440: identity, server
 *    status, the create/join card fully on screen, no overflow.
 *  - In-room lobby panel: code, roster with ready ticks and hunt counts, the
 *    Ready button (real click), the countdown.
 *  - HUD in a round: key elements visible and not overlapping, at 1280x720 and
 *    2560x1440; live window resizing keeps the canvas and HUD in step.
 *  - Pause menu tabs (Controls / Audio / Graphics); changing quality from the menu.
 *  - Connection: the reconnect overlay when the network drops, gone again with
 *    the same player restored when it returns.
 *  - Results: winner, numbers and a per-player outcome list.
 * Screenshots: test-artifacts/m7/ui/.
 */
import { chromium, type Page } from "playwright";
import { Client, type Room } from "@colyseus/sdk";
import { mkdirSync } from "node:fs";
import { initPhysics, type NetRoomState } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";
import { NetBot, sleep } from "./support/netBot.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const OUT = process.env.OUT ?? "test-artifacts/m7/ui";
mkdirSync(OUT, { recursive: true });
await initPhysics();

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
async function waitFor(fn: () => Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn().catch(() => false)) return true;
    await sleep(80);
  }
  return fn().catch(() => false);
}
const snap = (p: Page) => p.evaluate(() => (window as any).__niddy.snapshot()) as Promise<any>;
type Box = { x: number; y: number; width: number; height: number };
const box = (p: Page, sel: string) => p.locator(sel).first().boundingBox() as Promise<Box | null>;
const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
const onScreen = (b: Box | null, w: number, h: number) => !!b && b.x >= 0 && b.y >= 0 && b.x + b.width <= w + 1 && b.y + b.height <= h + 1;
const errors: string[] = [];

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
await ctx.addInitScript("window.__name = (f) => f;");
const page = await ctx.newPage();
page.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message); });
page.setDefaultTimeout(60000);

// ---------------------------------------------------------------- title screen
await page.goto(`${CLIENT_URL}/?debug=1&fast=1&quality=low`);
for (const [w, h] of [[1280, 720], [1920, 1080], [2560, 1440]] as const) {
  await page.setViewportSize({ width: w, height: h });
  await sleep(400);
  const online = await waitFor(async () => /Server online/.test((await page.textContent("#server-status")) ?? ""), 5000);
  const panel = await box(page, ".title-panel"), logo = await box(page, ".logo");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(`title screen ${w}x${h}: logo and the create/join card on screen, server status shown, no overflow`, online && onScreen(panel, w, h) && onScreen(logo, w, h) && !overflow && !!logo && !!panel && !overlap(logo, panel));
  await page.screenshot({ path: `${OUT}/title-${w}x${h}.png` });
}
await page.setViewportSize({ width: 1280, height: 720 });

// ---------------------------------------------------------------- in-room lobby
await page.fill("#name-input", "Host");
await page.click("#create-btn");
await page.waitForSelector("#hud:not([hidden])");
const code = (await page.textContent("#room-code"))!.trim();
const bots: NetBot[] = [];
for (const n of ["Bot1", "Bot2", "Bot3"]) {
  const b = new NetBot(n, (await new Client(SERVER_URL).joinById(code, { name: n, preferHunter: n === "Bot1" })) as Room<any, NetRoomState>);
  await b.init();
  bots.push(b);
}
type LineupDbg = { shown: boolean; slots: Array<{ id: string; kind: string; x: number; tag: string; tagVisible: boolean }> };
const lineup = () => page.evaluate(() => (window as any).__niddy.lineup()) as Promise<LineupDbg>;
// ---- stage 1: the character lineup
const lnFull = await waitFor(async () => { const l = await lineup(); return l.shown && l.slots.length === 4 && l.slots.every((q) => q.tagVisible); }, 5000);
const ln0 = await lineup();
check("joining: the character lineup shows everyone side by side with name tags (pause menu hidden)",
  lnFull && !(await page.isHidden("#lineup")) && (await page.isHidden("#pause")) && (await page.isHidden("#lobby-panel"))
  && ["Host", "Bot1", "Bot2", "Bot3"].every((n) => ln0.slots.some((q) => q.tag.includes(n))) && ln0.slots.filter((q) => q.kind === "hunter").length === 1
  && new Set(ln0.slots.map((q) => Math.round(q.x * 10))).size === 4,
  ln0.slots.map((q) => `${q.tag}@${q.x.toFixed(1)}`).join(" | "));
const lnCode = (await page.textContent("#ln-code"))?.trim();
check("lineup: the room code to share", lnCode === code, lnCode);
await page.screenshot({ path: `${OUT}/lineup.png` });
// Role cards: Bot1 holds the Hunter slot; the host hasn't picked yet.
const roleUi = await waitFor(async () => /Taken by Bot1/.test((await page.textContent("#lp-hunter-meta")) ?? ""), 3000);
const enter0 = { text: (await page.textContent("#ln-enter")) ?? "", disabled: await page.isDisabled("#ln-enter") };
check("role cards: the Hunter slot shows who holds it; entering the farm waits for a pick",
  roleUi && (await page.getAttribute("#lp-pick-hunter", "class"))!.includes("taken") && enter0.disabled && /Pick a role/.test(enter0.text), enter0.text);
await page.click("#lp-pick-hunter"); // taken: the server refuses
const takenNotice = await waitFor(async () => !(await page.isHidden("#notice")) && /already the Hunter/.test((await page.textContent("#notice")) ?? ""), 3000);
check("clicking a taken Hunter card: a clear notice over the lineup, no change", takenNotice && (await page.getAttribute("#lp-pick-hunter", "aria-pressed")) === "false");
await page.click("#lp-pick-survivor");
const pickedUi = await waitFor(async () => (await page.getAttribute("#lp-pick-survivor", "aria-pressed")) === "true" && !(await page.isDisabled("#ln-enter")), 3000);
check("picking Survivor: card selected, 'Enter the farm' enabled, focus not left on the card", pickedUi && /Survivor/.test((await page.textContent("#ln-enter")) ?? "")
  && (await page.evaluate(() => !(document.activeElement instanceof HTMLButtonElement))));
await page.screenshot({ path: `${OUT}/lobby-roles.png` });
// ---- stage 2: the farm warm-up
await page.click("#ln-enter");
const onFarm = await waitFor(async () => !(await lineup()).shown && !(await page.isHidden("#lobby-panel")) && (await page.locator("#lp-roster li").count()) === 4, 4000);
const locked = await page.evaluate(() => !!document.pointerLockElement);
const lpCode = (await page.textContent("#lp-code"))?.trim();
const tags0 = await page.locator("#lp-roster .lp-role").allTextContents();
check("Enter the farm: fade to the warm-up, mouse captured, no menu; lobby panel with the code and everyone (bots still in the lineup)",
  onFarm && locked && (await page.isHidden("#lineup")) && (await page.isHidden("#pause")) && lpCode === code
  && tags0.filter((t) => t === "Lineup").length === 3 && tags0.filter((t) => t === "Survivor").length === 1, `${lpCode} · ${tags0.join(",")}`);
await page.screenshot({ path: `${OUT}/lobby-panel.png` });
// Esc on the farm: the usual menu, with "Back to lineup".
await page.evaluate(() => document.exitPointerLock());
const menu = await waitFor(async () => !(await page.isHidden("#pause")) && !(await page.isHidden("#lineup-btn")), 2000);
check("on the farm, a free mouse shows the menu, with 'Back to lineup'", menu);
await page.click("#lineup-btn");
const backInLineup = await waitFor(async () => (await lineup()).shown && (await page.isHidden("#pause")), 3000);
check("Back to lineup: the lineup again, menu closed", backInLineup);
await page.keyboard.press("Enter"); // the lineup's Enter: back to the farm
const again = await waitFor(async () => !(await lineup()).shown && !(await page.isHidden("#lobby-panel")), 3000);
check("Enter in the lineup goes to the farm", again);
await page.evaluate(() => { document.exitPointerLock(); });
await sleep(200);
await page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
await page.click("#lp-ready"); // the real button
const meReady = await waitFor(async () => /Ready ✓/.test((await page.textContent("#lp-ready")) ?? "") && (await page.locator("#lp-roster .lp-ready").count()) === 1, 3000);
check("the Ready button readies you (button and roster tick update)", meReady);
bots.forEach((b) => b.setReady(true));
const countdown = await waitFor(async () => !(await page.isHidden("#lp-countdown")) && /^\d$/.test(((await page.textContent("#lp-countdown")) ?? "").trim()), 4000);
await page.screenshot({ path: `${OUT}/lobby-countdown.png` });
check("all ready: a big countdown in the lobby panel", countdown);
const live = await waitFor(async () => (await snap(page))?.phase === "active", 15000);
await sleep(500);
check("the round starts: the lobby panel goes away", live && (await page.isHidden("#lobby-panel")));

// ---------------------------------------------------------------- HUD layout at two sizes, live resizing
let go = true;
const idle = Promise.all(bots.map(async (b) => { while (go) await b.tick(0, 0); }));
for (const [w, h] of [[1280, 720], [2560, 1440]] as const) {
  await page.setViewportSize({ width: w, height: h });
  await sleep(500);
  const ids = ["#round-info", "#role-badge", ".room-card", "#abilities", "#health", ".net-card"];
  const boxes = await Promise.all(ids.map(async (id) => ({ id, b: (await page.isHidden(id)) ? null : await box(page, id) })));
  const shown = boxes.filter((x) => x.b);
  const clashes: string[] = [];
  for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) if (overlap(shown[i]!.b!, shown[j]!.b!)) clashes.push(`${shown[i]!.id}/${shown[j]!.id}`);
  const canvas = await page.evaluate(() => { const c = document.getElementById("game-canvas") as HTMLCanvasElement; return [c.clientWidth, c.clientHeight]; });
  check(`HUD ${w}x${h}: timer, role, roster, abilities, health and ping on screen and not overlapping; canvas fills the window`,
    shown.length >= 5 && shown.every((x) => onScreen(x.b, w, h)) && clashes.length === 0 && canvas[0] === w && canvas[1] === h, clashes.join(", ") || `${shown.length} elements`);
  await page.screenshot({ path: `${OUT}/hud-${w}x${h}.png` });
}
await page.setViewportSize({ width: 1280, height: 720 });

// ---------------------------------------------------------------- pause menu tabs, graphics from the menu
await page.evaluate(() => { document.getElementById("pause")!.hidden = false; });
await page.click('#pause .tab[data-tab="audio"]');
const audioTab = !(await page.isHidden("#vol-ambient")) && (await page.isHidden('#pause .tab-page[data-page="controls"]'));
await page.screenshot({ path: `${OUT}/pause-audio.png` });
await page.click('#pause .tab[data-tab="graphics"]');
await page.selectOption("#quality", "high");
await sleep(400);
const q = await page.evaluate(() => (window as any).__niddy.quality());
await page.screenshot({ path: `${OUT}/pause-graphics.png` });
await page.click('#pause .tab[data-tab="controls"]');
check("pause menu: Controls / Audio / Graphics tabs; quality changes from the menu, live", audioTab && q.level === "high" && q.post === "bloom" && !(await page.isHidden('#pause .tab-page[data-page="controls"]')));
await page.selectOption("#quality", "low").catch(() => {});
await page.evaluate(() => { document.getElementById("pause")!.hidden = true; (window as any).__niddy.setQuality("low"); });

// ---------------------------------------------------------------- connection lost and back
const before = await snap(page);
await ctx.setOffline(true);
const overlay = await waitFor(async () => !(await page.isHidden("#reconnect")), 8000);
await page.screenshot({ path: `${OUT}/reconnecting.png` });
await ctx.setOffline(false);
const back = await waitFor(async () => (await page.isHidden("#reconnect")), 15000);
await sleep(800);
const after = await snap(page);
check("network drop: the reconnect overlay appears, then goes away with the same player restored", overlay && back && after.sessionId === before.sessionId && after.me.role === before.me.role && after.phase === "active",
  `overlay ${overlay}, back ${back}, role ${after?.me?.role}`);

// ---------------------------------------------------------------- results
go = false;
await idle;
await bots[0]!.room.leave(true); // the hunter leaves: the round ends
const ended = await waitFor(async () => !(await page.isHidden("#results")), 6000);
await sleep(300);
const rows = await page.locator("#results-players li").count();
const title = (await page.textContent("#results-title"))?.trim();
await page.screenshot({ path: `${OUT}/results.png` });
check("results: winner, numbers and each player's outcome", ended && /Survivors win/.test(title ?? "") && rows >= 3, `${title}, ${rows} rows`);

check("no page errors", errors.length === 0, errors.join(" | "));
for (const b of bots.slice(1)) await b.room.leave(true);
await browser.close();
console.log(failures === 0 ? "\nAll UI checks passed." : `\n${failures} UI check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
