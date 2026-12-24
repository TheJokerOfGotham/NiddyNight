/**
 * A full six-player round in real (headless) Chromium:
 *   npm run test:browser-match     (CLIENT_URL / SERVER_URL; the server must run with TEST_HOOKS=1)
 *
 * Two browser players (the hunter, via the ?hunter=1 test hook, and a
 * survivor) plus four SDK bots, in a room with the short test timings
 * (?fast=1). Lobby -> countdown -> head start (hunter blindfolded and held) ->
 * active round -> results -> lobby. Checks what only the real client shows:
 * the clock with the machines and survivors under it, the survivor's guide mark, the
 * ring while holding E (the real key), station lamps, the gate swinging
 * open, the hunter's club, swing and impact effects, health and damage
 * feedback, that the hunter's screen reveals nothing extra, the
 * ordinary-vs-disguised view, downing, capture (hunter holds E), the cage,
 * rescue, escape, and the results screen on both sides.
 * Screenshots go to test-artifacts/m5/.
 */
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { Client, type Room } from "@colyseus/sdk";
import { mkdirSync } from "node:fs";
import { BALANCE, Button, CELLAR, ClientMessage, FAST_TEST_TIMING, FARM_MAP, NO_PROP, initPhysics, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";
import { NetBot, prisonAt } from "./support/netBot.js";
import { atRest, waitFor } from "./support/harness.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const OUT = process.env.OUT ?? "test-artifacts/m5";
const T = FAST_TEST_TIMING;
const sites = FARM_MAP.round;
mkdirSync(OUT, { recursive: true });
await initPhysics();

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
type Snap = {
  sessionId: string;
  local: { x: number; y: number; z: number; prop: number } | null;
  me: { role: string; health: number; propHealth: number; alive: boolean; ready: boolean; status: string; action: string; actionProgress: number } | null;
  phase: string;
  objectives: Array<{ progress: number; done: boolean; busy: boolean }>;
  escapeOpen: boolean;
  gate: number;
  skillCheck: { id: number; windowStart: number; windowSize: number; needle: number } | null;
  skillResult: boolean | null;
  bangMark: number;
  results: { winner: string; escaped: number; captured: number; objectives: number; seconds: number } | null;
  resultMusic: { outcome: string | null; started: boolean; musicGain: number };
  camera: { x: number; y: number; z: number };
  crosshair: { state: string };
  viewModelVisible: boolean;
  effectsActive: number;
  effectsEmitted: number;
  remotes: Record<string, { x: number; y: number; z: number; visible: boolean; prop: number; role: string; inPlay: boolean }>;
};
const snap = (p: Page) => p.evaluate(() => (window as any).__niddy.snapshot()) as Promise<Snap>;
interface MiniSnap { visible: boolean; machines: boolean[]; gates: Array<string | null>; player: { x: number; z: number; deg: number } | null; turn: number; range: number; rim: number; mates: Array<{ x: number; z: number; deg: number; hurt: boolean }> }
const mini = (p: Page) => p.evaluate(() => (window as any).__niddy.minimap()) as Promise<MiniSnap | null>;
/** Bars under the clock that are lit / drawn. */
const pips = (p: Page) => p.evaluate(() => `${document.querySelectorAll("#round-pips .done").length}/${document.querySelectorAll("#round-pips span").length}`);
/** The hunter's figures for survivors still in play / all of them. */
const figures = (p: Page) => p.evaluate(() => `${document.querySelectorAll("#round-left .icon:not(.gone)").length}/${document.querySelectorAll("#round-left .icon").length}`);
/** The health bar's value (it shows no number), "" when hidden. */
const healthBar = async (p: Page) => ((await p.isHidden("#health")) ? "" : `${await p.getAttribute("#health", "aria-valuenow")} / ${await p.getAttribute("#health", "aria-valuemax")}`);
/** What a mark or ring stands for ("" when hidden). They have no size of their own, so isHidden() can't tell. */
const labelOf = (p: Page, sel: string) => p.evaluate((q) => { const e = document.querySelector<HTMLElement>(q)!; return e.hidden ? "" : e.getAttribute("aria-label") ?? ""; }, sel);
const setLook = (p: Page, yaw: number, pitch = 0) => p.evaluate(([y, pt]) => (window as any).__niddy.setLook(y, pt), [yaw, pitch]);
const teleport = (p: Page, x: number, y: number, z: number) => p.evaluate(([a, b, c]) => (window as any).__niddy.teleport(a, b, c), [x, y, z]);
const click = (p: Page) => p.evaluate(() => (window as any).__niddy.click());
const text = async (p: Page, sel: string) => ((await p.isHidden(sel)) ? "" : ((await p.textContent(sel)) ?? "").trim());

async function openPlayer(browser: Browser, name: string, query = ""): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  await ctx.addInitScript("window.__name = (f) => f;");
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name} pageerror]`, e.message));
  page.setDefaultTimeout(60000);
  await page.goto(`${CLIENT_URL}/?debug=1${query}`);
  await page.fill("#name-input", name);
  return { ctx, page };
}
async function lookAt(p: Page, t: { x: number; y: number; z: number }) {
  const c = await atRest(async () => (await snap(p)).camera as { x: number; y: number; z: number });
  const dx = t.x - c.x, dy = t.y - c.y, dz = t.z - c.z;
  await setLook(p, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
  await sleep(150);
}

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
const hunter = await openPlayer(browser, "Hunter", "&hunter=1&fast=1&dog=0&lineup=skip");
await hunter.page.click("#create-btn");
await hunter.page.waitForSelector("#hud:not([hidden])");
const code = (await hunter.page.textContent("#room-code"))!.trim();
const victim = await openPlayer(browser, "Victim");
await victim.page.click("#join-open");
await victim.page.fill("#code-input", code);
await victim.page.click("#join-btn");
await victim.page.waitForSelector("#hud:not([hidden])");
for (const p of [hunter.page, victim.page]) await p.evaluate(() => { document.getElementById("pause")!.hidden = true; });
// The hunter skips the lineup, so nothing has unlocked their audio yet: click the farm like a player would.
await hunter.page.mouse.click(480, 200);
await sleep(200);
await hunter.page.evaluate(() => { document.exitPointerLock(); });
await sleep(200);
await hunter.page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
const bots: NetBot[] = [];
/** A bot teleports (test hook) and waits until the server has moved it. */
async function botTo(b: NetBot, at: Vec3, dx = 0, dz = 0) {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0] + dx, at[1], at[2] + dz]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}
for (const n of ["Bot1", "Bot2", "Bot3", "Bot4"]) {
  const room = (await new Client(SERVER_URL).joinById(code, { name: n })) as Room<any, NetRoomState>;
  const b = new NetBot(n, room);
  await b.init();
  bots.push(b);
}
await waitFor(async () => (await snap(hunter.page))?.local != null && (await snap(victim.page))?.local != null, 5000);

// ---------------- lobby, ready, start ----------------
const inLineup = await victim.page.evaluate(() => (window as any).__niddy.lineup()?.shown === true);
const enter0 = await victim.page.isDisabled("#ln-enter");
check("the survivor joined into the character lineup; without a role they can't enter the farm yet", inLineup && !(await victim.page.isHidden("#lineup")) && enter0);
await victim.page.click("#lp-pick-survivor"); // the real role card, in the lineup
await waitFor(async () => !(await victim.page.isDisabled("#ln-enter")), 3000);
await victim.page.click("#ln-enter"); // the real button: fade to the farm
const onFarm = await waitFor(async () => (await victim.page.evaluate(() => (window as any).__niddy.lineup()?.shown)) === false, 3000);
await victim.page.evaluate(() => { document.exitPointerLock(); });
await sleep(200);
await victim.page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
const picked = await waitFor(async () => !(await victim.page.isHidden("#lp-ready")) && !(await victim.page.isDisabled("#lp-ready")) && /Enter\s*Ready/.test(await text(victim.page, "#lp-ready")), 3000);
check("picking Survivor in the lineup and entering the farm: Ready is offered with its key", onFarm && picked && (await victim.page.getAttribute("#lp-pick-survivor", "aria-pressed")) === "true");
check("lobby HUD on the farm: the room code and everyone in it, no clock", (await text(victim.page, "#lp-code")) === code && (await victim.page.locator("#lp-roster li").count()) === 6 && (await victim.page.isHidden("#round-info")));
check("no minimap in the lobby", (await mini(victim.page))?.visible === false && (await victim.page.isHidden("#minimap")));
await victim.page.keyboard.press("Enter"); // the real key
await hunter.page.evaluate(() => (window as any).__niddy.ready());
bots.forEach((b) => b.setReady(true));
let countdown = "";
await waitFor(async () => /^\d+$/.test(countdown = await text(victim.page, "#lp-countdown")), 3000);
check("everyone ready: the countdown shows", /^\d+$/.test(countdown), countdown);
const prep = await waitFor(async () => (await snap(hunter.page)).phase === "preparation" && (await snap(victim.page)).phase === "preparation", 8000);
await sleep(300);
const hs = await snap(hunter.page), vs = await snap(victim.page);
check("the round starts with the head start; both see their roles", prep && hs.me!.role === "hunter" && vs.me!.role === "survivor" && !(await hunter.page.isHidden("#round-left")) && (await victim.page.isHidden("#round-left")) && !(await victim.page.isHidden("#health")));
const vBanner = await text(victim.page, "#round-status"), vTimer = await text(victim.page, "#round-timer");
check("survivor HUD during the head start: told to hide, and the timer", vBanner === "Hide" && /^\d+:\d\d$/.test(vTimer), `${vBanner} | ${vTimer}`);
const blind = await text(hunter.page, "#blind-text");
check("the hunter is blindfolded during the head start", /^\d+$/.test(blind), blind);
await hunter.page.screenshot({ path: `${OUT}/01-hunter-head-start-blindfold.png` });
await victim.page.screenshot({ path: `${OUT}/02-survivor-head-start.png` });
const hPos0 = (await snap(hunter.page)).local!;
await hunter.page.keyboard.down("KeyW");
await sleep(600);
await hunter.page.keyboard.up("KeyW");
await sleep(200);
const hPos1 = (await snap(hunter.page)).local!;
check("the hunter can't move during the head start", Math.hypot(hPos1.x - hPos0.x, hPos1.z - hPos0.z) < 0.05);
const started = await waitFor(async () => (await snap(hunter.page)).phase === "active" && (await snap(victim.page)).phase === "active", (T.preparationTicks / 60) * 1000 + 4000);
await sleep(300);
check("the hunter is released: blindfold gone, round timer running", started && (await hunter.page.isHidden("#blind")) && /^\d+:\d\d$/.test(await text(hunter.page, "#round-timer")));
const hInfo = `${await pips(hunter.page)} machines, ${await figures(hunter.page)} survivors`;
check("hunter HUD: objectives and survivor counts, no guidance", hInfo === "0/5 machines, 5/5 survivors" && (await labelOf(hunter.page, "#guide")) === "" && (await labelOf(hunter.page, "#guide-prison")) === "", hInfo);
{
  // Minimap: visible for both sides, no machine lit, gates locked, and only our own arrow.
  const [vm, hm] = [await mini(victim.page), await mini(hunter.page)];
  const fresh = (m: MiniSnap | null) => !!m && m.visible && m.machines.length === sites.objectives.length && m.machines.every((d) => !d) && m.gates.every((g) => g === "locked");
  check("minimap shows in the round for survivor and hunter: 7 unlit machines, both gates locked", fresh(vm) && fresh(hm) && (await pips(victim.page)) === "0/5", JSON.stringify(vm));
  // Marker positions: each mark sits where its map coordinates fall on the map around us (turned the way we face), or on the rim in that direction.
  const geo = await victim.page.evaluate(({ s, gs }) => {
    const svg = document.querySelector<SVGSVGElement>("#minimap svg")!;
    const r = svg.getBoundingClientRect(), m = (window as any).__niddy.minimap();
    const at = (x: number, z: number) => {
      const dx = x - m.player.x, dz = z - m.player.z, d = Math.hypot(dx, dz), k = ((d > m.rim ? m.rim / d : 1) * r.width) / (2 * m.range);
      return [r.left + r.width / 2 + (dx * Math.cos(m.turn) - dz * Math.sin(m.turn)) * k, r.top + r.height / 2 + (dx * Math.sin(m.turn) + dz * Math.cos(m.turn)) * k];
    };
    const c = (e: Element) => { const b = e.getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; };
    const dots = Array.from(document.querySelectorAll("#minimap .mm-machine .mm-dot")).map(c);
    const err = Math.max(...s.map((p, i) => { const e = at(p[0]!, p[1]!), d = dots[i]!; return Math.hypot(e[0]! - d[0]!, e[1]! - d[1]!); }));
    const gateErr = Math.max(...Array.from(document.querySelectorAll("#minimap .mm-gate")).map(c).map((g, i) => { const e = at(gs[i]![0]!, gs[i]![1]!); return Math.hypot(e[0]! - g[0]!, e[1]! - g[1]!); }));
    const box = (sel: string) => { const e = document.querySelector<HTMLElement>(sel); if (!e || e.hidden || !e.offsetParent) return null; const b = e.getBoundingClientRect(); return { sel, l: b.left, r: b.right, t: b.top, b: b.bottom }; };
    const others = ["#health", "#prop-health", "#abilities", "#mic-state", "#lp-ready", "#round-info", "#guide"].map(box).filter((b) => b !== null);
    const hit = others.filter((o) => o!.l < r.right && o!.r > r.left && o!.t < r.bottom && o!.b > r.top).map((o) => o!.sel);
    return { err, gateErr, rect: [r.left, r.top, r.width, innerWidth, innerHeight, r.height], hit, markers: document.querySelectorAll("#minimap .mm-player").length };
  }, { s: sites.objectives.map((o) => [o.stand[0], o.stand[2]]), gs: sites.escapes.map((e) => [(e.zone.minX + e.zone.maxX) / 2, (e.zone.minZ + e.zone.maxZ) / 2]) });
  const [l, t, w, iw, ih, h] = geo.rect as [number, number, number, number, number, number];
  const corner = l >= 0 && l < iw * 0.05 && t + h <= ih && t + h > ih * 0.8 && h >= ih * 0.13;
  check("minimap: bottom left, clear of the other HUD; machine dots at their map coordinates or on the rim", corner && geo.hit.length === 0 && geo.err < 1.5,
    `size ${w.toFixed(0)}x${h.toFixed(0)} px at (${l.toFixed(0)}, ${t.toFixed(0)}) of ${iw}x${ih}; largest dot error ${geo.err.toFixed(2)} px; overlaps ${geo.hit.join(",") || "none"}`);
  check("minimap: both gates at their place, or on the rim in their direction", geo.gateErr < 2.5, `largest error ${geo.gateErr.toFixed(2)} px`);
  // Our own arrow only (no hunter or other survivors), at our position, turned to our facing.
  const me = (await snap(victim.page)).local!;
  await setLook(victim.page, 0.7);
  await sleep(150);
  const turned = (await mini(victim.page))!.player!;
  await setLook(victim.page, -Math.PI / 2);
  await sleep(150);
  const east = (await mini(victim.page))!.player!;
  const eastTurn = (await mini(victim.page))!.turn;
  const groundTurn = await victim.page.evaluate(() => { const t = new DOMMatrix(getComputedStyle(document.querySelector("#minimap .mm-ground")!).transform); return Math.atan2(t.b, t.a); });
  const hunterMini = (await mini(hunter.page))!.player!;
  const hl = (await snap(hunter.page)).local!;
  check("minimap: one arrow, ours, at our position (hunter's too), and the map turns so the way we face is up", geo.markers === 1 && Math.hypot(turned.x - me.x, turned.z - me.z) < 0.6
    && Math.abs(turned.deg - (-0.7 * 180) / Math.PI) < 0.5 && Math.abs(east.deg - 90) < 0.5 && Math.abs(eastTurn + Math.PI / 2) < 0.02 && Math.abs(groundTurn - eastTurn) < 0.02 && Math.hypot(hunterMini.x - hl.x, hunterMini.z - hl.z) < 0.6,
    `arrows ${geo.markers}; survivor at (${turned.x.toFixed(1)}, ${turned.z.toFixed(1)}) vs (${me.x.toFixed(1)}, ${me.z.toFixed(1)}), yaw 0.7 -> ${turned.deg.toFixed(1)}°, facing east -> ${east.deg.toFixed(1)}°`);
  // Teammates on the map (the room switch is on in a new room): the survivor sees every survivor teammate, the hunter none.
  const vMates = (await mini(victim.page))!.mates;
  const vRemotes = Object.values((await snap(victim.page)).remotes).filter((r) => r.role === "survivor" && r.inPlay);
  const near = vRemotes.every((r) => vMates.some((m) => Math.hypot(m.x - r.x, m.z - r.z) < 1.5));
  const hMates = (await mini(hunter.page))!.mates;
  check("minimap: a survivor sees their teammates as arrows; the hunter sees no survivors", vRemotes.length > 0 && vMates.length === vRemotes.length && near
    && hMates.length === 0 && (await hunter.page.locator("#minimap .mm-mate:visible").count()) === 0,
    `survivor: ${vMates.length} arrows for ${vRemotes.length} teammates; hunter: ${hMates.length}`);
  await victim.page.locator("#minimap").screenshot({ path: `${OUT}/03b-minimap.png` });
  // The map key: the whole farm, north up, every mark at its place; the key again closes it.
  // (In play, with the mouse captured: the map doesn't open under the menu.)
  await victim.page.evaluate(() => document.getElementById("game-canvas")!.click());
  await victim.page.waitForFunction(() => !!document.pointerLockElement);
  await sleep(200);
  await victim.page.keyboard.press("KeyM");
  await sleep(300);
  const big = await victim.page.evaluate((s) => {
    const root = document.getElementById("bigmap")!, svg = root.querySelector<SVGSVGElement>("svg");
    if (root.hidden || !svg) return null;
    const r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
    const err = Math.max(...Array.from(root.querySelectorAll(".mm-machine .mm-dot")).map((e, i) => { const b = e.getBoundingClientRect(); return Math.hypot(r.left + ((s[i]![0]! - vb.x) / vb.width) * r.width - b.left - b.width / 2, r.top + ((s[i]![1]! - vb.y) / vb.height) * r.height - b.top - b.height / 2); }));
    return { err, on: r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight, h: r.height / innerHeight };
  }, sites.objectives.map((o) => [o.stand[0], o.stand[2]]));
  await victim.page.screenshot({ path: `${OUT}/03c-big-map.png` });
  const bigMates = await victim.page.evaluate(() => {
    const svg = document.querySelector<SVGSVGElement>("#bigmap svg")!, r = svg.getBoundingClientRect(), vb = svg.viewBox.baseVal;
    return Array.from(svg.querySelectorAll<SVGGElement>(".mm-mate")).filter((g) => g.style.display !== "none").map((g) => { const b = g.getBoundingClientRect(); return [vb.x + ((b.left + b.width / 2 - r.left) / r.width) * vb.width, vb.y + ((b.top + b.height / 2 - r.top) / r.height) * vb.height]; });
  });
  const mateSpots = (await mini(victim.page))!.mates;
  check("big map: teammates' arrows stand where they are", bigMates.length === mateSpots.length && mateSpots.every((m, i) => Math.hypot(m.x - bigMates[i]![0]!, m.z - bigMates[i]![1]!) < 2), JSON.stringify(bigMates));
  await victim.page.keyboard.press("KeyM");
  await sleep(200);
  check("big map: the map key opens the whole farm with the machines at their places, and closes it", !!big && big.on && big.h > 0.6 && big.err < 2.5 && (await victim.page.isHidden("#bigmap")), JSON.stringify(big));
  // Esc closes it too, straight back to the game: no menu, and the mouse captured again.
  await victim.page.waitForFunction(() => !!document.pointerLockElement);
  await victim.page.keyboard.press("KeyM");
  await sleep(300);
  const openAgain = (await victim.page.isVisible("#bigmap")) && (await victim.page.evaluate(() => !document.pointerLockElement)); // the mouse is free, so Esc is ours
  // A real browser frees a captured mouse for the rest of the same press, so the game must wait for the release.
  await victim.page.evaluate(() => window.addEventListener("keyup", (e) => { if (e.code === "Escape" && document.pointerLockElement) document.exitPointerLock(); }, { capture: true, once: true }));
  await victim.page.keyboard.down("Escape");
  await sleep(400);
  const waited = await victim.page.evaluate(() => !document.pointerLockElement);
  await victim.page.keyboard.up("Escape");
  const recaptured = await victim.page.waitForFunction(() => !!document.pointerLockElement, undefined, { timeout: 3000 }).then(() => true, () => false);
  await sleep(300);
  const after = { map: await victim.page.isVisible("#bigmap"), menu: await victim.page.isVisible("#pause") };
  check("big map: Esc closes it and play goes on (no menu, mouse captured)", openAgain && waited && recaptured && !after.map && !after.menu, JSON.stringify({ openAgain, waited, recaptured, ...after }));
  await victim.page.evaluate(() => document.exitPointerLock());
  await sleep(300);
  // Down in the cellar the map is the underground one; up in the yard the farm. Whoever is on the other level is fainter, on both.
  {
    const cellar = FARM_MAP.underground!, room = cellar.spaces[0]!, down = [(room.minX + room.maxX) / 2, cellar.floorY, (room.minZ + room.maxZ) / 2] as const;
    const levels = async () => {
      const m = (await mini(victim.page))! as unknown as { under: boolean; mates: Array<{ x: number; z: number; other: boolean }> };
      const drawn = await victim.page.evaluate(() => Array.from(document.querySelectorAll<SVGGElement>("#minimap .mm-mate")).filter((g) => g.style.display !== "none").map((g) => Number(getComputedStyle(g).opacity)));
      return { under: m.under, faint: m.mates.map((k) => k.other), drawn };
    };
    // Starts are random, the cellar included: one bot down there, the others in the yard.
    bots.forEach((b, i) => b.room.send(ClientMessage.TestTeleport, i === 0 ? [down[0], down[1], down[2] + 1] : [-2 + i * 1.5, 0, -6]));
    await teleport(victim.page, -2, 0, -3);
    await sleep(900);
    const up = await levels();
    await victim.page.screenshot({ path: `${OUT}/03e-surface.png` });
    await teleport(victim.page, ...down);
    await sleep(900);
    const below = await levels();
    await victim.page.screenshot({ path: `${OUT}/03f-underground.png` });
    const faintAsDrawn = (l: typeof up) => l.faint.every((f, i) => (f ? l.drawn[i]! < 0.6 : l.drawn[i] === 1));
    check("minimap: underground in the cellar, the farm above; teammates on the other level stay on the map, fainter", !up.under && below.under && up.faint.filter((f) => f).length === 1 && below.faint.length === up.faint.length
      && below.faint.filter((f) => !f).length === 1 && faintAsDrawn(up) && faintAsDrawn(below), JSON.stringify({ up, below }));
  }
  // The setting swaps the minimap at once: the old one is the whole farm, still and north up.
  const setMap = (v: string) => victim.page.evaluate((v) => { const s = document.getElementById("ui-map") as HTMLSelectElement; s.value = v; s.dispatchEvent(new Event("change")); document.getElementById("pause")!.hidden = true; }, v);
  await setMap("old");
  await sleep(300);
  const old = await victim.page.evaluate(() => ({ blocks: document.querySelectorAll("#minimap .mm-building").length, painted: document.querySelectorAll("#minimap .mm-ground").length }));
  const oldState = (await mini(victim.page))!;
  await victim.page.screenshot({ path: `${OUT}/03d-old-map.png` });
  await setMap("new");
  await sleep(300);
  check("minimap: Settings switches between the old and the new map", old.blocks > 0 && old.painted === 0 && oldState.turn === 0 && oldState.visible && (await victim.page.locator("#minimap .mm-ground").count()) === 1, JSON.stringify(old));
}
check("survivor HUD: own health shown", (await healthBar(victim.page)) === `${BALANCE.survivor.maxHealth} / ${BALANCE.survivor.maxHealth}` && (await hunter.page.isHidden("#health")));
check("the hunter has a first-person club; the survivor sees the hunter's model", hs.viewModelVisible && !vs.viewModelVisible && vs.remotes[hs.sessionId]!.role === "hunter");
await hunter.page.screenshot({ path: `${OUT}/03-hunter-released.png` });

// ---------------- objectives: the browser survivor holds E at the fuse box ----------------
const fuse = sites.objectives[0]!;
await teleport(victim.page, fuse.stand[0] + 2.5, fuse.stand[1], fuse.stand[2]);
await sleep(700);
const guideText = await labelOf(victim.page, "#guide");
check("survivor guidance points at the nearest objective", /Restore the farmhouse power/.test(guideText), guideText);
await teleport(victim.page, fuse.stand[0], fuse.stand[1], fuse.stand[2]);
await sleep(700);
await lookAt(victim.page, { x: fuse.point[0], y: fuse.point[1], z: fuse.point[2] });
await victim.page.keyboard.down("KeyE");
await sleep(600);
const working = await snap(victim.page);
const actionText = await labelOf(victim.page, "#action");
const hunterView = await snap(hunter.page);
const hunterSeesBusy = hunterView.objectives[0]!.busy;
await victim.page.screenshot({ path: `${OUT}/04-survivor-working-objective.png` });
check("holding E at the fuse box works it: the ring on screen", working.me!.action === "objective" && /Repairing/.test(actionText) && working.objectives[0]!.progress > 0.05, `${actionText} ${(working.objectives[0]!.progress * 100).toFixed(0)}%`);
check("the hunter's client sees the machine is busy (flashing lamp)", hunterSeesBusy, `hunter sees ${JSON.stringify(hunterView.objectives[0])}, survivor sees ${JSON.stringify(working.objectives[0])}, survivor action ${working.me!.action}`);
// Skill checks: the arc appears; release E and press it when the needle is in the window.
let checksShown = 0, hits = 0, shot = false, arcVisible = false;
const fuseEnd = Date.now() + (T.objectiveWorkTicks / 60) * 1000 * 4 + 4000;
let lastId = -1;
while (Date.now() < fuseEnd) {
  const sn = await snap(victim.page);
  if (sn.objectives[0]!.done) break;
  const c = sn.skillCheck;
  if (c && c.id !== lastId) {
    lastId = c.id;
    checksShown++;
    await victim.page.keyboard.up("KeyE");
    // The check arrives between frames; the HUD draws it on the next one.
    arcVisible = await waitFor(async () => !(await victim.page.isHidden("#skillcheck")), 300);
    // Wait for the needle to reach the middle of the window, then press E.
    const mid = c.windowStart + c.windowSize / 2;
    for (let k = 0; k < 400; k++) {
      const n = (await snap(victim.page)).skillCheck;
      if (!n || n.id !== c.id) break;
      if (!shot && n.needle > c.windowStart - 0.1) {
        shot = true;
        await victim.page.screenshot({ path: `${OUT}/04b-survivor-skill-check.png` });
      }
      if (n.needle >= mid - 0.02) {
        await victim.page.keyboard.press("KeyE");
        break;
      }
    }
    const res = await waitFor(async () => (await snap(victim.page)).skillResult !== null, 1500);
    if (res && (await snap(victim.page)).skillResult === true) hits++;
    await victim.page.keyboard.down("KeyE");
  }
  await sleep(10);
}
const fuseDone = await waitFor(async () => (await snap(victim.page)).objectives[0]!.done, 3000);
await victim.page.keyboard.up("KeyE");
check("skill checks appear on the ring while repairing, and real key presses hit them", checksShown > 0 && arcVisible && hits > 0, `${hits}/${checksShown} hit`);
{
  // The state is in; the maps draw it on their next frame.
  await waitFor(async () => !!(await mini(victim.page))?.machines[0] && !!(await mini(hunter.page))?.machines[0], 1000);
  const [vm, hm] = [await mini(victim.page), await mini(hunter.page)];
  const litClass = await hunter.page.evaluate(() => document.querySelector("#minimap .mm-machine")!.classList.contains("done"));
  check("minimap: the repaired machine lights up for everyone, 1/5", !!vm && !!hm && vm.machines[0] === true && hm.machines[0] === true && vm.machines.slice(1).every((d) => !d) && (await pips(victim.page)) === "1/5" && (await pips(hunter.page)) === "1/5" && litClass,
    `${JSON.stringify(vm?.machines)}`);
}
check("the machine completes for everyone", fuseDone && (await snap(hunter.page)).objectives[0]!.done && (await pips(victim.page)) === "1/5");

// Bots finish four more machines: both doors open.
const [B1, B2, B3, B4] = bots as [NetBot, NetBot, NetBot, NetBot];
const botWork = async (pairs: Array<[NetBot, number]>) => {
  await Promise.all(pairs.map(([b, k]) => botTo(b, sites.objectives[k]!.stand)));
  const end = Date.now() + (T.objectiveWorkTicks / 60) * 1000 * 5 + 4000;
  while (Date.now() < end && pairs.some(([, k]) => !B1.room.state.objectives.at(k)!.done)) {
    await Promise.all(pairs.map(([b, k]) => b.tick(B1.room.state.objectives.at(k)!.done ? 0 : Button.Interact, 0, 0)));
  }
  await Promise.all(pairs.map(([b]) => b.tick(0, 0)));
};
await botWork([[B1, 1], [B2, 2]]);
const shut = !(await snap(hunter.page)).escapeOpen;
await botWork([[B1, 3], [B2, 4]]);
const powered = await waitFor(async () => (await mini(hunter.page))!.gates.every((g) => g === "powered"), 4000);
const stillShut = !(await snap(victim.page)).escapeOpen;
{
  const vm = (await mini(victim.page))!;
  check("minimap: five machines lit and the gates marked powered", vm.machines.filter((d) => d).length === 5 && (await pips(victim.page)) === "5/5" && vm.gates.every((g) => g === "powered"), `${JSON.stringify(vm.machines)} ${vm.gates}`);
}
check("three machines: gates unpowered; five of seven: gates powered but still shut", shut && powered && stillShut);
// A bot opens the first gate at its switch (progress kept if interrupted).
await botTo(B1, sites.escapes[0]!.lever.stand);
await B1.hold(Math.round((T.gateWorkTicks / 60) * 30 * 0.4));
await B1.tick(0, 0);
const partialProgress = B1.room.state.gates.at(0)!.progress;
const kept = partialProgress > 0.2 && !B1.room.state.gates.at(0)!.done;
await B1.hold((T.gateWorkTicks / 60) * 30 + 20);
const open = await waitFor(async () => (await snap(victim.page)).escapeOpen && (await snap(hunter.page)).escapeOpen, 4000);
{
  const [vm, hm] = [(await mini(victim.page))!, (await mini(hunter.page))!];
  check("minimap: the opened gate shows open on both screens, the other still powered", vm.gates[0] === "open" && hm.gates[0] === "open" && vm.gates[1] === "powered", `${vm.gates} / ${hm.gates}`);
  await victim.page.locator("#minimap").screenshot({ path: `${OUT}/05b-minimap-gate-open.png` });
}
check("a survivor opens a gate at its switch; letting go keeps the progress; the gate opens on both screens", kept && open && /Gate open/.test(await text(hunter.page, "#round-status")), `${partialProgress.toFixed(2)} kept · ${await text(hunter.page, "#round-status")}`);
const zone = sites.escapes[0]!.zone;
const zoneMid = { x: (zone.minX + zone.maxX) / 2, y: 0.8, z: (zone.minZ + zone.maxZ) / 2 };
await teleport(victim.page, zoneMid.x - 7, 0, zoneMid.z + 2);
await sleep(700);
const gateGuide = await labelOf(victim.page, "#guide");
await lookAt(victim.page, zoneMid);
await waitFor(async () => (await snap(victim.page)).gate >= 1, 4000);
await sleep(200);
await victim.page.screenshot({ path: `${OUT}/05-gate-open.png` });
check("the gate swings open and guidance points at it", (await snap(victim.page)).gate >= 1 && /gate/i.test(gateGuide), gateGuide);

// ---------------- the survivor disguises as the yard drum ----------------
const drum = FARM_MAP.props.find((p) => p.type === "drum" && p.pos[0] === -6.5)!;
await teleport(victim.page, -4.6, 0, 1.2);
await sleep(700);
await lookAt(victim.page, { x: drum.pos[0], y: 0.45, z: drum.pos[2] });
await click(victim.page);
const disguised = await waitFor(async () => (await snap(victim.page)).local!.prop === drum.id, 3000);
check("the survivor transforms into a copy of the drum", disguised);
// Move the copy 1.6 m east of the original: the two drums now stand side by side.
await setLook(victim.page, -Math.PI / 2, -0.2);
await victim.page.keyboard.down("KeyW");
await waitFor(async () => (await snap(victim.page)).local!.x > drum.pos[0] + 1.6, 3000);
await victim.page.keyboard.up("KeyW");
await sleep(800);
const copyAt = (await snap(victim.page)).local!;

// ---------------- the hunter's view: ordinary drum vs disguised survivor ----------------
await teleport(hunter.page, -5.7, 0, 6.2);
await sleep(800);
await lookAt(hunter.page, { x: (drum.pos[0] + copyAt.x) / 2, y: 0.5, z: drum.pos[2] });
await sleep(300);
await hunter.page.screenshot({ path: `${OUT}/06-hunter-view-ordinary-drum-and-disguised-survivor.png` });
const hv = await snap(hunter.page);
check("the hunter's screen shows no marker on the disguise (crosshair stays white, no label, no capsule)", hv.crosshair.state === "none" && hv.remotes[vs.sessionId]!.visible === false);

// ---------------- swing at the ordinary drum: effect, no damage ----------------
await teleport(hunter.page, drum.pos[0], 0, drum.pos[2] + 1.6);
await sleep(800);
await lookAt(hunter.page, { x: drum.pos[0], y: 0.45, z: drum.pos[2] });
await click(hunter.page);
await sleep(150);
const plain = await snap(hunter.page);
await sleep(500);
check("swinging at an ordinary prop: no health bar", (await hunter.page.locator(".hit-bar").count()) === 0);
check("swinging at an ordinary prop: impact effect, nobody hurt", plain.effectsActive > 0 && (await snap(victim.page)).me!.health === BALANCE.survivor.maxHealth);

// ---------------- swing at the disguised survivor ----------------
await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 100);
await teleport(hunter.page, copyAt.x, 0, copyAt.z + 1.6);
await sleep(800);
await lookAt(hunter.page, { x: copyAt.x, y: 0.45, z: copyAt.z });
const hunterInfo = () => hunter.page.evaluate(() => ["round-pips", "round-left", "round-status", "player-list", "notice", "prompt", "health", "guide", "guide-prison", "stun"].map((id) => { const e = document.getElementById(id)!; return `${id}:${e.hidden}:${e.textContent}:${e.getAttribute("aria-label")}`; }).join("|") + `|crosshair:${document.getElementById("crosshair")!.className}`);
const hudBefore = await hunterInfo();
const emittedBefore = (await snap(victim.page)).effectsEmitted as number;
const redEdge = victim.page.waitForFunction(() => document.getElementById("vignette")!.classList.contains("flash"), undefined, { polling: "raf", timeout: 3000 }).then(() => true, () => false);
await click(hunter.page);
await sleep(120);
// Read the ring before the screenshot: a slow screenshot can outlast the 0.8 s cooldown.
const coolVisible = !(await hunter.page.isHidden("#cooldown"));
// Against what the survivor's disguise has left, not a fixed number: the farm dog may have bitten them too.
const barShown = await waitFor(async () => {
  const width = await hunter.page.evaluate(() => {
    const b = document.querySelector<HTMLElement>(".hit-bar");
    return b && !b.hidden ? b.querySelector<HTMLElement>(".hb-fill")!.style.width : "";
  });
  return width === `${Math.round(((await snap(victim.page)).me!.propHealth / BALANCE.propHealth.medium) * 100)}%`;
}, 1500);
await hunter.page.screenshot({ path: `${OUT}/07-hunter-swing-hits-disguised-survivor.png` });
const hit = await waitFor(async () => (await snap(victim.page)).me!.propHealth === BALANCE.propHealth.medium - BALANCE.melee.damage, 2000);
await sleep(100);
await victim.page.screenshot({ path: `${OUT}/08-survivor-hurt-view.png` });
const vAfter = await snap(victim.page);
const healthText = await healthBar(victim.page);
const disguiseBar = await victim.page.getAttribute("#prop-health", "aria-valuenow");
check("the hunter's swing hits: the disguise wears", hit, `disguise ${disguiseBar}`);
check("survivor HUD shows it (disguise bar and red edge), their own health untouched", healthText === `${BALANCE.survivor.maxHealth} / ${BALANCE.survivor.maxHealth}` && disguiseBar === String(BALANCE.propHealth.medium - BALANCE.melee.damage) && (await redEdge), `${healthText}, disguise ${disguiseBar}`);
check("both screens show the impact effect", (vAfter.effectsEmitted as number) > emittedBefore, `${emittedBefore} -> ${vAfter.effectsEmitted} bursts`);
const hudAfter = await hunterInfo();
check("hunter: the target's health floats over it after a hit", barShown);
check("the health bar goes away by itself", await waitFor(async () => (await hunter.page.locator(".hit-bar").count()) === 0, 5000));
check("hunter HUD: swing cooldown shown; the rest of the HUD is unchanged by the hit", coolVisible && hudAfter === hudBefore, hudAfter === hudBefore ? "" : `${hudBefore}  ->  ${hudAfter}`);
const pushed = Math.hypot(vAfter.local!.x - copyAt.x, vAfter.local!.z - copyAt.z);
check("knockback pushes the copy away", pushed > 0.4, `${pushed.toFixed(2)} m`);

// ---------------- downed ----------------
for (let i = 0; i < 8 && (await snap(victim.page)).me!.status === "active"; i++) {
  await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 100);
  const v = (await snap(victim.page)).local!;
  await teleport(hunter.page, v.x, 0, v.z + 1.6);
  await sleep(700);
  await lookAt(hunter.page, { x: v.x, y: 0.45, z: v.z });
  await click(hunter.page);
  await sleep(600);
}
const isDown = await waitFor(async () => (await snap(victim.page)).me!.status === "downed", 3000);
await sleep(400);
const vd = await snap(victim.page);
const downBanner = await text(victim.page, "#round-status");
check("hit on, the disguise breaks and then the survivor goes down in human form, told so", isDown && vd.local!.prop === NO_PROP && downBanner === "Down", `${downBanner} prop ${vd.local!.prop}`);
const dd = (vd as { dread?: { downedVignette: boolean; audio: { downed: boolean; bpm: number } } }).dread;
check("downed: red vignette and intense music (racing heartbeat) for that survivor", !!dd && dd.downedVignette && dd.audio.downed && dd.audio.bpm > 0, JSON.stringify(dd?.audio));
await victim.page.screenshot({ path: `${OUT}/09-survivor-downed.png` });
// A bowled-over drum rolls to a stop and stands itself back up (that moves its anchor):
// wait for it to be upright and still; input is what must not move it.
for (let i = 0, still = 0, last = (await snap(victim.page)).local!; i < 60 && still < 3; i++) {
  await sleep(200);
  const now = (await snap(victim.page)).local!;
  still = Math.hypot(now.x - last.x, now.z - last.z) < 0.005 && (now as { pose?: number }).pose === 0 ? still + 1 : 0;
  last = now;
}
const before = (await snap(victim.page)).local!;
await victim.page.keyboard.down("KeyW");
await sleep(500);
await victim.page.keyboard.up("KeyW");
const after = (await snap(victim.page)).local!;
const crawled = Math.hypot(after.x - before.x, after.z - before.z);
check("a downed survivor crawls, slowly", crawled > 0.1 && crawled < BALANCE.downed.crawlSpeed * 0.5 + 0.15, `${crawled.toFixed(3)} m in 0.5 s`);
const downHealth = await text(victim.page, "#health-text");
const downFill = await victim.page.evaluate(() => parseFloat(document.getElementById("health-down")!.style.width) || 0);
check("downed: the health bar fills with red as the time to get up runs out", /^\d+$/.test(downHealth) && downFill > 0 && downFill < 100, `${downHealth} · ${downFill}%`);
const hdown = await snap(hunter.page);
const hcopies = (await hunter.page.evaluate(() => (window as any).__niddy.props().copies)) as Array<{ key: string; type: string }>;
check("the hunter sees no drum copy any more (the survivor is down in human form)", !hcopies.some((c) => c.type === "drum") && hdown.crosshair.state === "none");

// ---------------- capture: the hunter presses E next to the downed survivor ----------------
const dpos = (await snap(victim.page)).local!;
await teleport(hunter.page, dpos.x, 0, dpos.z + 1.4);
await sleep(700);
await lookAt(hunter.page, { x: dpos.x, y: 0.4, z: dpos.z });
await hunter.page.keyboard.press("KeyE");
const carried = await waitFor(async () => (await snap(victim.page)).me!.status === "carried", 2000);
await hunter.page.screenshot({ path: `${OUT}/10-hunter-picked-up.png` });
check("a single E press picks the downed survivor up", carried);
await sleep(400);
const carryBanner = await text(victim.page, "#round-status");
check("picked up: the survivor is carried on the hunter's shoulder", carried && carryBanner === "Carried", carryBanner);
// Another E press (away from a prison) puts them down: still downed, their get-up time started again.
await hunter.page.keyboard.press("KeyE");
const putDown = await waitFor(async () => (await snap(victim.page)).me!.status === "downed", 2000);
await sleep(500);
const putHealth = await text(victim.page, "#health-text");
const upIn = Number(putHealth);
check("pressing E again puts the survivor down: still downed, the time to get up restarted", putDown && upIn >= T.downedRecoverTicks / 60 - 2, putHealth);
// As a player does: look at them where they lie now, and press again if nothing came of it.
let recarried = false;
for (let i = 0; i < 3 && !recarried; i++) {
  const lies = (await snap(victim.page)).local!;
  await lookAt(hunter.page, { x: lies.x, y: 0.4, z: lies.z });
  await hunter.page.keyboard.press("KeyE");
  recarried = await waitFor(async () => (await snap(victim.page)).me!.status === "carried", 1500);
}
check("and the next press picks them up again", recarried);
await sleep(400);
// Through the root cellar, the lowest ceiling of the farm: what the carried survivor sees stays below it.
await teleport(hunter.page, -30.5, CELLAR.floorY, -6);
await sleep(900);
const under = (await snap(victim.page)).camera;
await victim.page.screenshot({ path: `${OUT}/10b-carried-in-the-cellar.png` });
await hunter.page.screenshot({ path: `${OUT}/10c-hunter-carrying.png` });
check("carried through the cellar, the survivor's view stays under its ceiling", under.y > CELLAR.floorY + 1 && under.y < CELLAR.ceilingBottom - 0.2 && under.x < CELLAR.room1.maxX && under.x > CELLAR.room1.minX, `eye at ${under.x.toFixed(1)}, ${under.y.toFixed(2)}, ${under.z.toFixed(1)}`);
// Carry them to the barn cage's lock and hold E to lock them in.
await teleport(hunter.page, ...(sites.prisons[0]!.lock.stand as [number, number, number]));
await sleep(700);
await hunter.page.keyboard.down("KeyE");
const caught = await waitFor(async () => (await snap(victim.page)).me!.status === "captured", (T.imprisonTicks / 60) * 1000 + 3000);
await hunter.page.keyboard.up("KeyE");
await sleep(800);
const vc = await snap(victim.page);
const area = (prisonAt(vc.local!.x, vc.local!.z) ?? { site: sites.prisons[0]! }).site.area;
const capBanner = await text(victim.page, "#round-status");
check("captured: sent to a prison as a person, the copy removed", caught && vc.local!.prop === NO_PROP && vc.local!.x > area.minX && vc.local!.x < area.maxX && vc.local!.z > area.minZ && vc.local!.z < area.maxZ && capBanner === "Captured", capBanner);
await victim.page.screenshot({ path: `${OUT}/11-survivor-in-cage.png` });
const hInfo2 = await figures(hunter.page);
check("hunter HUD counts the capture (no positions shown)", hInfo2 === "4/5", hInfo2);

// ---------------- rescue by a bot ----------------
await botTo(B3, (prisonAt(vc.local!.x, vc.local!.z) ?? { site: sites.prisons[0]! }).site.lock.stand);
await B3.hold((T.rescueTicks / 60) * 30 + 20);
const freed = await waitFor(async () => (await snap(victim.page)).me!.status === "active", 3000);
await sleep(500);
check("a teammate rescues them: back in play with reduced health", freed && (await healthBar(victim.page)) === `${BALANCE.rescue.health} / ${BALANCE.survivor.maxHealth}`, await healthBar(victim.page));
await victim.page.screenshot({ path: `${OUT}/12-survivor-rescued.png` });

// ---------------- escape ----------------
await teleport(victim.page, zoneMid.x, 0, zoneMid.z);
await sleep(400);
const escText = await waitFor(async () => /Escaping/.test(await labelOf(victim.page, "#action")), 2000);
const gone = await waitFor(async () => (await snap(victim.page)).me!.status === "escaped", (T.escapeTicks / 60) * 1000 + 3000);
await sleep(500);
const escBanner = await text(victim.page, "#round-status");
check("standing in the open gate's zone: the ring fills, then escaped", escText && gone && escBanner === "Escaped", escBanner);
await victim.page.screenshot({ path: `${OUT}/13-survivor-escaped-spectating.png` });
check("the hunter no longer sees the escaped survivor", (await snap(hunter.page)).remotes[vs.sessionId]!.inPlay === false);

// The bots escape too: the round ends, survivors win.
await Promise.all([B1, B2, B3, B4].map((b, i) => botTo(b, [zoneMid.x, 0, zoneMid.z], (i % 2) * 0.8 - 0.4, Math.floor(i / 2) * 0.8 - 0.4)));
await Promise.all([B1, B2, B3, B4].map(async (b) => { for (let i = 0; i < (T.escapeTicks / 60) * 30 + 30; i++) await b.tick(0, 0); }));
const ended = await waitFor(async () => (await snap(victim.page)).phase === "ended" && (await snap(hunter.page)).phase === "ended", 4000);
await sleep(500);
const vr = await snap(victim.page);
const vTitle = await text(victim.page, "#results-title"), hTitle = await text(hunter.page, "#results-title");
const rows = await victim.page.locator("#results-players li").allTextContents();
check("results screen on both: survivors win", ended && vTitle === "Survivors win" && hTitle === "Survivors win" && vr.results!.winner === "survivors", `${vTitle} / ${hTitle}`);
check("results: what became of every player, and when it goes on", vr.results!.escaped === 5 && vr.results!.captured === 0 && vr.results!.objectives === 5 && rows.length === 6 && rows.filter((r) => r.endsWith("Escaped")).length === 5 && rows.filter((r) => r.endsWith("Hunter")).length === 1 && /^Next round in \d+$/.test(await text(victim.page, "#results-foot")), rows.join(", "));
await victim.page.screenshot({ path: `${OUT}/14-results-survivor.png` });
await hunter.page.screenshot({ path: `${OUT}/15-results-hunter.png` });
const vm = vr.resultMusic, hm = (await snap(hunter.page)).resultMusic;
check("results music: the winning tune for the survivor, the losing one for the hunter", vm.outcome === "win" && vm.started && hm.outcome === "lose" && hm.started, `${JSON.stringify(vm)} / ${JSON.stringify(hm)}`);
const lobbyAgain = await waitFor(async () => (await snap(victim.page)).phase === "lobby" && (await snap(hunter.page)).phase === "lobby", (T.endedHoldTicks / 60) * 1000 + 4000);
await sleep(400);
check("back to the lobby: results closed, warm-up again", lobbyAgain && (await victim.page.isHidden("#results")) && !(await victim.page.isHidden("#lobby-panel")) && (await snap(victim.page)).me!.status === "none");
const lm = (await snap(victim.page)).resultMusic;
check("back to the lobby: the results music is over", lm.outcome === null && !lm.started, JSON.stringify(lm));

for (const b of bots) await b.room.leave(true);
await hunter.ctx.close();
await victim.ctx.close();
await browser.close();
console.log(failures === 0 ? "\nAll browser round checks passed." : `\n${failures} browser round check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
