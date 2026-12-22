/**
 * Prop transformation end to end in real (headless) Chromium: rendering,
 * camera, crosshair and multi-client visuals.
 *   npm run dev:server && npm run dev:client
 *   npm run test:browser-props        (CLIENT_URL=http://localhost:5173 by default)
 *
 * Three players (separate browser contexts). Movement uses real keyboard
 * events; the left click goes through the client's debug hook because
 * headless Chromium does not grant pointer lock (the hook queues exactly the
 * same click as the mousedown handler). Screenshots go to test-artifacts/m3/.
 *
 * What only a browser can show, and is therefore checked here:
 *  - crosshair: white dot / amber ring / slashed red ring;
 *  - the transformed player's capsule, visor and name label are not drawn;
 *  - exactly one copy appears, drawn with the original's own geometry and
 *    material, and disappears again on return; the original never changes
 *    (pixel-identical before and during the transformation);
 *  - the third-person camera, and smooth glides into and out of it;
 *  - prop tipping when jumping (small, medium, large), smooth and seen
 *    identically by another player; screenshots of each.
 * Needs a server started with TEST_HOOKS=1 (teleport for quick scene setup).
 */
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { mkdirSync } from "node:fs";
import { FARM_MAP, NO_PROP, PROP_RULES, collisionFingerprint, formSpec, propType } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const OUT = process.env.OUT ?? "test-artifacts/m4";
mkdirSync(OUT, { recursive: true });
const W = 960, H = 540;

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** The client's form-change camera glide (GameSession CAMERA_BLEND_S): a smoothstep over this long. */
const CAMERA_GLIDE_S = 0.45;
/**
 * Fastest the camera may move during a glide of `total` metres: twice the smoothstep's peak
 * (1.5 × distance / duration), with a 0.5 m floor for short glides. A snap of a third of the
 * glide in one 16 ms frame is ~10× over this.
 */
const glideSpeedLimit = (total: number) => (2 * 1.5 * Math.max(total, 0.5)) / CAMERA_GLIDE_S;
type Vec = { x: number; y: number; z: number };
type Snap = {
  sessionId: string;
  local: (Vec & { prop: number; grounded: boolean; corrections: number; heading: number }) | null;
  camera: Vec;
  yaw: number;
  crosshair: { state: string; prop: number };
  remotes: Record<string, Vec & { visible: boolean; prop: number; labelVisible: boolean }>;
};
const snap = (p: Page) => p.evaluate(() => (window as any).__niddy.snapshot()) as Promise<Snap>;
type Copy = { key: string; type: string; geometry: number; x: number; y: number; z: number; yaw: number; flip: number };
const props = (p: Page) => p.evaluate(() => (window as any).__niddy.props()) as Promise<{ instanceCount: number; poses: Array<{ id: number; x: number; y: number; z: number; yaw: number }>; copies: Copy[]; originalGeometry: number[] }>;
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const setLook = (p: Page, yaw: number, pitch = 0) => p.evaluate(([y, pt]) => (window as any).__niddy.setLook(y, pt), [yaw, pitch]);
async function waitFor(fn: () => Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn().catch(() => false)) return true;
    await sleep(60);
  }
  return fn().catch(() => false);
}

interface Player { name: string; ctx: BrowserContext; page: Page; id: string }
async function openPlayer(browser: Browser, name: string): Promise<Player> {
  const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  await ctx.addInitScript("window.__name = (f) => f;");
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name} pageerror]`, e.message));
  page.on("console", (m) => { if (m.type() === "error") console.log(`[${name} console.error]`, m.text()); });
  page.setDefaultTimeout(60000);
  await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip`);
  await page.fill("#name-input", name);
  return { name, ctx, page, id: "" };
}
async function enter(p: Player) {
  await p.page.waitForSelector("#hud:not([hidden])", { timeout: 60000 });
  await waitFor(async () => (await snap(p.page))?.local != null, 8000);
  p.id = (await snap(p.page)).sessionId;
  // The pause overlay only matters for a real mouse; hide it so screenshots show the game.
  await p.page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
}
/** Holds W and steers toward (x, z) using the real keyboard; returns the final distance. */
async function walkTo(p: Player, x: number, z: number): Promise<number> {
  await p.page.keyboard.down("KeyW");
  let d = Infinity;
  for (let i = 0; i < 500; i++) {
    const s = (await snap(p.page)).local!;
    d = Math.hypot(x - s.x, z - s.z);
    if (d < 0.35) break;
    await setLook(p.page, Math.atan2(-(x - s.x), -(z - s.z)));
    await sleep(25);
  }
  await p.page.keyboard.up("KeyW");
  await sleep(500);
  return d;
}
/** Points the camera at a world position (from the current camera position). */
async function lookAt(p: Player, t: Vec, yawOffset = 0) {
  const c = (await snap(p.page)).camera;
  const dx = t.x - c.x, dy = t.y - c.y, dz = t.z - c.z;
  await setLook(p.page, Math.atan2(-dx, -dz) + yawOffset, Math.atan2(dy, Math.hypot(dx, dz)));
  await sleep(150);
  // ...and at least one whole game frame with the new view (the crosshair is updated per frame;
  // on a busy GPU 150 ms can pass without one).
  await framesRendered(p.page, 2);
}
/** Resolves after `n` animation frames have been rendered on the page. */
const framesRendered = (p: Page, n: number) => p.evaluate((k) => new Promise<void>((resolve) => {
  let left = k;
  const f = () => { if (--left <= 0) resolve(); else requestAnimationFrame(f); };
  requestAnimationFrame(f);
}), n);
/**
 * The crosshair's look (dot colour, ring colour or "none", slash) once its CSS transitions (up to
 * 120 ms) have finished. Reading it right after
 * the state changes can catch the fade halfway when the browser delivers frames late. `settled` is
 * false if the transition is still running after 1 s, which would itself be a bug.
 */
const crosshairColor = (p: Page) => p.evaluate(async () => {
  const el = document.getElementById("crosshair")!;
  const done = Promise.all(el.getAnimations({ subtree: true }).map((a) => a.finished)).then(() => true);
  const settled = await Promise.race([done, new Promise<boolean>((r) => setTimeout(() => r(false), 1000))]);
  const ring = getComputedStyle(el, "::before"), slash = getComputedStyle(el, "::after");
  return { color: `dot ${getComputedStyle(el).backgroundColor}, ring ${ring.opacity === "1" ? ring.borderTopColor : "none"}, slash ${slash.opacity === "1"}`, settled };
});
async function region(p: Page, cx: number, cy: number, size: number) {
  const x = Math.round(cx - size / 2), y = Math.round(cy - size / 2);
  return { x, y, size, px: (await p.evaluate(([a, b, c]) => (window as any).__niddy.readPixels(a, b, c, c), [x, y, size])) as number[] };
}
function diff(a: number[], b: number[], size = 0): { changed: number; maxDelta: number; where: string } {
  let changed = 0, maxDelta = 0;
  const where: string[] = [];
  for (let i = 0; i < a.length; i += 4) {
    const d = Math.max(Math.abs(a[i]! - b[i]!), Math.abs(a[i + 1]! - b[i + 1]!), Math.abs(a[i + 2]! - b[i + 2]!));
    maxDelta = Math.max(maxDelta, d);
    if (d > 3) {
      changed++;
      // readPixels rows are bottom-up.
      if (size && where.length < 40) where.push(`${(i / 4) % size},${size - 1 - Math.floor(i / 4 / size)}:${a.slice(i, i + 3).join("/")}->${b.slice(i, i + 3).join("/")}`);
    }
  }
  return { changed, maxDelta, where: where.join(" ") };
}

async function main() {
  const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
  const alice = await openPlayer(browser, "Alice");
  await alice.page.click("#create-btn");
  await enter(alice);
  const code = (await alice.page.textContent("#room-code"))!.trim();
  const others: Player[] = [];
  for (const name of ["Bob", "Cara"]) {
    const p = await openPlayer(browser, name);
    await p.page.click("#join-open");
    await p.page.fill("#code-input", code);
    await p.page.click("#join-btn");
    await enter(p);
    others.push(p);
  }
  const [bob, cara] = others as [Player, Player];
  check("three players in the room", (await alice.page.textContent("#player-count")) === "3");
  const fpNode = collisionFingerprint(FARM_MAP, (t) => propType(t).collision);
  const fpBrowser = await alice.page.evaluate(() => (window as any).__niddy.collisionFingerprint());
  check("browser and server build bit-identical collision data", fpNode === fpBrowser, `node ${fpNode}, browser ${fpBrowser}`);

  // The yard drum by the farmhouse.
  const drum = FARM_MAP.props.find((p) => p.type === "drum" && p.pos[0] === -6.5)!;
  const dType = propType("drum");
  const drumCentre = { x: drum.pos[0], y: drum.pos[1] + dType.collision.height / 2, z: drum.pos[2] };

  // Bob watches the drum from the yard, drum off-centre (away from his crosshair).
  await walkTo(bob, -2.6, 6.2);
  await lookAt(bob, drumCentre, 0.22);
  check("every prop instance is drawn exactly once (batch of 54)", (await props(bob.page)).instanceCount === FARM_MAP.props.length);
  const onScreen = (await bob.page.evaluate(([x, y, z]) => (window as any).__niddy.project(x, y, z), [drumCentre.x, drumCentre.y, drumCentre.z])) as { x: number; y: number };
  const CROP = 110;
  // Identical view for both captures, and no rain streaks moving between them (weather is unrelated to the copy).
  await bob.page.evaluate(() => { (window as any).__niddy.freezeCamera(true); (window as any).__niddy.setRain(false); });
  await sleep(300);
  const before = await region(bob.page, onScreen.x, onScreen.y, CROP);
  const cropClip = { x: before.x - 45, y: before.y - 45, width: CROP + 90, height: CROP + 90 };
  await bob.page.screenshot({ path: `${OUT}/03-bob-view-ordinary-drum.png` });
  await bob.page.screenshot({ path: `${OUT}/06a-drum-crop-before.png`, clip: cropClip });

  // ---------------- crosshair ----------------
  await walkTo(alice, -4.6, 1.2);
  await setLook(alice.page, 0, 0.6); // sky
  await sleep(200);
  const white = (await snap(alice.page)).crosshair.state;
  const white_ = await crosshairColor(alice.page);
  const whiteColor = white_.settled ? white_.color : `${white_.color} (transition still running after 1 s)`;
  await alice.page.screenshot({ path: `${OUT}/01-crosshair-white.png` });
  await lookAt(alice, drumCentre);
  const ring = await snap(alice.page);
  const ring_ = await crosshairColor(alice.page);
  const ringColor = ring_.settled ? ring_.color : `${ring_.color} (transition still running after 1 s)`;
  await alice.page.screenshot({ path: `${OUT}/02-crosshair-ring-on-drum.png` });
  check("crosshair is a white dot with no prop under it", white === "none" && white_.settled && /^dot rgb\(255, 255, 255\), ring none, slash false$/.test(whiteColor), `${white}, ${whiteColor}`);
  check("crosshair opens into an amber ring on a valid prop", ring.crosshair.state === "target" && ring.crosshair.prop === drum.id && ring_.settled && /ring rgb\(244, 166, 64\), slash false$/.test(ringColor), `${JSON.stringify(ring.crosshair)}, ${ringColor}`);
  // Beyond range it is not a target.
  const farTire = FARM_MAP.props.find((p) => p.type === "tire" && p.pos[0] === -9.5)!;
  await lookAt(alice, { x: farTire.pos[0], y: 0.17, z: farTire.pos[2] });
  const farState = (await snap(alice.page)).crosshair.state;
  const farDist = Math.hypot(farTire.pos[0] - (-4.6), farTire.pos[2] - 1.2);
  check("a prop beyond the transformation range does not light the crosshair", farState === "none", `${farDist.toFixed(1)} m (range ${PROP_RULES.transformRange} m)`);

  // ---------------- transform ----------------
  await lookAt(alice, drumCentre);
  const camBefore = (await snap(alice.page)).camera;
  // Record Alice's camera every frame through the transition.
  // Each sample carries its frame's rAF timestamp: the game advances the glide by that same frame
  // time, so smoothness is judged as speed (step / frame time), not as distance per frame. A frame
  // the browser delivers late (a busy GPU) is a longer step of the same smooth motion; a real jump
  // is a large step in a normal-length frame, which shows as a speed far above the glide's.
  const traceCamera = () => alice.page.evaluate(() => new Promise<Array<[number, number, number, number]>>((resolve) => {
    const out: Array<[number, number, number, number]> = [];
    let t0 = -1;
    const f = (ts: number) => {
      if (t0 < 0) t0 = ts;
      const c = (window as any).__niddy.snapshot().camera;
      out.push([c.x, c.y, c.z, ts]);
      if (ts - t0 < 1500) requestAnimationFrame(f); else resolve(out);
    };
    requestAnimationFrame(f);
  }));
  const smoothness = (cs: Array<[number, number, number, number]>) => {
    let maxStep = 0, maxSpeed = 0, maxFrameMs = 0, movingFrames = 0, firstMove = -1, lastMove = -1;
    for (let i = 1; i < cs.length; i++) {
      const step = Math.hypot(cs[i]![0] - cs[i - 1]![0], cs[i]![1] - cs[i - 1]![1], cs[i]![2] - cs[i - 1]![2]);
      if (step > 0.001) {
        movingFrames++;
        if (firstMove < 0) firstMove = cs[i - 1]![3];
        lastMove = cs[i]![3];
      }
      // The client clamps a frame's dt to MAX_FRAME_DT (0.25 s); sub-4 ms gaps are timer jitter.
      const dt = Math.min(0.25, Math.max(0.004, (cs[i]![3] - cs[i - 1]![3]) / 1000));
      maxStep = Math.max(maxStep, step);
      maxSpeed = Math.max(maxSpeed, step / dt);
      maxFrameMs = Math.max(maxFrameMs, cs[i]![3] - cs[i - 1]![3]);
    }
    const a = cs[0]!, b = cs[cs.length - 1]!;
    return { maxStep, maxSpeed, maxFrameMs, movingFrames, glideMs: firstMove < 0 ? 0 : lastMove - firstMove, total: Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) };
  };
  const camTrace = traceCamera();
  const aliceBefore = (await snap(alice.page)).local!;
  await alice.page.evaluate(() => (window as any).__niddy.click());
  const transformed = await waitFor(async () => (await snap(alice.page)).local!.prop === drum.id, 3000);
  const cs = await camTrace;
  check("left click transforms the player into a copy of the targeted prop", transformed);
  const a1 = await snap(alice.page);
  const apart = Math.hypot(a1.local!.x - drum.pos[0], a1.local!.z - drum.pos[2]);
  const touching = 2 * dType.collision.radius + PROP_RULES.copyGap;
  check("the copy appears beside the original, not on it (the player moves there)", apart >= touching - 1e-3 && apart <= touching + Math.max(...PROP_RULES.copyRingExtras) + 1e-3 && Math.abs(a1.local!.heading - drum.yaw) < 1e-6,
    `player was at (${aliceBefore.x.toFixed(2)}, ${aliceBefore.z.toFixed(2)}), copy at (${a1.local!.x.toFixed(2)}, ${a1.local!.z.toFixed(2)}), ${apart.toFixed(2)} m from the original (${drum.pos[0]}, ${drum.pos[2]})`);
  const form = formSpec(FARM_MAP.props, drum.id);
  const pivot = { x: a1.local!.x, y: a1.local!.y + form.centerToEye, z: a1.local!.z };
  const camDist = dist(a1.camera, pivot);
  const look = { x: -Math.sin(a1.yaw), z: -Math.cos(a1.yaw) };
  const behind = (pivot.x - a1.camera.x) * look.x + (pivot.z - a1.camera.z) * look.z;
  check("third-person camera: behind and above the copy", camDist > 1.5 && camDist <= form.cameraDistance + PROP_RULES.cameraLift + 0.01 && behind > 0.5 && a1.camera.y > pivot.y, `${camDist.toFixed(2)} m from the prop (full distance ${form.cameraDistance.toFixed(2)} m)`);
  const sm = smoothness(cs);
  const glideLimit = glideSpeedLimit(sm.total);
  // A glide, not a cut: the camera moves over several frames and for most of the glide's duration
  // (this used to demand > 20 frames in 1.5 s, which a busy GPU at 12 fps can't deliver).
  check("camera glides into third person (no jump)", sm.maxSpeed < glideLimit && sm.movingFrames >= 3 && sm.glideMs >= CAMERA_GLIDE_S * 1000 * 0.6,
    `${cs.length} frames (${sm.movingFrames} moving, over ${sm.glideMs.toFixed(0)} ms), peak ${sm.maxSpeed.toFixed(2)} m/s (limit ${glideLimit.toFixed(2)}), largest per-frame step ${sm.maxStep.toFixed(3)} m of ${sm.total.toFixed(2)} m, longest frame ${sm.maxFrameMs.toFixed(0)} ms (from ${camBefore.y.toFixed(2)} m eye height)`);
  check("HUD shows the key that drops the disguise", (await alice.page.textContent('#abilities [data-ability="revert"] .ab-key')) === "R" && !(await alice.page.isHidden("#abilities")));
  await alice.page.screenshot({ path: `${OUT}/04-alice-third-person-as-drum.png` });

  // Bob's view: original untouched, one copy with the original's geometry, no capsule or label.
  await sleep(600);
  const b1 = await snap(bob.page);
  const ra = b1.remotes[alice.id]!;
  check("other players: transformed player's capsule and visor are hidden", ra.visible === false && ra.prop === drum.id);
  check("other players: no name label above the copy", ra.labelVisible === false);
  const bp = await props(bob.page);
  const copy = bp.copies.find((c) => c.key === alice.id);
  check("exactly one copy appears (54 originals + 1)", bp.instanceCount === FARM_MAP.props.length + 1 && bp.copies.length === 1);
  check("the copy uses the original's geometry and material (it looks the same)", !!copy && copy.type === "drum" && copy.geometry === bp.originalGeometry[drum.id] && Math.hypot(copy.x - a1.local!.x, copy.z - a1.local!.z) < 0.05, JSON.stringify(copy));
  const pose = bp.poses[drum.id]!;
  check("the original stays exactly where it was", Math.hypot(pose.x - drum.pos[0], pose.z - drum.pos[2]) < 1e-3 && Math.abs(pose.yaw - drum.yaw) < 1e-3);
  check("on other screens the copy stands beside the original, never overlapping it", !!copy && Math.hypot(copy.x - pose.x, copy.z - pose.z) >= 2 * dType.collision.radius + PROP_RULES.copyGap - 0.01,
    copy ? `${Math.hypot(copy.x - pose.x, copy.z - pose.z).toFixed(2)} m apart` : "no copy");
  await bob.page.screenshot({ path: `${OUT}/06b-drum-and-copy-beside-it.png`, clip: cropClip });
  // The copy walks clear of Bob's crop (south, camera still frozen); the original must then look exactly
  // as it did before anyone copied it: transforming leaves the original untouched.
  await setLook(alice.page, 0, -0.2);
  await alice.page.keyboard.down("KeyW");
  await sleep(1000);
  await alice.page.keyboard.up("KeyW");
  await sleep(700);
  const away = (await snap(alice.page)).local!;
  const copyOnScreen = (await bob.page.evaluate(([x, y, z]) => (window as any).__niddy.project(x, y, z), [away.x, drumCentre.y, away.z])) as { x: number; y: number } | null;
  const clear = !copyOnScreen || Math.abs(copyOnScreen.x - onScreen.x) > CROP || Math.abs(copyOnScreen.y - onScreen.y) > CROP; // null: behind Bob
  const after = await region(bob.page, onScreen.x, onScreen.y, CROP);
  const d = diff(before.px, after.px, CROP);
  if (process.env.DEBUG_PIXELS) console.log(d.where);
  check("the original is pixel-identical to before it was copied (copy walked clear of it)", clear && d.changed === 0,
    `${d.changed} of ${CROP * CROP} pixels differ (largest channel delta ${d.maxDelta}); copy ${copyOnScreen ? `${Math.round(Math.hypot(copyOnScreen.x - onScreen.x, copyOnScreen.y - onScreen.y))} px from the crop centre` : "behind the camera"}`);
  await bob.page.screenshot({ path: `${OUT}/06c-drum-crop-after-copy-left.png`, clip: cropClip });
  // Back north to z ≈ 2, a metre south of the original's row: the scenarios below run east and west
  // along open ground there, clear of the original (which is solid to its own copy).
  await setLook(alice.page, Math.PI, -0.2);
  await alice.page.keyboard.down("KeyW");
  await waitFor(async () => (await snap(alice.page)).local!.z >= 1.9, 3000);
  await alice.page.keyboard.up("KeyW");
  await sleep(700);
  await bob.page.evaluate(() => (window as any).__niddy.freezeCamera(false));
  await lookAt(bob, { x: (drum.pos[0] + a1.local!.x) / 2, y: 0.5, z: (drum.pos[2] + a1.local!.z) / 2 });
  await bob.page.screenshot({ path: `${OUT}/05-bob-view-original-and-copy.png` });

  // ---------------- occupied (red) ----------------
  await walkTo(cara, -3.6, 4.2);
  const aNow = (await snap(bob.page)).remotes[alice.id]!;
  await lookAt(cara, { x: aNow.x, y: drum.pos[1] + dType.collision.height / 2, z: aNow.z });
  const c1 = await snap(cara.page);
  const red_ = await crosshairColor(cara.page);
  const redColor = red_.settled ? red_.color : `${red_.color} (transition still running after 1 s)`;
  await cara.page.screenshot({ path: `${OUT}/07-crosshair-red-on-copy.png` });
  check("crosshair is a slashed red ring on another player's copy", c1.crosshair.state === "occupied" && red_.settled && /ring rgb\(255, 122, 102\), slash true$/.test(redColor), `${JSON.stringify(c1.crosshair)}, ${redColor}`);
  await lookAt(cara, drumCentre);
  const c2 = await snap(cara.page);
  check("crosshair is occupied on an original someone is already copying", c2.crosshair.state === "occupied" && c2.crosshair.prop === drum.id, JSON.stringify(c2.crosshair));
  await cara.page.evaluate(() => (window as any).__niddy.click());
  await sleep(700);
  check("clicking an occupied prop does nothing", (await snap(cara.page)).local!.prop === NO_PROP && (await snap(alice.page)).local!.prop === drum.id);

  // ---------------- movement ----------------
  const copyX = (p: Page, id: string) => p.evaluate((k) => (window as any).__niddy.props().copies.find((c: any) => c.key === k)?.x ?? NaN, id);
  const corrBefore = (await snap(alice.page)).local!.corrections;
  await setLook(alice.page, -Math.PI / 2, -0.2); // east
  await alice.page.keyboard.down("KeyW");
  // x of Alice's copy on Bob's screen each frame, with the frame's rAF timestamp.
  const snapsBefore = await bob.page.evaluate(() => (window as any).__niddy.snapshot().clockSnaps);
  const moveWatch = bob.page.evaluate((id) => new Promise<Array<[number, number]>>((resolve) => {
    const xs: Array<[number, number]> = [];
    let t0 = -1;
    const f = (ts: number) => {
      if (t0 < 0) t0 = ts;
      const c = (window as any).__niddy.props().copies.find((k: any) => k.key === id);
      if (c) xs.push([c.x, ts]);
      if (ts - t0 < 1600) requestAnimationFrame(f); else resolve(xs);
    };
    requestAnimationFrame(f);
  }), alice.id);
  await sleep(1000);
  await alice.page.keyboard.up("KeyW");
  const xt = await moveWatch;
  const xs = xt.map(([x]) => x);
  await sleep(800);
  const aEnd = (await snap(alice.page)).local!;
  const bx = await copyX(bob.page, alice.id);
  check("other players see the copy move with the player", xs[xs.length - 1]! - xs[0]! > 2 && Math.abs(bx - aEnd.x) < 0.02, `moved ${(xs[xs.length - 1]! - xs[0]!).toFixed(2)} m on Bob's screen; Bob vs Alice ${(Math.abs(bx - aEnd.x) * 1000).toFixed(1)} mm`);
  // Interpolated motion follows render time, so a late frame is a longer step at the same speed.
  // A jump is motion faster than REMOTE_JUMP_SPEED (0.2 m in one 60 fps frame; the drum moves at 3.5 m/s).
  const REMOTE_JUMP_SPEED = 12;
  let jumps = 0, peakSpeed = 0, longestFrame = 0;
  for (let i = 1; i < xt.length; i++) {
    const frameMs = xt[i]![1] - xt[i - 1]![1];
    const speed = Math.abs(xt[i]![0] - xt[i - 1]![0]) / Math.max(0.004, frameMs / 1000);
    peakSpeed = Math.max(peakSpeed, speed);
    longestFrame = Math.max(longestFrame, frameMs);
    if (speed > REMOTE_JUMP_SPEED) jumps++;
  }
  check("remote copy motion is smooth (interpolated)", jumps === 0 && xt.length > 20,
    `${xt.length} frames sampled, peak ${peakSpeed.toFixed(2)} m/s (jump above ${REMOTE_JUMP_SPEED}), longest frame ${longestFrame.toFixed(0)} ms, Bob's clock snaps ${snapsBefore} -> ${(await bob.page.evaluate(() => (window as any).__niddy.snapshot().clockSnaps))}`);
  const aStats = (await snap(alice.page)).local! as unknown as { corrections: number; maxCorrection: number };
  check("transformed player's prediction stayed in sync while moving", aStats.corrections - corrBefore <= 1, `${aStats.corrections - corrBefore} corrections while moving as the drum (${aStats.corrections} since joining, largest ${(aStats.maxCorrection * 1000).toFixed(1)} mm)`);
  check("the original still hasn't moved", Math.hypot((await props(bob.page)).poses[drum.id]!.x - drum.pos[0], (await props(bob.page)).poses[drum.id]!.z - drum.pos[2]) < 1e-3);
  await bob.page.screenshot({ path: `${OUT}/08-bob-view-copy-moved.png` });

  // ---------------- jump: tipping, seen by another player ----------------
  const tipWatch = (p: Page, id: string, ms: number) => p.evaluate(([key, dur]) => new Promise<{ peak: number; maxY: number; y0: number; last: number; frames: number; maxStep: number; stepMs: number; maxRate: number }>((resolve) => {
    let peak = 0, maxY = -Infinity, y0 = NaN, last = 0, frames = 0, prev = 0, maxStep = 0, stepMs = 0, maxRate = 0, prevTs = -1;
    const t0 = performance.now();
    const f = (ts: number) => {
      const c = (window as any).__niddy.props().copies.find((k: any) => k.key === key);
      if (c) {
        const tilt = Math.hypot(c.tiltX, c.tiltZ);
        if (Number.isNaN(y0)) y0 = c.y;
        if (frames > 0) {
          const step = Math.abs(tilt - prev), dt = ts - prevTs;
          if (step > maxStep) { maxStep = step; stepMs = dt; }
          if (dt > 0) maxRate = Math.max(maxRate, step / (Math.max(dt, 1000 / 60) / 1000));
        }
        prevTs = ts;
        prev = tilt;
        peak = Math.max(peak, tilt);
        maxY = Math.max(maxY, c.y);
        last = tilt;
        frames++;
      }
      if (performance.now() - t0 < (dur as number)) requestAnimationFrame(f); else resolve({ peak, maxY, y0, last, frames, maxStep, stepMs, maxRate });
    };
    requestAnimationFrame(f);
  }), [id, ms] as const);
  const deg = (r: number) => (r * 180) / Math.PI;
  await setLook(alice.page, Math.PI / 2, -0.25); // west, back past the drum's original (a metre south of it)
  const bobSees = tipWatch(bob.page, alice.id, 4500);
  const aliceSees = tipWatch(alice.page, alice.id, 4500);
  await alice.page.keyboard.down("KeyW");
  await sleep(500);
  await alice.page.keyboard.down("Space");
  await sleep(80);
  await alice.page.keyboard.up("Space");
  await sleep(150);
  await alice.page.screenshot({ path: `${OUT}/10a-tip-medium-drum-takeoff.png` });
  await sleep(300);
  await alice.page.screenshot({ path: `${OUT}/10b-tip-medium-drum-landing.png` });
  await alice.page.keyboard.up("KeyW");
  const tb = await bobSees, ta = await aliceSees;
  const drumLimit = deg(dType.movement.tip!.maxTilt);
  check("a transformed player jumps about as high as a human", tb.maxY - tb.y0 > 0.85, `copy rose ${(tb.maxY - tb.y0).toFixed(2)} m on Bob's screen`);
  check("the jumping copy tips believably (a few degrees, never a flip) and lands upright", deg(tb.peak) > 0.5 && deg(tb.peak) <= drumLimit + 0.01 && tb.last === 0,
    `peak ${deg(tb.peak).toFixed(1)}° (limit ${drumLimit.toFixed(0)}°; Milestone 3 flipped a full 360°), after landing ${deg(tb.last).toFixed(1)}°`);
  // Judged as a rate (change / frame time, frame time at least one 60 Hz frame): 2° per frame at
  // 60 fps = 120°/s. A late frame (a busy GPU) is a longer step of the same smooth motion; a snap is
  // a large step in a normal-length frame, which shows as a rate far above 120°/s.
  check("tipping is smooth frame to frame", deg(tb.maxRate) < 120 && tb.frames > 60, `largest change between frames ${deg(tb.maxStep).toFixed(2)}° (in a ${tb.stepMs.toFixed(0)} ms frame; peak rate ${deg(tb.maxRate).toFixed(0)}°/s) over ${tb.frames} frames`);
  check("the tipping player and an observer see the same tilt", Math.abs(deg(ta.peak) - deg(tb.peak)) < 0.6, `Alice ${deg(ta.peak).toFixed(2)}°, Bob ${deg(tb.peak).toFixed(2)}°`);

  // ---------------- return to normal ----------------
  const copyAt = (await snap(alice.page)).local!;
  const camTrace2 = traceCamera();
  await alice.page.keyboard.down("KeyR");
  await sleep(150);
  await alice.page.keyboard.up("KeyR");
  const back = await waitFor(async () => (await snap(alice.page)).local!.prop === NO_PROP, 3000);
  const cs2 = await camTrace2;
  await sleep(700);
  check("R returns the player to normal form", back);
  const a2 = await snap(alice.page);
  const sm2 = smoothness(cs2);
  const glideLimit2 = glideSpeedLimit(sm2.total);
  check("camera glides back to first person at head height", Math.abs(a2.camera.y - 1.62) < 0.05 && sm2.maxSpeed < glideLimit2,
    `eye ${a2.camera.y.toFixed(2)} m, peak ${sm2.maxSpeed.toFixed(2)} m/s (limit ${glideLimit2.toFixed(2)}), largest per-frame step ${sm2.maxStep.toFixed(3)} m, longest frame ${sm2.maxFrameMs.toFixed(0)} ms`);
  check("the player stands where the copy was", Math.hypot(a2.local!.x - copyAt.x, a2.local!.z - copyAt.z) < 0.05,
    `copy was at (${copyAt.x.toFixed(2)}, ${copyAt.z.toFixed(2)}), player at (${a2.local!.x.toFixed(2)}, ${a2.local!.z.toFixed(2)})`);
  const b2 = await snap(bob.page);
  const bp2 = await props(bob.page);
  check("other players see the human again", b2.remotes[alice.id]!.visible === true && b2.remotes[alice.id]!.prop === NO_PROP);
  check("the copy is gone; the original is still in its place", bp2.copies.length === 0 && bp2.instanceCount === FARM_MAP.props.length && Math.hypot(bp2.poses[drum.id]!.x - drum.pos[0], bp2.poses[drum.id]!.z - drum.pos[2]) < 1e-3);
  await bob.page.screenshot({ path: `${OUT}/09-bob-view-after-return.png` });

  // ---------------- tipping scenarios: small and large props (Alice's third-person view) ----------------
  const tipRows: string[] = [`medium drum ${deg(ta.peak).toFixed(1)}°`];
  const peaks: Record<string, number> = { medium: ta.peak };
  for (const [size, type, x, z, file] of [["small", "sack", -4.4, -16.2, "11-tip-small-sack"], ["large", "tire", -9.5, -9.0, "12-tip-large-tyre"]] as const) {
    const inst = FARM_MAP.props.find((p) => p.type === type && p.pos[0] === x && p.pos[2] === z)!;
    const h = propType(type).collision.height;
    await alice.page.evaluate(([px, pz]) => (window as any).__niddy.teleport(px, 0, pz), [x + 1.8, z] as const);
    await sleep(700);
    await lookAt(alice, { x, y: h / 2, z });
    await alice.page.evaluate(() => (window as any).__niddy.click());
    const ok = await waitFor(async () => (await snap(alice.page)).local!.prop === inst.id, 3000);
    await sleep(600);
    await setLook(alice.page, -Math.PI / 2, -0.25); // east, open ground
    const watch = tipWatch(alice.page, alice.id, 4500);
    await alice.page.keyboard.down("KeyW");
    await sleep(500);
    await alice.page.keyboard.down("Space");
    await sleep(80);
    await alice.page.keyboard.up("Space");
    await sleep(150);
    await alice.page.screenshot({ path: `${OUT}/${file}-takeoff.png` });
    await sleep(300);
    await alice.page.screenshot({ path: `${OUT}/${file}-landing.png` });
    await alice.page.keyboard.up("KeyW");
    const w = await watch;
    const limit = deg(propType(type).movement.tip!.maxTilt);
    peaks[size] = w.peak;
    tipRows.push(`${size} ${type} ${deg(w.peak).toFixed(1)}°`);
    check(`${size} prop (${type}): tips within its limit and settles upright`, ok && deg(w.peak) > 0.3 && deg(w.peak) <= limit + 0.01 && w.last === 0, `peak ${deg(w.peak).toFixed(1)}° (limit ${limit.toFixed(0)}°), after landing ${deg(w.last).toFixed(1)}°`);
    await alice.page.keyboard.down("KeyR");
    await sleep(150);
    await alice.page.keyboard.up("KeyR");
    await waitFor(async () => (await snap(alice.page)).local!.prop === NO_PROP, 3000);
    await sleep(500);
  }
  check("sizes feel different: small tips most, large least", peaks.small! > peaks.medium! && peaks.medium! > peaks.large!, tipRows.join(", "));

  for (const p of [alice, bob, cara]) await p.ctx.close();
  await browser.close();
  console.log(failures === 0 ? "\nAll browser prop checks passed." : `\n${failures} browser prop check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
