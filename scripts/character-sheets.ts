/**
 * Contact sheets of people and animals from the dev preview page (client/preview.html):
 *   npm run preview:characters -- <out dir> [sheet ...]      (the client dev server must be running; CLIENT_URL)
 * Sheets: models, faces, cowboy, huntsman, swing, humans, poses, crawl, dog, cow, horse, gaits, rider, carry, hands, stun, night.
 */
import { mkdirSync, writeFileSync } from "node:fs";
import { chromium } from "playwright";
import { BROWSER_ARGS } from "../tests/browserArgs.js";
import type { Shot, Who } from "../client/src/dev/preview.js";

const [out = "test-artifacts/characters", ...only] = process.argv.slice(2);
const ALL: Who[] = ["survivor", "hunter", "dog", "cow", "horse"];
const REST: Record<string, string> = { survivor: "idle", hunter: "idle", dog: "stand", cow: "stand", horse: "stand", horse1: "stand" };
const at = (who: Who, state: string, times: number[], more: Partial<Shot> = {}): Shot[] => times.map((t) => ({ who, state, t, ...more }));
/** n moments across `span` seconds from `from`. */
const over = (from: number, span: number, n: number) => Array.from({ length: n }, (_, i) => from + (span * i) / n);
const sheets: Record<string, { shots: Shot[]; cols: number; w: number; h: number }> = {
  models: { cols: 4, w: 460, h: 460, shots: ALL.flatMap((who) => [0, 40, 90, 180].map((yaw) => ({ who, state: REST[who]!, yaw }))) },
  faces: { cols: 3, w: 520, h: 460, shots: ALL.flatMap((who) => [0, 40, 90].map((yaw) => ({ who, state: REST[who]!, yaw, pitch: 2, zoom: who === "survivor" || who === "hunter" ? 0.26 : 0.36 }))) },
  cowboy: { cols: 4, w: 480, h: 480, shots: [0, 35, 90, -60].map((yaw) => ({ who: "survivor" as const, state: "idle", yaw, pitch: 2, zoom: 0.2 })).concat([{ light: "night", yaw: 20, zoom: 0.24 }, { yaw: 30, zoom: 1.01 }, { light: "night", yaw: 0, zoom: 1.01, variant: 1 }, { yaw: 150, zoom: 0.24 }].map((o) => ({ who: "survivor" as const, state: "idle", pitch: 2, ...o })) as never) },
  huntsman: { cols: 4, w: 480, h: 480, shots: [0, 35, 90, -60].map((yaw) => ({ who: "hunter" as const, state: "idle", yaw, pitch: 2, zoom: 0.2 })).concat([{ light: "night", yaw: 20, zoom: 0.24 }, { yaw: 30, zoom: 1.01 }, { light: "night", yaw: 0, zoom: 1.01, variant: 1 }, { yaw: 150, zoom: 0.24 }].map((o) => ({ who: "hunter" as const, state: "idle", pitch: 2, ...o })) as never) },
  swing: { cols: 5, w: 400, h: 420, shots: at("hunter", "swing", over(0.02, 0.36, 5), { yaw: 40, zoom: 0.55 }).concat(at("hunter", "swing", over(0.02, 0.36, 5), { yaw: 150, zoom: 0.55 })) },
  humans: { cols: 8, w: 250, h: 330, shots: (["survivor", "hunter"] as const).flatMap((who) => [...at(who, "walk", over(1.5, 1.1, 8), { yaw: 80 }), ...at(who, "sprint", over(1.5, 0.55, 8), { yaw: 80 })]).concat(at("hunter", "swing", over(0.02, 0.36, 8), { yaw: 40 }), at("hunter", "slam", over(0.02, 0.62, 8), { yaw: 60 })) },
  poses: { cols: 7, w: 300, h: 330, shots: (["survivor", "hunter"] as const).flatMap((who) => ["idle", "air", "seated", "drive", "caged", "scan", "flinch"].flatMap((s) => at(who, s, [s === "scan" ? 0.5 : s === "flinch" ? 0.15 : 1.5]))).concat(at("survivor", "milk", over(1, 5, 7), { yaw: 60 })) },
  crawl: { cols: 8, w: 270, h: 230, shots: [...at("survivor", "downed", over(0.05, 1.4, 8), { yaw: 75 }), ...at("survivor", "crawl", over(3, 2, 8), { yaw: 75 }), ...at("survivor", "crawl", over(3, 2, 8), { yaw: 60, pitch: 50 }), ...at("survivor", "thrown", over(0.05, 1.5, 8), { yaw: 80 })] },
  dog: { cols: 8, w: 270, h: 230, shots: [...at("dog", "walk", over(1.5, 0.75, 8), { yaw: 85 }), ...at("dog", "return", over(1.5, 0.4, 8), { yaw: 85 }), ...at("dog", "chase", over(1.5, 0.35, 8), { yaw: 85 }), ...["sniff", "pee", "sit", "scratch", "lie", "stretch", "alert", "stand"].flatMap((s) => at("dog", s, [2], { yaw: 50 }))] },
  dogface: { cols: 4, w: 480, h: 420, shots: [...[0, 40, 90, 150].map((yaw) => ({ who: "dog" as const, state: "stand", yaw, zoom: 0.42 })), { who: "dog" as const, state: "alert", yaw: 30, zoom: 0.5 }, { who: "dog" as const, state: "stand", yaw: 60 }, { who: "dog" as const, state: "stand", yaw: 215 }, { who: "dog" as const, state: "stand", yaw: 40, light: "night" as const }] },
  cow: { cols: 4, w: 480, h: 400, shots: [...([["stand", 55, 1], ["stand", 90, 1], ["stand", 180, 1], ["stand", 0, 1]] as const).flatMap(([s, yaw, t]) => at("cow", s, [t], { yaw })), ...(["chew", "eat", "lie", "restless"] as const).flatMap((s) => at("cow", s, [s === "lie" ? 6 : 2.6], { yaw: 60 })), ...[1, 2, 3, 4].flatMap((variant) => at("cow", "stand", [1], { variant, yaw: 125 }))] },
  cowface: { cols: 4, w: 480, h: 420, shots: [...[0, 40, 90, 140].map((yaw) => ({ who: "cow" as const, state: "stand", yaw, zoom: 0.33 })), ...[1, 4].map((variant) => ({ who: "cow" as const, state: "chew", yaw: 45, zoom: 0.33, variant })), { who: "cow" as const, state: "stand", yaw: 40, zoom: 0.5, light: "night" as const }, { who: "cow" as const, state: "stand", yaw: 60, light: "night" as const }] },
  milk: { cols: 4, w: 480, h: 400, shots: [...at("cow", "milk", [1.3, 1.9, 2.5, 5.5], { yaw: 235 }), ...at("cow", "milk", [1.3, 1.9, 2.5, 5.5], { yaw: 200 })] },
  cowlie: { cols: 6, w: 330, h: 260, shots: [...at("cow", "lie", over(0.3, 3.6, 6), { yaw: 80 }), ...[30, 90, 150, 210, 270, 330].map((yaw) => ({ who: "cow" as const, state: "lie", yaw, t: 7 })), ...at("cow", "restless", over(1.5, 1.4, 6), { yaw: 80 }), ...at("cow", "eat", over(2.5, 3, 6), { yaw: 80 })] },
  gaits: { cols: 8, w: 290, h: 260, shots: [...at("horse", "walk", over(2, 1, 8), { yaw: 88 }), ...at("horse", "trot", over(2, 0.75, 8), { yaw: 88 }), ...at("horse", "bolt", over(2, 0.6, 8), { yaw: 88 }), ...at("horse", "buck", over(2, 0.62, 8), { yaw: 88 })] },
  horse: { cols: 4, w: 440, h: 400, shots: ["stand", "graze", "look", "poop", "rear"].flatMap((s) => at("horse", s, [s === "rear" ? 0.4 : 2], { yaw: 65 })).concat(at("horse1", "stand", [1], { yaw: 35 }), at("horse1", "graze", [2], { yaw: 120 }), at("horse1", "walk", [2], { yaw: 160 })) },
  horseface: { cols: 4, w: 480, h: 420, shots: [...[0, 40, 90, 270].map((yaw) => ({ who: "horse" as const, state: "stand", yaw, zoom: 0.36 })), ...[40, 90].map((yaw) => ({ who: "horse1" as const, state: "look", yaw, zoom: 0.4 })), { who: "horse" as const, state: "stand", yaw: 40, zoom: 0.5, light: "night" as const }, { who: "horse" as const, state: "stand", yaw: 130 }] },
  rider: { cols: 6, w: 330, h: 360, shots: [...at("rider", "mount", over(0.02, 0.6, 6), { yaw: 60 }), ...at("rider", "buck", over(2, 0.62, 6), { yaw: 88 }), ...at("rider", "buck", over(2, 0.62, 6), { yaw: 25 }), ...at("rider", "rear", over(0.05, 0.8, 6), { yaw: 70 })] },
  carry: { cols: 5, w: 400, h: 420, shots: [0, 60, 120, 180, 270].map((yaw) => ({ who: "carry" as const, state: "idle", yaw })).concat([0, 60, 120, 180, 270].map((yaw) => ({ who: "carry" as const, state: "walk", t: 1.3, yaw })) as never) },
  hands: { cols: 4, w: 480, h: 300, shots: at("pov", "crawl", over(1.5, 2, 4)) },
  stun: { cols: 4, w: 480, h: 300, shots: [...at("pov", "stunned", [0.02, 0.08, 0.2, 0.45, 0.8, 1.4, 2, 2.75]), ...at("hunter", "stunned", over(0.2, 2.4, 4), { yaw: 20 })] },
  night: { cols: 3, w: 560, h: 460, shots: [...ALL, "horse1" as Who].map((who) => ({ who, state: REST[who]!, yaw: 35, light: "night" as const })) },
};
mkdirSync(out, { recursive: true });
const browser = await chromium.launch({ headless: true, args: BROWSER_ARGS });
const page = await browser.newPage();
page.on("pageerror", (e) => console.log("[pageerror]", e.message));
page.on("console", (m) => { if (m.type() === "warning" || m.type() === "error") console.log(`[${m.type()}]`, m.text().slice(0, 200)); });
await page.goto(`${process.env.CLIENT_URL ?? "http://localhost:5173"}/preview.html?still&quality=${process.env.QUALITY ?? "high"}`);
await page.waitForFunction("window.ready", undefined, { timeout: 60000 });
for (const [name, s] of Object.entries(sheets)) {
  if (only.length && !only.includes(name)) continue;
  const url = await page.evaluate(([a, b, c, d]) => (window as unknown as { sheet(...x: unknown[]): string }).sheet(a, b, c, d), [s.shots, s.cols, s.w, s.h] as const);
  writeFileSync(`${out}/${name}.png`, Buffer.from(url.split(",")[1]!, "base64"));
  console.log(`${out}/${name}.png`);
}
await browser.close();
