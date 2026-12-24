/**
 * Milestone 7 UI and multiplayer polish in real (headless) Chromium:
 *   npm run test:browser-ui     (CLIENT_URL / SERVER_URL; the server must run with TEST_HOOKS=1)
 *
 *  - Title screen at 1280x720, 1920x1080 and 2560x1440: the wordmark
 *    and the menu fully on screen, no server warning, no overflow; joining on
 *    its own page; How to play and Settings by keyboard alone.
 *  - A sleeping server: one spaced-out request at a time, "Waiting for the server", and Create room goes on by itself
 *    once it is up; a wrong room code says so, with a status Cloudflare passes on.
 *  - Menu music and sounds: both tracks take turns on the title screen and play on in a room until the round; every
 *    menu action sounds once; a (pretend) controller taps, unless Vibration is off.
 *  - In-room lobby panel: code, roster with ready ticks, the
 *    Ready button (real click), the countdown.
 *  - HUD in a round: key elements visible and not overlapping, at 1280x720 and
 *    2560x1440; live window resizing keeps the canvas and HUD in step.
 *  - Pause menu lists (Settings > Audio / Graphics / Controls) and Back; changing quality from the menu.
 *  - Connection: the reconnect overlay when the network drops, gone again with
 *    the same player restored when it returns.
 *  - Results: the winner and a per-player outcome list.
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
  const online = await page.isHidden("#server-status"); // it only speaks up when the server is unreachable
  const panel = await box(page, "#home-page .menu"), logo = await box(page, ".logo");
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  check(`title screen ${w}x${h}: wordmark and menu on screen at the left, no server warning, no overflow`, online && onScreen(panel, w, h) && onScreen(logo, w, h) && !overflow && !!logo && !!panel && !overlap(logo, panel) && Math.abs(logo.x - panel.x) < 4 && panel.x < w * 0.1);
  await page.screenshot({ path: `${OUT}/title-${w}x${h}.png` });
}
await page.setViewportSize({ width: 1280, height: 720 });

// ---------------------------------------------------------------- a server that is asleep (as Render's free plan does it)
{
  const HTTP = SERVER_URL.replace(/^ws/, "http");
  const c = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await c.addInitScript("window.__name = (f) => f;");
  const p = await c.newPage();
  let asked = 0, open = 0, most = 0;
  await p.route((u) => u.origin === new URL(HTTP).origin && u.pathname === "/", async (route) => {
    most = Math.max(most, ++open);
    if (++asked <= 2) {
      await sleep(100);
      await route.fulfill({ status: 429, contentType: "text/html", body: "Too Many Requests" }); // the host's page: no CORS headers
    } else await route.continue();
    open--;
  });
  await p.goto(`${CLIENT_URL}/?debug=1&quality=low`);
  await p.waitForSelector("#home-page .menu");
  await waitFor(() => p.evaluate(() => !!(window as any).__niddy), 60000);
  await p.click("#create-btn");
  const waiting = await waitFor(async () => (await p.textContent("#server-status")) === "Waiting for the server…" && !(await p.isHidden("#server-status")), 5000);
  await p.screenshot({ path: `${OUT}/title-waiting-for-server.png` });
  const entered = await waitFor(async () => !(await p.isHidden("#hud")), 20000);
  check("server asleep: the title screen waits for it, and Create room goes on by itself once it is up", waiting && entered && (await p.isHidden("#server-status")), `waiting ${waiting}, entered ${entered}`);
  check("server asleep: asked again after a refusal, never twice at once", asked === 3 && most === 1, `${asked} requests, at most ${most} at a time`);
  await c.close();
  const r = await fetch(`${HTTP}/matchmake/joinById/ZZZZZ`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  check("an unknown room is a 404, not a 52x that Cloudflare would replace", r.status === 404, `${r.status}`);
}

// ---------------------------------------------------------------- the title menu, keyboard alone
const shownPage = () => page.evaluate(() => document.querySelector<HTMLElement>("#pause .page:not([hidden])")?.dataset.page ?? "");
await page.mouse.move(1200, 60);
for (const k of ["ArrowDown", "Enter"]) await page.keyboard.press(k);
const joinPage = !(await page.isHidden("#join-page")) && (await page.isHidden("#home-page"));
await page.keyboard.type("ab");
check("Join room by keyboard: its own page, letters go to the code, Join waits for a full one", joinPage && (await page.inputValue("#code-input")) === "AB" && (await page.isDisabled("#join-btn")));
await page.keyboard.type("cde");
await page.keyboard.press("Enter");
const noRoom = await waitFor(async () => /No room with that code/.test((await page.textContent("#lobby-error")) ?? ""), 5000);
check("a wrong room code says so", noRoom, (await page.textContent("#lobby-error")) ?? "");
await page.keyboard.press("Escape");
check("Esc goes back to the main list, on Join room", !(await page.isHidden("#home-page")) && (await page.evaluate(() => document.querySelector(".nav-focus")?.id)) === "join-open");
for (const k of ["ArrowDown", "Enter", "Enter"]) await page.keyboard.press(k);
const slide1 = await page.textContent("#tut-heading");
await page.keyboard.press("ArrowRight");
const slide2 = await page.textContent("#tut-heading");
await page.keyboard.press("Escape");
const rolesAgain = !(await page.isHidden("#tut-roles"));
await page.keyboard.press("Escape");
check("How to play by keyboard: pick a role, turn the page, Esc back to the roles and out", !!slide1 && !!slide2 && slide1 !== slide2 && rolesAgain && (await page.isHidden("#tutorial")), `${slide1} / ${slide2}`);
for (const k of ["ArrowDown", "Enter", "Enter", "Enter"]) await page.keyboard.press(k);
const deep = await shownPage();
const trail: string[] = [];
for (let i = 0; i < 2; i++) { await page.keyboard.press("Escape"); trail.push(await shownPage()); }
await page.keyboard.press("Escape");
check("Settings by keyboard: Controls > Keyboard, Esc goes up one list at a time and out", deep === "keyboard" && trail.join() === "controls,settings" && (await page.isHidden("#pause")), `${deep}, ${trail}`);

// ---------------------------------------------------------------- menu music, sounds and taps
type MenuAudioDbg = { unlocked: boolean; track: number; time: number; playing: boolean; level: number; played: Record<"move" | "select" | "back" | "change", number>; master: number };
const menuAudio = () => page.evaluate(() => (window as any).__niddy.menuAudio()) as Promise<MenuAudioDbg>;
/** What a menu action played, e.g. "move 1". */
const heard = async (act: () => Promise<unknown>): Promise<string> => {
  await sleep(300);
  const a = (await menuAudio()).played;
  await act();
  await sleep(150);
  const b = (await menuAudio()).played;
  return (Object.keys(b) as Array<keyof typeof b>).filter((k) => b[k] !== a[k]).map((k) => `${k} ${b[k] - a[k]}`).join(", ") || "nothing";
};
const musicOn = await waitFor(async () => { const m = await menuAudio(); return m.unlocked && m.playing && m.level === 1 && m.time > 0.5; }, 8000);
const first = await menuAudio();
await page.evaluate(() => (window as any).__niddy.menuMusicSkip(2.5));
const nextTrack = await waitFor(async () => { const m = await menuAudio(); return m.track !== first.track && m.playing && m.level === 1; }, 8000);
const second = await menuAudio();
await page.evaluate(() => (window as any).__niddy.menuMusicSkip(2.5));
const firstAgain = await waitFor(async () => { const m = await menuAudio(); return m.track === first.track && m.playing && m.level === 1 && m.time < 10; }, 8000);
check("title music: starts once the player has pressed something, and the two tracks take turns", musicOn && nextTrack && firstAgain, `track ${first.track}, ${second.track}, back to the first ${firstAgain}`);

const key = (k: string) => heard(() => page.keyboard.press(k));
await page.keyboard.press("ArrowUp"); // wherever the highlight is: from here on it is on the list
const byKey = [await key("ArrowDown"), await key("Escape")];
const hover = [await heard(() => page.hover("#join-open")), await heard(() => page.mouse.move(1200, 60))];
const byMouse = [await heard(() => page.click("#join-open")), await heard(() => page.click("#join-back"))];
check("menu sounds: one for a move, a choice and going back; none where nothing happens", byKey.join() === "move 1,nothing" && hover.join() === "move 1,nothing" && /select 1/.test(byMouse[0]!) && /back 1/.test(byMouse[1]!),
  `keys ${byKey}; hover ${hover}; clicks ${byMouse}`);

// A pretend controller that writes down its rumbles.
await page.evaluate(() => {
  const w = window as any;
  w.__taps = [];
  w.__held = [];
  w.__padOn = true;
  const actuator = { playEffect: (_: string, p: any) => { w.__taps.push(p); return Promise.resolve("complete"); } };
  navigator.getGamepads = () => (w.__padOn ? [{ id: "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)", index: 0, connected: true, mapping: "standard", timestamp: performance.now(), axes: [0, 0, 0, 0],
    buttons: Array.from({ length: 17 }, (_, i) => ({ pressed: w.__held.includes(i), touched: false, value: w.__held.includes(i) ? 1 : 0 })), vibrationActuator: actuator }] : []) as any;
});
const press = async (button: number) => {
  await page.evaluate((b) => { (window as any).__held = [b]; }, button);
  await sleep(120);
  await page.evaluate(() => { (window as any).__held = []; });
  await sleep(120);
};
const taps = async (act: () => Promise<unknown>) => {
  await page.evaluate(() => { (window as any).__taps = []; });
  const sound = await heard(act);
  return { sound, taps: (await page.evaluate(() => (window as any).__taps)) as Array<{ duration: number; strongMagnitude: number; weakMagnitude: number }> };
};
const [A, B, DOWN] = [0, 1, 13];
await page.evaluate(() => (document.querySelector("#join-open") as HTMLElement).dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })));
const padSelect = await taps(() => press(A)), padBack = await taps(() => press(B)), padNowhere = await taps(() => press(B)), padMove = await taps(() => press(DOWN));
const light = [padSelect, padBack, padMove].every((p) => p.taps.length === 1 && p.taps[0]!.strongMagnitude === 0 && p.taps[0]!.weakMagnitude <= 0.3 && p.taps[0]!.duration <= 40);
check("controller: one light tap with the sound of a choice, going back and a move; none where nothing happens", light && padSelect.sound === "select 1" && padBack.sound === "back 1" && padMove.sound === "move 1" && padNowhere.sound === "nothing" && padNowhere.taps.length === 0,
  JSON.stringify([padSelect, padBack, padNowhere, padMove].map((p) => [p.sound, p.taps.length])));
const elsewhere = await page.evaluate(() => (document.querySelector("#join-open")!.classList.contains("nav-focus") ? "#create-btn" : "#join-open"));
const mouseTap = await taps(() => page.hover(elsewhere));
check("the mouse never taps the controller", mouseTap.sound === "move 1" && mouseTap.taps.length === 0, `${mouseTap.sound}, ${mouseTap.taps.length} taps`);
const vibration = (on: boolean) => page.evaluate((v) => {
  const box = document.querySelector<HTMLInputElement>("#pad-rumble")!;
  box.checked = v;
  box.dispatchEvent(new Event("change", { bubbles: true }));
}, on);
await vibration(false);
const still = await taps(() => press(DOWN));
await vibration(true);
check("Vibration off: the sound stays, the tap doesn't", still.sound === "move 1" && still.taps.length === 0, `${still.sound}, ${still.taps.length} taps`);
await page.evaluate(() => { (window as any).__padOn = false; });

// Settings > Audio: a slider's step, and mute.
await page.click("#settings-title");
await page.click('#pause .page:not([hidden]) [data-go="audio"]');
const slider = await heard(async () => { await page.focus("#vol-effects"); await page.evaluate(() => { const s = document.querySelector<HTMLInputElement>("#vol-effects")!; s.value = String(Number(s.value) - 5); s.dispatchEvent(new Event("input", { bubbles: true })); }); });
await page.click("#mute-btn");
const muted = await waitFor(async () => (await menuAudio()).master < 0.001, 2000);
await page.click("#mute-btn");
const unmuted = await waitFor(async () => (await menuAudio()).master > 0.05, 2000);
check("Settings: a slider sounds, mute silences the menu, unmuting brings it back", slider === "change 1" && muted && unmuted, `${slider}, muted ${muted}, unmuted ${unmuted}`);
for (let i = 0; i < 2; i++) await page.keyboard.press("Escape");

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
const inRoom = await menuAudio();
await sleep(1500);
const later = await menuAudio();
const roomBed = (await snap(page)).dread.audio.musicGain;
check("menu music: plays on in the room, alone (the in-game music waits for the round)", inRoom.playing && later.playing && later.level === 1 && later.time !== inRoom.time && roomBed < 0.0005, `level ${later.level}, in-game music ${roomBed.toFixed(4)}`);
await page.keyboard.press("KeyN");
const keyMuted = await waitFor(async () => (await menuAudio()).master < 0.001, 2000);
await page.keyboard.press("KeyN");
check("the mute key in the room silences the menu music and brings it back", keyMuted && (await waitFor(async () => (await menuAudio()).master > 0.05, 2000)));
type LineupDbg = { shown: boolean; slots: Array<{ id: string; kind: string; x: number; tag: string; tagVisible: boolean }> };
const lineup = () => page.evaluate(() => (window as any).__niddy.lineup()) as Promise<LineupDbg>;
// An invite link opens Join room with the code filled in.
const guest = await ctx.newPage();
await guest.goto(`${CLIENT_URL}/?room=${code}&quality=low`);
const invited = await waitFor(async () => !(await guest.isHidden("#join-page")) && !(await guest.isDisabled("#join-btn")), 5000);
check("an invite link opens Join room, code filled in, ready to join", invited && (await guest.inputValue("#code-input")) === code);
await guest.close();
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
// Roles: Bot1 holds the Hunter slot; the host hasn't picked yet.
const roleUi = await waitFor(async () => /^Bot1$/.test((await page.textContent("#lp-hunter-meta")) ?? ""), 3000);
const enter0 = { text: (await page.textContent("#ln-enter")) ?? "", disabled: await page.isDisabled("#ln-enter") };
check("roles: the Hunter slot shows who holds it; entering the farm waits for a pick",
  roleUi && enter0.disabled, enter0.text);
await page.click("#lp-pick-hunter"); // taken: the server refuses
const takenNotice = await waitFor(async () => !(await page.isHidden("#notice")) && /Hunter is taken/.test((await page.textContent("#notice")) ?? ""), 3000);
check("clicking the taken Hunter role: a clear notice over the lineup, no change", takenNotice && (await page.getAttribute("#lp-pick-hunter", "aria-pressed")) === "false");
await page.click("#lp-pick-survivor");
const pickedUi = await waitFor(async () => (await page.getAttribute("#lp-pick-survivor", "aria-pressed")) === "true" && !(await page.isDisabled("#ln-enter")), 3000);
check("picking Survivor: selected, 'Warm up' enabled, focus not left on the button", pickedUi && /Warm up/.test((await page.textContent("#ln-enter")) ?? "")
  && (await page.evaluate(() => !(document.activeElement instanceof HTMLButtonElement))));
await page.screenshot({ path: `${OUT}/lobby-roles.png` });
{
  // Your name under the room code: Enter keeps a new one (and doesn't leave for the farm), Esc drops it; typing picks no role.
  const seen = () => bots[0]!.room.state.players.get(myId)?.name;
  const myId = (await lineup()).slots.find((q) => q.tag.includes("Host"))!.id;
  const field = page.locator("#ln-name");
  const had = await field.inputValue();
  await field.click();
  await field.fill("Mo 12");
  await page.screenshot({ path: `${OUT}/lineup-name.png` });
  await page.keyboard.press("Enter");
  const changed = await waitFor(async () => seen() === "Mo 12" && (await lineup()).slots.some((q) => q.tag.includes("Mo 12")), 3000);
  await field.click();
  await page.keyboard.type("zz");
  await page.keyboard.press("Escape");
  await sleep(300);
  const dropped = seen() === "Mo 12" && (await field.inputValue()) === "Mo 12" && (await page.isHidden("#pause"));
  const kept = await page.evaluate(() => localStorage.getItem("niddynight.name"));
  const stillHere = (await lineup()).shown && (await page.getAttribute("#lp-pick-survivor", "aria-pressed")) === "true";
  await field.click();
  await field.fill("Host");
  await page.keyboard.press("Enter");
  const back = await waitFor(async () => seen() === "Host", 3000);
  check("lineup: your name can be changed, for everyone and for next time; Esc drops the change", had === "Host" && changed && dropped && kept === "Mo 12" && stillHere && back, JSON.stringify({ had, changed, dropped, kept, stillHere, back }));
}
// ---- stage 2: the farm warm-up
await page.click("#ln-enter");
const onFarm = await waitFor(async () => !(await lineup()).shown && !(await page.isHidden("#lobby-panel")) && (await page.locator("#lp-roster li").count()) === 4, 4000);
const locked = await page.evaluate(() => !!document.pointerLockElement);
const lpCode = (await page.textContent("#lp-code"))?.trim();
const names0 = await page.locator("#lp-roster li").allTextContents();
check("Enter the farm: fade to the warm-up, mouse captured, no menu; lobby panel with the code and everyone",
  onFarm && locked && (await page.isHidden("#lineup")) && (await page.isHidden("#pause")) && lpCode === code
  && [...names0].sort().join() === "Bot1,Bot2,Bot3,Host", `${lpCode} · ${names0.join(",")}`);
await page.screenshot({ path: `${OUT}/lobby-panel.png` });
// Esc on the farm: the usual menu; its Room list has "Change role".
await page.evaluate(() => document.exitPointerLock());
const menu = await waitFor(async () => !(await page.isHidden("#pause")) && !(await page.isHidden("#room-btn")), 2000);
await page.click("#room-btn");
check("on the farm, a free mouse shows the menu; Room has 'Change role'", menu && !(await page.isHidden("#lineup-btn")));
await page.click("#lineup-btn");
const backInLineup = await waitFor(async () => (await lineup()).shown && (await page.isHidden("#pause")), 3000);
check("Change role: the lineup again, menu closed", backInLineup);
await page.keyboard.press("Enter"); // the lineup's Enter: back to the farm
const again = await waitFor(async () => !(await lineup()).shown && !(await page.isHidden("#lobby-panel")), 3000);
check("Enter in the lineup goes to the farm", again);
{
  // The menu by keyboard: Esc opens and closes it, it owns the keys while open, Enter presses Resume (and doesn't ready).
  const isLocked = () => page.evaluate(() => !!document.pointerLockElement);
  const menuUp = () => page.isVisible("#pause");
  const spot = async () => { const l = (await page.evaluate(() => (window as any).__niddy.snapshot())).local; return [l.x, l.z] as [number, number]; };
  const yaw = () => page.evaluate(() => (window as any).__niddy.pad().yaw as number);
  await waitFor(isLocked, 3000);
  await page.keyboard.press("Escape");
  const opened = await waitFor(menuUp, 2000);
  await sleep(400);
  const from = await spot();
  await page.keyboard.down("KeyW"); await sleep(500); await page.keyboard.up("KeyW");
  const to = await spot();
  const still = Math.hypot(to[0] - from[0], to[1] - from[1]) < 0.05;
  await page.keyboard.press("Escape");
  const closed = await waitFor(async () => !(await menuUp()) && (await isLocked()), 3000);
  await page.keyboard.press("Escape"); await waitFor(menuUp, 2000); await sleep(300);
  await page.keyboard.press("Enter");
  const resumed = await waitFor(async () => !(await menuUp()) && (await isLocked()), 3000);
  const unready = (await page.getAttribute("#lp-ready", "aria-pressed")) !== "true";
  check("Esc opens the menu and closes it again; keys don't move you under it; Enter presses Resume, not Ready", opened && still && closed && resumed && unready, JSON.stringify({ opened, still, closed, resumed, unready }));
  // The browser refuses the mouse for a moment after its own Esc: play goes on, the mouse turns the view, a key captures it.
  await page.keyboard.press("Escape"); await waitFor(menuUp, 2000); await sleep(300);
  await page.evaluate(() => { const c = document.getElementById("game-canvas")!; c.requestPointerLock = () => Promise.reject(new Error("refused")); });
  await page.keyboard.press("Escape");
  const shut = await waitFor(async () => !(await menuUp()), 1000);
  const y0 = await yaw();
  await page.mouse.move(300, 300); await page.mouse.move(500, 300, { steps: 5 });
  const looks = Math.abs((await yaw()) - y0) > 0.05;
  await sleep(2000);
  await page.evaluate(() => { delete (document.getElementById("game-canvas") as any).requestPointerLock; });
  const waiting = !(await isLocked()) && !(await menuUp());
  await page.keyboard.press("KeyA");
  const captured = await waitFor(isLocked, 2000);
  check("closing the menu while the browser refuses the mouse: back in play, the view turns, the next key captures it", shut && looks && waiting && captured, JSON.stringify({ shut, looks, waiting, captured }));
}
await page.evaluate(() => { document.exitPointerLock(); });
await sleep(200);
await page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
await page.click("#lp-ready"); // the real button
const meReady = await waitFor(async () => (await page.getAttribute("#lp-ready", "aria-pressed")) === "true" && (await page.locator("#lp-roster .is-ready").count()) === 1, 3000);
check("the Ready button readies you (button and roster tick update)", meReady);
bots.forEach((b) => b.setReady(true));
const countdown = await waitFor(async () => !(await page.isHidden("#lp-countdown")) && /^\d$/.test(((await page.textContent("#lp-countdown")) ?? "").trim()), 4000);
await page.screenshot({ path: `${OUT}/lobby-countdown.png` });
check("all ready: a big countdown in the lobby panel", countdown);
const live = await waitFor(async () => (await snap(page))?.phase === "active", 15000);
const handover = await waitFor(async () => !(await menuAudio()).playing && (await snap(page)).dread.audio.musicGain > 0.001, 6000);
check("the round starts: the menu music leaves and the in-game music comes in", handover);
await sleep(500);
check("the round starts: the lobby panel goes away", live && (await page.isHidden("#lobby-panel")));

// ---------------------------------------------------------------- HUD layout at two sizes, live resizing
let go = true;
const idle = Promise.all(bots.map(async (b) => { while (go) await b.tick(0, 0); }));
for (const [w, h] of [[1280, 720], [2560, 1440]] as const) {
  await page.setViewportSize({ width: w, height: h });
  await sleep(500);
  const ids = ["#round-info", "#minimap", "#mic-state", "#health"];
  const boxes = await Promise.all(ids.map(async (id) => ({ id, b: (await page.isHidden(id)) ? null : await box(page, id) })));
  const shown = boxes.filter((x) => x.b);
  const clashes: string[] = [];
  for (let i = 0; i < shown.length; i++) for (let j = i + 1; j < shown.length; j++) if (overlap(shown[i]!.b!, shown[j]!.b!)) clashes.push(`${shown[i]!.id}/${shown[j]!.id}`);
  const canvas = await page.evaluate(() => { const c = document.getElementById("game-canvas") as HTMLCanvasElement; return [c.clientWidth, c.clientHeight]; });
  check(`HUD ${w}x${h}: clock, map, microphone and health on screen and not overlapping; canvas fills the window`,
    shown.length === ids.length && shown.every((x) => onScreen(x.b, w, h)) && clashes.length === 0 && canvas[0] === w && canvas[1] === h, clashes.join(", ") || `${shown.length} elements`);
  await page.screenshot({ path: `${OUT}/hud-${w}x${h}.png` });
}
await page.setViewportSize({ width: 1280, height: 720 });

// ---------------------------------------------------------------- pause menu lists, graphics from the menu
await page.evaluate(() => { document.getElementById("pause")!.hidden = false; });
await page.click('#pause [data-page="pause"] [data-go="settings"]');
await page.click('#pause [data-go="audio"]');
const audioPage = !(await page.isHidden("#vol-ambient")) && (await shownPage()) === "audio";
await page.screenshot({ path: `${OUT}/pause-audio.png` });
await page.click("#settings-back");
await page.click('#pause [data-go="graphics"]');
await page.click('#quality [data-value="high"]');
await sleep(400);
const q = await page.evaluate(() => (window as any).__niddy.quality());
await page.screenshot({ path: `${OUT}/pause-graphics.png` });
await page.click("#settings-back");
await page.click('#pause [data-go="controls"]');
check("pause menu: Settings > Audio, Graphics, Controls and back; quality changes from the menu, live", audioPage && q.level === "high" && q.post === "bloom" && (await shownPage()) === "controls");
await page.keyboard.press("Escape");
await page.keyboard.press("Escape");
await page.click("#htp-pause");
const htpRoles = !(await page.isHidden("#tutorial")) && !(await page.isHidden("#tut-roles"));
await page.click('#tut-roles [data-role="hunter"]');
const htpSlide = !(await page.isHidden("#tut-slide"));
await page.screenshot({ path: `${OUT}/pause-how-to-play.png` });
await page.keyboard.press("Escape");
await page.keyboard.press("Escape");
check("pause menu: How to play opens its slides mid-round; Esc goes back to the roles, then to the menu on How to play",
  htpRoles && htpSlide && (await page.isHidden("#tutorial")) && (await shownPage()) === "pause" && (await page.locator("#htp-pause.nav-focus").count()) === 1);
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
check("results: the winner, why, and each player's outcome", ended && /Survivors win/.test(title ?? "") && rows >= 3 && /hunter left/i.test((await page.textContent("#results-reason")) ?? ""), `${title}, ${rows} rows`);

check("no page errors", errors.length === 0, errors.join(" | "));
for (const b of bots.slice(1)) await b.room.leave(true);
await browser.close();
console.log(failures === 0 ? "\nAll UI checks passed." : `\n${failures} UI check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
