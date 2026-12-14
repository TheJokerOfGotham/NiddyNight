/**
 * Captures a screenshot of each map area using the debug free camera (lobby
 * view, no server needed) and records renderer stats per view.
 *   CLIENT_URL=http://localhost:5173 npm run test:screens
 */
import { chromium } from "playwright";
import { BROWSER_ARGS } from "./browserArgs.js";
import { mkdirSync, writeFileSync } from "node:fs";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const OUT = process.env.OUT ?? "test-artifacts/m2";
mkdirSync(OUT, { recursive: true });
const look = (cx: number, cy: number, cz: number, tx: number, ty: number, tz: number) => {
  const dx = tx - cx, dy = ty - cy, dz = tz - cz;
  return [cx, cy, cz, Math.atan2(-dx, -dz), Math.atan2(dy, Math.hypot(dx, dz))] as const;
};
const VIEWS: Record<string, readonly [number, number, number, number, number]> = {
  "00-overview": look(-4, 48, 46, -6, 0, -12),
  "01-farmhouse-exterior": look(-6, 2.2, -7, -17, 2.5, 6),
  "02-living-room": look(-17.6, 2.0, 4.8, -25.5, 1.2, 8.7),
  "03-kitchen": look(-9.0, 2.0, 4.6, -15.5, 1.0, 8.5),
  "04-hallway-stairs": look(-8.8, 2.0, 11.6, -16, 2.6, 10.6),
  "05-bedroom": look(-19.8, 2.0, 12.9, -25, 1.0, 15.5),
  "06-bathroom": look(-8.8, 2.0, 12.8, -12.5, 1.0, 15.5),
  "07-attic": look(-11.5, 5.3, 10.4, -24, 4.4, 10),
  "08-barn-exterior": look(-3, 2.5, 3, 8, 3.5, -6),
  "09-barn-interior": look(7.2, 2.0, -3.5, 22, 1.8, -11),
  "10-hayloft": look(25.5, 4.3, -5, 20.5, 2.6, -14),
  "11-cornfield-path": look(-31, 1.7, -17.6, -31, 1.4, -30),
  "12-cornfield-aerial": look(-26, 24, -6, -26, 0, -32),
  "13-silo-yard": look(12, 2.5, -21, 30, 5, -36),
  "14-cellar-stairwell": look(-30.25, 1.9, 7.2, -30.25, -1.5, -3),
  "15-cellar-room1": look(-30.25, -1.0, -3.4, -31, -2.2, -8.5),
  "16-cellar-room2-corridor": look(-20.6, -1.0, -6.3, -16.7, -1.6, -2),
  "17-kitchen-cellar-stairs": look(-9.2, 2.2, 7.4, -15.5, -1.0, 8.9),
  // Milestone 8 areas.
  "18-m8-whole-map": look(18, 46, 40, 18, 0, -30),
  "19-m8-north-corn-pump": look(-21, 1.8, -65, -27, 1.0, -65),
  "20-m8-north-corn-aerial": look(-26, 26, -40, -26, 0, -66),
  "21-m8-orchard-lane": look(20, 1.8, -50, 20, 1.4, -82),
  "22-m8-press-shed": look(9, 2.0, -55, 9.5, 1.2, -65),
  "23-m8-orchard-pen-hut": look(23.5, 2.4, -70, 37, 1.0, -77),
  "24-m8-north-gate": look(20, 2.0, -76, 20, 1.8, -84),
  "25-m8-stable-exterior": look(42, 3.0, 4, 60, 3.0, 0),
  "26-m8-stable-interior": look(53.5, 2.0, 0.6, 68, 1.6, -4),
  "27-m8-stable-loft": look(65, 4.6, 1.5, 68, 2.6, -6),
  "28-m8-machine-shed": look(66.5, 2.2, -40, 66.5, 1.2, -50),
  "29-m8-pasture-coop-tower": look(60, 4, 20, 80, 3, -20),
  "30-m8-pasture-pen": look(58, 2.2, 18, 64, 1.0, 13),
  "31-m8-east-gate": look(78, 2.2, -30, 88, 1.8, -30),
  "32-m8-west-pen": look(-36, 2.2, 8, -42, 1.0, 4),
};

const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
const ctx = await browser.newContext({ viewport: { width: Number(process.env.WIDTH ?? 1280), height: Number(process.env.HEIGHT ?? 720) }, deviceScaleFactor: 1 });
await ctx.addInitScript("window.__name = (f) => f;");
const page = await ctx.newPage();
page.on("pageerror", (e) => console.log("pageerror", e.message));
const t0 = Date.now();
await page.goto(`${CLIENT_URL}/?debug=1&lineup=skip${process.env.QUALITY ? `&quality=${process.env.QUALITY}` : ""}`);
await page.waitForFunction(() => !!(window as any).__niddy);
console.log(`page ready in ${Date.now() - t0} ms`);
await page.evaluate(() => { document.getElementById("lobby")!.hidden = true; });
const stats: Record<string, unknown> = {};
const only = process.env.VIEWS?.split(",");
for (const [name, v] of Object.entries(VIEWS)) {
  if (only && !only.some((o) => name.startsWith(o))) continue;
  await page.evaluate((c) => (window as any).__niddy.setCamera(...c), v as unknown as number[]);
  await page.waitForTimeout(350);
  stats[name] = await page.evaluate(() => (window as any).__niddy.renderInfo());
  const ts = Date.now();
  await page.screenshot({ path: `${OUT}/${name}.png` });
  console.log(`${name} captured (${Date.now() - ts} ms)`);
}
if (!only) writeFileSync(`${OUT}/render-stats.json`, JSON.stringify(stats, null, 2));
for (const [k, v] of Object.entries(stats)) {
  const s = v as { calls: number; triangles: number };
  console.log(`${k.padEnd(28)} draw calls ${String(s.calls).padStart(3)}  triangles ${s.triangles}`);
}
await browser.close();
