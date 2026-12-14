/**
 * Spectating teammates after elimination, in real (headless) Chromium:
 *   npm run test:browser-spectate   (CLIENT_URL / SERVER_URL; the server must run with TEST_HOOKS=1)
 *
 * Alice (browser) and four SDK bots (a hunter and three survivors) play a fast
 * round. The hunter downs and captures Alice, a teammate rescues her, and the
 * second capture eliminates her. Then, on Alice's screen:
 *  - the spectate bar appears bottom right with the survivors still in play,
 *    the watched one highlighted, numbered;
 *  - number keys and clicking a name (with the mouse released, over the pause
 *    menu) switch who the camera follows;
 *  - a teammate who is captured drops off the list.
 * Survivors still in play never see the bar.
 */
import { chromium, type BrowserContext, type Page } from "playwright";
import { Client, type Room } from "@colyseus/sdk";
import { mkdirSync } from "node:fs";
import { BALANCE, Button, ClientMessage, FAST_TEST_TIMING, FARM_MAP, initPhysics, type NetRoomState, type Vec3 } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";
import { NetBot, prisonAt } from "./support/netBot.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const SERVER_URL = process.env.SERVER_URL ?? "ws://localhost:2567";
const OUT = process.env.OUT ?? "test-artifacts/spectate";
mkdirSync(OUT, { recursive: true });
await initPhysics();
const T = FAST_TEST_TIMING;

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor(fn: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await Promise.resolve(fn()).catch(() => false)) return true;
    await sleep(100);
  }
  return Promise.resolve(fn()).catch(() => false);
}

type Snap = { sessionId: string; phase: string; spectating: string; me: { role: string; status: string } | null; camera: { x: number; y: number; z: number } };
const snap = (p: Page) => p.evaluate(() => (window as any).__niddy.snapshot()) as Promise<Snap>;
const teleport = (p: Page, x: number, y: number, z: number) => p.evaluate(([a, b, c]) => (window as any).__niddy.teleport(a, b, c), [x, y, z]);
/** The spectate bar as drawn: hidden or not, and each entry (id, text, selected). */
const bar = (p: Page) => p.evaluate(() => {
  const nav = document.getElementById("spectate-bar")!;
  const items = Array.from(nav.querySelectorAll<HTMLButtonElement>("#spectate-list button")).map((b) => ({ id: b.dataset.id ?? "", text: b.textContent ?? "", selected: b.classList.contains("selected") }));
  const r = nav.getBoundingClientRect();
  return { visible: !nav.hidden && r.width > 0, items, right: window.innerWidth - r.right, bottom: window.innerHeight - r.bottom, width: r.width, height: r.height, vw: window.innerWidth };
});

async function botTo(b: NetBot, at: Vec3 | readonly [number, number, number]): Promise<void> {
  const seq = b.server.spawnSeq;
  b.room.send(ClientMessage.TestTeleport, [at[0], at[1], at[2]]);
  const t0 = Date.now();
  while (b.server.spawnSeq === seq && Date.now() - t0 < 3000) await b.tick(0, 0);
  await b.settle(8);
}

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
let ctx: BrowserContext | null = null;
const bots: NetBot[] = [];
try {
  ctx = await browser.newContext({ viewport: { width: 960, height: 540 }, deviceScaleFactor: 1 });
  await ctx.addInitScript("window.__name = (f) => f;");
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log("[Alice pageerror]", e.message));
  page.setDefaultTimeout(60000);
  await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip&quality=low&fast=1`);
  await page.fill("#name-input", "Alice");
  await page.click("#create-btn");
  await page.waitForSelector("#hud:not([hidden])");
  await waitFor(async () => !!(await snap(page))?.sessionId, 8000);
  const code = (await page.textContent("#room-code"))!.trim();
  const aliceId = (await snap(page)).sessionId;
  for (const n of ["Hunter", "Sam", "Kit", "Lou"]) {
    const b = new NetBot(n, (await new Client(SERVER_URL).joinById(code, { name: n })) as Room<any, NetRoomState>);
    await b.init();
    bots.push(b);
  }
  const [H, S1, S2, S3] = bots as [NetBot, NetBot, NetBot, NetBot];
  H.pickRole("hunter");
  await waitFor(() => H.room.state.players.get(H.id)?.pick === "hunter", 3000);
  await page.evaluate(() => (window as any).__niddy.pickRole("survivor"));
  await sleep(300);
  await page.evaluate(() => (window as any).__niddy.ready());
  H.setReady(true);
  for (const b of [S1, S2, S3]) b.setReady(true);
  check("(setup) the round starts with Alice as a survivor", await waitFor(async () => (await snap(page)).phase === "preparation", 10000) && (await snap(page)).me?.role === "survivor");
  check("a survivor still in play has no spectate bar", !(await bar(page)).visible);
  check("(setup) the round goes live", await waitFor(async () => (await snap(page)).phase === "active", (T.preparationTicks / 60) * 1000 + 5000));

  // Teammates spread out in the open yard; Alice next to the hunter.
  const YARD: Vec3 = [-1, 0, -6];
  await Promise.all([botTo(S1, [YARD[0] + 4, 0, YARD[2]]), botTo(S2, [YARD[0] - 4, 0, YARD[2]]), botTo(S3, [YARD[0], 0, YARD[2] + 4])]);
  const aliceSeen = () => S1.seen(aliceId)!;
  /** The hunter's view to the middle of Alice's body (from her teammate's view: the hunter isn't sent a copy's owner). */
  const aimAtAlice = () => {
    const a = aliceSeen(), e = H.eye();
    const dx = a.x - e.x, dy = a.y - e.y, dz = a.z - e.z;
    return { yaw: Math.atan2(-dx, -dz), pitch: Math.atan2(dy, Math.hypot(dx, dz)) };
  };
  /** The hunter, carrying someone, walks to the barn cage's lock and holds E to lock them in. */
  async function lockUp(): Promise<void> {
    await botTo(H, FARM_MAP.round.prisons[0]!.lock.stand);
    for (let i = 0; i < (T.imprisonTicks / 60) * 30 + 15 && H.server.carrying; i++) await H.tick(Button.Interact, 0, 0);
    await H.tick(0, 0);
  }
  /** The hunter bot downs Alice (swings from 1.6 m) and captures her. */
  async function downAndCapture(): Promise<boolean> {
    for (let i = 0; i < 8 && aliceSeen().status === "active"; i++) {
      const a = aliceSeen();
      await botTo(H, [a.x, 0, a.z + 1.6]);
      const aim = aimAtAlice();
      await H.swing(aim.yaw, aim.pitch);
      await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 120);
    }
    if (aliceSeen().status !== "downed") return false;
    const a = aliceSeen();
    await botTo(H, [a.x, 0, a.z + 1.4]);
    const aim = aimAtAlice();
    for (let i = 0; i < (T.captureTicks / 60) * 30 + 15 && aliceSeen().status === "downed"; i++) await H.tick(Button.Interact, aim.yaw, aim.pitch);
    await H.tick(0, aim.yaw);
    // Picked up: carry her to the barn cage and lock her in.
    if (!(await waitFor(() => aliceSeen().status === "carried", 3000))) return false;
    await lockUp();
    return waitFor(() => aliceSeen().status === "captured" || aliceSeen().status === "eliminated", 3000);
  }
  // The hunter can only hit disguised survivors: Alice becomes a crate (it rocks, never topples).
  const crate = FARM_MAP.props.filter((q) => q.type === "crate").sort((a, b) => Math.hypot(a.pos[0], a.pos[2]) - Math.hypot(b.pos[0], b.pos[2]))[0]!;
  async function disguiseAlice(): Promise<boolean> {
    await teleport(page, crate.pos[0] + 1.8, crate.pos[1], crate.pos[2]);
    await waitFor(() => Math.hypot(aliceSeen().x - crate.pos[0] - 1.8, aliceSeen().z - crate.pos[2]) < 0.3, 4000);
    await sleep(500);
    for (let k = 0; k < 10 && aliceSeen().prop !== crate.id; k++) {
      const c = (await snap(page)).camera;
      const dx = crate.pos[0] - c.x, dy = crate.pos[1] + 0.35 - c.y, dz = crate.pos[2] - c.z;
      await page.evaluate(([y, q]) => (window as any).__niddy.setLook(y, q), [Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))]);
      await sleep(250);
      await page.evaluate(() => (window as any).__niddy.click());
      await waitFor(() => aliceSeen().prop === crate.id, 1500);
    }
    await sleep(500);
    return aliceSeen().prop === crate.id;
  }
  check("(setup) Alice disguises as a crate", await disguiseAlice());
  check("(setup) the hunter downs and captures Alice", await downAndCapture(), aliceSeen().status);
  check("a captured survivor (waiting in the cage) has no spectate bar", !(await bar(page)).visible);
  // A teammate rescues her at the lock.
  const pr = prisonAt(aliceSeen().x, aliceSeen().z) ?? { site: FARM_MAP.round.prisons[0]! };
  await botTo(S1, pr.site.lock.stand);
  await S1.hold((T.rescueTicks / 60) * 30 + 40);
  check("(setup) a teammate rescues her", await waitFor(() => aliceSeen().status === "active", 4000), aliceSeen().status);
  await botTo(S1, [YARD[0] + 4, 0, YARD[2]]);
  // Out of the rescue protection, then the second capture is permanent.
  await sleep((BALANCE.rescue.protectionTicks / 60) * 1000 + 300);
  check("(setup) Alice disguises again", await disguiseAlice());
  const out = await downAndCapture();
  check("(setup) the second capture eliminates her; the round goes on", out && aliceSeen().status === "eliminated" && (await snap(page)).phase === "active", aliceSeen().status);
  await botTo(H, [YARD[0], 0, YARD[2] - 8]);

  // ---------------------------------------------------------------- the bar
  const shown = await waitFor(async () => { const b = await bar(page); return b.visible && b.items.length === 3; }, 4000);
  const b1 = await bar(page);
  const team = [S1, S2, S3].map((b) => b.id).sort();
  check("eliminated: the spectate bar shows the three survivors still in play (not the hunter, not herself)",
    shown && b1.items.map((i) => i.id).sort().join() === team.join() && !b1.items.some((i) => i.id === H.id || i.id === aliceId), JSON.stringify(b1.items.map((i) => i.text)));
  check("...in the bottom-right corner, laid out horizontally", b1.right < 40 && b1.bottom < 40 && b1.width > b1.height * 2, `right ${b1.right}px, bottom ${b1.bottom}px, ${b1.width}×${b1.height}`);
  check("...names and number keys shown, the watched one highlighted", b1.items.every((i, k) => i.text.startsWith(String(k + 1))) && b1.items.filter((i) => i.selected).length === 1 &&
    b1.items.find((i) => i.selected)!.id === (await snap(page)).spectating, JSON.stringify(b1.items));
  const banner = (await page.textContent("#match-banner")) ?? "";
  check("the banner says who is being watched and how to switch", /out of this round/.test(banner) && /watching/.test(banner) && /1–9/.test(banner), banner);
  await page.screenshot({ path: `${OUT}/01-spectate-bar.png` });

  /** The camera is following `bot` (within the orbit distance of its body). */
  const camNear = async (bot: NetBot) => {
    const c = (await snap(page)).camera, s = bot.server;
    return Math.hypot(c.x - s.x, c.z - s.z) < 5.5;
  };
  // Number key 2 (mouse captured or not: keys always work).
  await page.keyboard.press("Digit2");
  const second = b1.items[1]!.id;
  const k2 = await waitFor(async () => (await snap(page)).spectating === second, 2000);
  const secondBot = bots.find((b) => b.id === second)!;
  check("pressing 2 watches the second survivor; the camera follows them", k2 && await waitFor(() => camNear(secondBot), 2000) && (await bar(page)).items.find((i) => i.selected)?.id === second);
  // Click the third name (the mouse is released, so the pause menu is up underneath).
  const third = b1.items[2]!.id;
  await page.evaluate(() => { document.getElementById("pause")!.hidden = false; });
  await page.click(`#spectate-list button[data-id="${third}"]`);
  const thirdBot = bots.find((b) => b.id === third)!;
  const c3 = await waitFor(async () => (await snap(page)).spectating === third, 2000);
  check("clicking a name watches that survivor (clickable over the pause menu)", c3 && await waitFor(() => camNear(thirdBot), 2000) && (await bar(page)).items.find((i) => i.selected)?.id === third);
  await page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
  await page.screenshot({ path: `${OUT}/02-switched.png` });

  // The watched teammate is captured: they drop off the list and the camera moves to someone still in play.
  // (A crate: a small disguise would break before they go down.)
  await botTo(thirdBot, [crate.pos[0] + 1.8, crate.pos[1], crate.pos[2]]);
  const tr = await thirdBot.transform(crate.id, { force: true });
  await thirdBot.settle(20);
  const caughtBefore = `${thirdBot.server.status}${tr.ok ? " (disguised)" : ` (${tr.code})`}`;
  for (let i = 0; i < 8 && thirdBot.server.status === "active"; i++) {
    await botTo(H, [thirdBot.server.x, 0, thirdBot.server.z + 1.6]);
    const aim = H.aimAtPlayer(third);
    await H.swing(aim.yaw, aim.pitch);
    await sleep((BALANCE.melee.cooldownTicks / 60) * 1000 + 120);
  }
  await botTo(H, [thirdBot.server.x, 0, thirdBot.server.z + 1.4]);
  const aim3 = H.aimAtPlayer(third);
  for (let i = 0; i < (T.captureTicks / 60) * 30 + 15 && thirdBot.server.status === "downed"; i++) await H.tick(Button.Interact, aim3.yaw, aim3.pitch);
  await H.tick(0, 0);
  if (await waitFor(() => thirdBot.server.status === "carried", 3000)) await lockUp();
  const caged = await waitFor(() => thirdBot.server.status === "captured", 3000);
  const dropped = await waitFor(async () => { const b = await bar(page); return b.visible && b.items.length === 2 && !b.items.some((i) => i.id === third); }, 3000);
  const nowWatching = (await snap(page)).spectating;
  check("a teammate who is captured drops off the list; the view moves to someone still in play",
    caged && dropped && nowWatching !== third && [S1.id, S2.id, S3.id].includes(nowWatching), `${caughtBefore} -> ${thirdBot.server.status}, watching ${nowWatching}`);
  await page.screenshot({ path: `${OUT}/03-after-capture.png` });
  const others = [S1, S2, S3].filter((b) => b.id !== third);
  check("survivors in play never get the bar on their side (state only: they are bots), and the hunter isn't listed", !(await bar(page)).items.some((i) => i.id === H.id) && others.every((b) => b.server.status === "active"));
} finally {
  for (const b of bots) await b.room.leave(true).catch(() => {});
  await browser.close();
}
console.log(failures === 0 ? "\nAll spectate checks passed." : `\n${failures} spectate check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
