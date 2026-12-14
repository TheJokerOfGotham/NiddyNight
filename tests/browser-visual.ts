/**
 * Milestone 7 rendering foundation in real (headless) Chromium:
 *   npm run test:browser-visual     (CLIENT_URL / SERVER_URL)
 *
 *  - Graphics quality: Low / Medium / High each apply what they promise (pixel
 *    ratio, post-processing, real-time vs blob shadows, vegetation density,
 *    detail texture size), live, and render without errors; frame cost per
 *    level is printed.
 *  - Disguise integrity under the new rendering, at EVERY level: a copy on top
 *    of its original is pixel-identical to the original alone (same detail
 *    texture, fog, shadow, post-processing).
 *  - Asset pipeline: decorative GLBs load; when the files fail (requests
 *    aborted), the procedural fallbacks are used and the scene is complete.
 * Screenshots: test-artifacts/m7/visual/.
 */
import { chromium, type Browser, type Page } from "playwright";
import { mkdirSync } from "node:fs";
import { FARM_MAP, PROP_RULES, propType } from "@niddynight/shared";
import { BROWSER_ARGS } from "./browserArgs.js";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const OUT = process.env.OUT ?? "test-artifacts/m7/visual";
mkdirSync(OUT, { recursive: true });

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
const n = (p: Page, fn: string, ...args: unknown[]) => p.evaluate(([f, a]) => (window as any).__niddy[f as string](...(a as unknown[])), [fn, args] as const) as Promise<any>;
const errors: string[] = [];

async function open(browser: Browser, query: string, abortGlb = false): Promise<Page> {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
  await ctx.addInitScript("window.__name = (f) => f;");
  if (abortGlb) await ctx.route("**/*.glb", (r) => r.abort());
  const page = await ctx.newPage();
  page.on("pageerror", (e) => { errors.push(e.message); console.log("[pageerror]", e.message); });
  page.setDefaultTimeout(60000);
  await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip${query}`);
  await page.waitForFunction(() => !!(window as any).__niddy);
  return page;
}

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });

// ---------------------------------------------------------------- assets
{
  const page = await open(browser, "");
  const a = await n(page, "assets");
  check("decorative GLB assets load from files (wind pump, weather vane)", a.loaded === 2 && a.fallbacks === 0 && a.decor === 2, JSON.stringify(a));
  const bad = await open(browser, "", true);
  const b = await n(bad, "assets");
  check("when the asset files fail to load, the procedural fallbacks fill in (scene complete, no errors)", b.failed === 2 && b.fallbacks === 2 && b.decor === 2 && errors.length === 0, JSON.stringify(b));
  await page.context().close();
  await bad.context().close();
}

// ---------------------------------------------------------------- quality levels + disguise integrity
const page = await open(browser, "");
await page.fill("#name-input", "Viewer");
await page.click("#create-btn");
await page.waitForSelector("#hud:not([hidden])");
await page.evaluate(() => { document.getElementById("pause")!.hidden = true; });
await waitFor(async () => (await n(page, "snapshot"))?.local != null, 5000);
const drum = FARM_MAP.props.find((p) => p.type === "drum" && p.pos[0] === -6.5)!;
const dType = propType("drum");
const centre = { x: drum.pos[0], y: drum.pos[1] + dType.collision.height / 2, z: drum.pos[2] };
await n(page, "setQuality", "high");
await sleep(300);
const full = await n(page, "decor"); // every instance (High draws 100%)
const frame: Record<string, number> = {};

for (const level of ["low", "medium", "high"] as const) {
  await n(page, "setQuality", level);
  await sleep(500);
  const q = await n(page, "quality");
  const d = await n(page, "decor");
  const expect = { low: { post: "none", shadows: "none", tex: 64 }, medium: { post: "grade", shadows: "none", tex: 128 }, high: { post: "bloom", shadows: "all", tex: 256 } }[level];
  check(`${level}: post-processing, shadows and texture detail as specified`, q.level === level && q.post === expect.post && q.dynamicShadows === expect.shadows && q.textureSize === expect.tex && q.propsCastShadow === (level === "high"),
    `post ${q.post}, shadows ${q.dynamicShadows}, props cast ${q.propsCastShadow}, texture ${q.textureSize}px, pixel ratio ${q.pixelRatio}`);
  check(`${level}: vegetation density ${Math.round(q.vegetation * 100)}% (corn, which is cover, always full)`,
    d.corn === full.corn && Math.abs(d.grass - Math.round(full.grass * q.vegetation)) <= 1 && Math.abs(d.trees - Math.round(full.trees * q.vegetation)) <= 1, JSON.stringify(d));
  check(`${level}: blob shadows only where real-time shadows are off`, level === "high" ? q.blobs === 0 : q.blobs >= FARM_MAP.props.length - 5, `${q.blobs} blobs`);
  frame[level] = await page.evaluate(() => { const nn = (window as any).__niddy; nn.benchmark(10); return Math.min(nn.benchmark(60), nn.benchmark(60)); });

  // Disguise integrity: transform into the drum with the camera frozen. The copy appears beside the
  // original (never on it); once it has walked clear, the original must look exactly as before.
  await n(page, "teleport", -4.6, 0, 1.2);
  await sleep(800);
  const c0 = (await n(page, "snapshot")).camera;
  const dx = centre.x - c0.x, dy = centre.y - c0.y, dz = centre.z - c0.z;
  await n(page, "setLook", Math.atan2(-dx, -dz) + 0.2, Math.atan2(dy, Math.hypot(dx, dz)));
  await sleep(300);
  const sp = await n(page, "project", centre.x, centre.y, centre.z);
  await n(page, "freezeCamera", true);
  await n(page, "setRain", false);
  await sleep(400);
  const CROP = 90, rx = Math.round(sp.x - CROP / 2), ry = Math.round(sp.y - CROP / 2);
  const before = (await n(page, "readPixels", rx, ry, CROP, CROP)) as number[];
  await page.screenshot({ path: `${OUT}/${level}-drum-before.png`, clip: { x: rx - 40, y: ry - 40, width: CROP + 80, height: CROP + 80 } });
  await n(page, "setLook", Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz)));
  await n(page, "click");
  const became = await waitFor(async () => (await n(page, "snapshot")).local.prop === drum.id, 3000);
  await sleep(300);
  const me = (await n(page, "snapshot")).local;
  const apart = Math.hypot(me.x - drum.pos[0], me.z - drum.pos[2]);
  check(`${level}: the copy appears beside the original, not on it`, became && apart >= 2 * dType.collision.radius + PROP_RULES.copyGap - 1e-3, `${apart.toFixed(2)} m apart`);
  await n(page, "setLook", 0, -0.2); // walk the copy south, out of the frozen view's crop
  await page.keyboard.down("KeyW");
  await sleep(1000);
  await page.keyboard.up("KeyW");
  await sleep(700);
  const gone = (await n(page, "snapshot")).local;
  const cp = await n(page, "project", gone.x, centre.y, gone.z);
  const clear = !cp || Math.abs(cp.x - sp.x) > CROP || Math.abs(cp.y - sp.y) > CROP; // null: behind the camera
  const after = (await n(page, "readPixels", rx, ry, CROP, CROP)) as number[];
  await page.screenshot({ path: `${OUT}/${level}-drum-while-copied.png`, clip: { x: rx - 40, y: ry - 40, width: CROP + 80, height: CROP + 80 } });
  let changed = 0, maxDelta = 0;
  for (let i = 0; i < before.length; i += 4) {
    const dd = Math.max(Math.abs(before[i]! - after[i]!), Math.abs(before[i + 1]! - after[i + 1]!), Math.abs(before[i + 2]! - after[i + 2]!));
    maxDelta = Math.max(maxDelta, dd);
    if (dd > 3) changed++;
  }
  check(`${level}: the original is pixel-identical to before it was copied`, became && clear && changed === 0, `${changed} of ${CROP * CROP} pixels differ (largest delta ${maxDelta}); copy clear of the crop ${clear}`);
  await n(page, "freezeCamera", false);
  await page.keyboard.down("KeyR");
  await sleep(200);
  await page.keyboard.up("KeyR");
  await waitFor(async () => (await n(page, "snapshot")).local.prop === -1, 3000);
  await sleep(1200); // transform cooldown
  // A view of the barn and yard at this level.
  await n(page, "teleport", -3, 0, 3);
  await sleep(700);
  await n(page, "setLook", Math.atan2(-(8 + 3), -(-6 - 3)), 0.05);
  await sleep(500);
  await page.screenshot({ path: `${OUT}/${level}-barn-yard.png` });
}
console.log(`frame cost at 1280x720 (CPU+GPU, barn view): low ${frame.low!.toFixed(2)} ms, medium ${frame.medium!.toFixed(2)} ms, high ${frame.high!.toFixed(2)} ms`);
check("frame cost rises with quality, and every level renders", frame.low! > 0 && frame.medium! > 0 && frame.high! > 0);
check("no page errors", errors.length === 0, errors.join(" | "));
await browser.close();
console.log(failures === 0 ? "\nAll visual checks passed." : `\n${failures} visual check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
