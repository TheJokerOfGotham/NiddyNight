/**
 * End-to-end multiplayer test in real (headless) Chromium.
 *   npm run dev:server
 *   npm run dev:client
 *   npm run test:browser          (CLIENT_URL=http://localhost:5173 by default)
 *
 * Each player is a separate browser context (isolated storage, cookies and
 * sockets: equivalent to separate browser instances). Positions are read via
 * the `window.__niddy` debug hook that the client exposes with ?debug=1.
 */
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { mkdirSync } from "node:fs";

const CLIENT_URL = process.env.CLIENT_URL ?? "http://localhost:5173";
const OUT = "test-artifacts";
mkdirSync(OUT, { recursive: true });

type Vec = { x: number; y: number; z: number };
type Snap = {
  sessionId: string;
  roomCode: string;
  local: (Vec & { grounded: boolean; pending: number; corrections: number; lastCorrection: number; maxCorrection: number }) | null;
  remotes: Record<string, Vec & { visible: boolean }>;
};

let failures = 0;
const results: string[] = [];
function check(name: string, ok: boolean, detail = "") {
  const line = `${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`;
  console.log(line);
  results.push(line);
  if (!ok) failures++;
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dist = (a: Vec, b: Vec) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
const snap = (p: Page) => p.evaluate(() => (window as any).__niddy.snapshot()) as Promise<Snap>;
const setLook = (p: Page, yaw: number) => p.evaluate((y) => (window as any).__niddy.setLook(y, 0), yaw);
async function waitFor(fn: () => Promise<boolean>, ms: number): Promise<boolean> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await fn().catch(() => false)) return true;
    await sleep(100);
  }
  return fn().catch(() => false);
}

interface Player {
  name: string;
  ctx: BrowserContext;
  page: Page;
  id: string;
}

async function openPlayer(browser: Browser, name: string): Promise<Player> {
  const ctx = await browser.newContext({ viewport: { width: 640, height: 360 } });
  // tsx/esbuild wraps named functions with __name(); provide it inside the page for page.evaluate callbacks.
  await ctx.addInitScript("window.__name = (f) => f;");
  const page = await ctx.newPage();
  page.on("pageerror", (e) => console.log(`[${name} pageerror]`, e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(`[${name} console.error]`, m.text());
  });
  await page.goto(`${CLIENT_URL}/?debug=1`);
  await page.fill("#name-input", name);
  return { name, ctx, page, id: "" };
}

async function enterGame(p: Player) {
  await p.page.waitForSelector("#hud:not([hidden])", { timeout: 10000 });
  await waitFor(async () => (await snap(p.page))?.local != null, 5000);
  p.id = (await snap(p.page)).sessionId;
}

async function main() {
  const browser = await chromium.launch({
    headless: true,
    args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"],
  });

  // ---------- Test 1: room creation ----------
  const host = await openPlayer(browser, "Alice");
  await host.page.click("#create-btn");
  await enterGame(host);
  const code = (await host.page.textContent("#room-code"))!.trim();
  check("T1 room created, code shown in HUD", /^[A-HJ-KM-NP-Z2-9]{5}$/.test(code), `code=${code}`);
  check("T1 URL carries invite code", host.page.url().includes(`room=${code}`), host.page.url());
  const webgl = await host.page.evaluate(() => !!document.createElement("canvas").getContext("webgl2"));
  check("T1 WebGL available in test browser", webgl);
  await host.page.screenshot({ path: `${OUT}/01-host-in-room.png` });

  // ---------- Test 2: four clients ----------
  const players: Player[] = [host];
  for (const name of ["Bob", "Cara", "Dev"]) {
    const p = await openPlayer(browser, name);
    await p.page.fill("#code-input", code.toLowerCase()); // lower-case on purpose: input normalises
    await p.page.click("#join-btn");
    await enterGame(p);
    players.push(p);
  }
  const all4 = await waitFor(async () => {
    for (const p of players) {
      const s = await snap(p.page);
      if ((await p.page.textContent("#player-count")) !== "4") return false;
      if (Object.values(s.remotes).filter((r) => r.visible).length !== 3) return false;
    }
    return true;
  }, 8000);
  check("T2 four players see each other (roster=4, 3 visible remotes each)", all4);
  const ids = new Set(players.map((p) => p.id));
  check("T2 unique session ids", ids.size === 4, [...ids].join(","));

  // Remote positions match the owner's position at rest.
  await sleep(500);
  let maxRestErr = 0;
  for (const viewer of players) {
    const vs = await snap(viewer.page);
    for (const other of players) {
      if (other === viewer) continue;
      const os = await snap(other.page);
      maxRestErr = Math.max(maxRestErr, dist(vs.remotes[other.id]!, os.local!));
    }
  }
  check("T2 remote positions agree with owners at rest", maxRestErr < 0.05, `max err ${maxRestErr.toFixed(4)} m`);
  await host.page.screenshot({ path: `${OUT}/02-four-players.png` });

  // ---------- Test 3: simultaneous movement ----------
  const starts = await Promise.all(players.map((p) => snap(p.page)));
  const dirs = [Math.PI, Math.PI / 2, -Math.PI / 2, Math.PI * 0.75]; // all away from the north wall
  await Promise.all(players.map((p, i) => setLook(p.page, dirs[i]!)));
  // Record what Cara sees of Alice every rendered frame while everyone moves. Times are
  // the game's own frame timestamps, so speed = distance / exactly the time it rendered for.
  const watch = players[2]!.page.evaluate(
    ({ id, ms }) =>
      new Promise<Array<{ t: number; x: number; z: number }>>((resolve) => {
        const out: Array<{ t: number; x: number; z: number }> = [];
        const t0 = performance.now();
        const f = () => {
          const s = (window as any).__niddy.snapshot();
          const r = s.remotes[id];
          const last = out[out.length - 1];
          if (r && (!last || s.frameTime - t0 > last.t)) out.push({ t: s.frameTime - t0, x: r.x, z: r.z });
          if (performance.now() - t0 < ms) requestAnimationFrame(f);
          else resolve(out);
        };
        requestAnimationFrame(f);
      }),
    { id: host.id, ms: 2600 },
  );
  await Promise.all(players.map((p) => p.page.keyboard.down("KeyW")));
  await host.page.keyboard.down("ShiftLeft"); // Alice sprints, others walk
  await sleep(1500);
  await Promise.all(players.map((p) => p.page.keyboard.up("KeyW")));
  await host.page.keyboard.up("ShiftLeft");
  const samples = await watch;
  await sleep(700); // let everyone stop and interpolation catch up

  const ends = await Promise.all(players.map((p) => snap(p.page)));
  const moved = players.map((_, i) => dist(starts[i]!.local!, ends[i]!.local!));
  check("T3 every player moved independently", moved.every((d) => d > 3), moved.map((d) => d.toFixed(2)).join(", ") + " m");
  check("T3 sprinting player moved farther than walkers", moved[0]! > Math.max(...moved.slice(1)) * 1.3, `sprint ${moved[0]!.toFixed(2)} m`);

  let maxErr = 0;
  for (const viewer of players) {
    const vs = await snap(viewer.page);
    players.forEach((other, i) => {
      if (other !== viewer) maxErr = Math.max(maxErr, dist(vs.remotes[other.id]!, ends[i]!.local!));
    });
  }
  check("T3 all clients agree on final positions", maxErr < 0.05, `max err ${maxErr.toFixed(4)} m`);
  // Prediction quality. Under heavy load (4-6 software-rendered WebGL pages on one
  // CPU) a client can hitch > 250 ms, which forces a small, smoothed correction;
  // so we require most clients to be (near) correction-free and all corrections small.
  const corr = ends.map((s) => s.local!.corrections);
  const maxCorr = Math.max(...ends.map((s) => s.local!.maxCorrection));
  check(
    "T3 client prediction agrees with server",
    corr.filter((c) => c <= 2).length >= 3 && maxCorr < 0.5,
    `corrections >1 mm per client: ${corr.join(", ")}; largest ${maxCorr.toFixed(4)} m`,
  );

  // Smoothness of Alice as seen by Cara: per-frame step lengths while moving.
  const steps: number[] = [];
  for (let i = 1; i < samples.length; i++) steps.push(Math.hypot(samples[i]!.x - samples[i - 1]!.x, samples[i]!.z - samples[i - 1]!.z));
  const movingSteps = steps.filter((s) => s > 1e-4);
  const frameDts: number[] = [];
  for (let i = 1; i < samples.length; i++) frameDts.push(samples[i]!.t - samples[i - 1]!.t);
  // Normalise by frame time: speed per frame should be ~constant at full sprint.
  const speeds = samples.slice(1).map((s, i) => steps[i]! / Math.max(frameDts[i]!, 1) * 1000).filter((v) => v > 0.5);
  const sorted = [...speeds].sort((a, b) => a - b);
  const med = sorted[Math.floor(sorted.length / 2)] ?? 0;
  const p95 = sorted[Math.floor(sorted.length * 0.95)] ?? 0;
  const avgFrame = frameDts.reduce((a, b) => a + b, 0) / Math.max(frameDts.length, 1);
  check(
    "T3 remote motion smooth (p95 speed within 35% of median)",
    sorted.length >= 12 && p95 < med * 1.35, // sample count depends on test-machine fps
    `${samples.length} frames @ ${avgFrame.toFixed(1)} ms, median ${med.toFixed(2)} m/s, p95 ${p95.toFixed(2)} m/s, moving frames ${movingSteps.length}`,
  );
  await players[2]!.page.screenshot({ path: `${OUT}/03-cara-view-after-move.png` });

  // Jump visible remotely.
  const bob = players[1]!;
  const bobY0 = (await snap(bob.page)).local!.y;
  const jumpWatch = host.page.evaluate(
    ({ id, ms }) =>
      new Promise<number>((resolve) => {
        let maxY = -Infinity;
        const t0 = performance.now();
        const f = () => {
          const r = (window as any).__niddy.snapshot().remotes[id];
          if (r) maxY = Math.max(maxY, r.y);
          if (performance.now() - t0 < ms) requestAnimationFrame(f);
          else resolve(maxY);
        };
        requestAnimationFrame(f);
      }),
    { id: bob.id, ms: 1500 },
  );
  await bob.page.keyboard.down("Space");
  await sleep(80);
  await bob.page.keyboard.up("Space");
  const seenApex = (await jumpWatch) - bobY0;
  await sleep(300);
  const bobAfter = await snap(bob.page);
  check("T3 jump seen by other players", seenApex > 0.8, `apex seen by Alice: +${seenApex.toFixed(2)} m`);
  check("T4 lands back on ground after jump", bobAfter.local!.grounded && Math.abs(bobAfter.local!.y - bobY0) < 0.05);

  // ---------- Test 4: collision ----------
  // Dev walks north into the free-standing wall at z=-10 (face at z=-9.7) for 4 s.
  const dev = players[3]!;
  const devStart = (await snap(dev.page)).local!;
  // Walk to x=0 line first is unnecessary: wall spans x -4..4; steer by yaw toward (0,-12).
  const yawToWall = Math.atan2(-(0 - devStart.x), -(-12 - devStart.z));
  await setLook(dev.page, yawToWall);
  await dev.page.keyboard.down("KeyW");
  await sleep(4500);
  await dev.page.keyboard.up("KeyW");
  await sleep(500);
  const devEnd = (await snap(dev.page)).local!;
  const seenByAlice = (await snap(host.page)).remotes[dev.id]!;
  check("T4 cannot walk through wall (local)", devEnd.z > -9.7 && devEnd.z < -8.9, `z=${devEnd.z.toFixed(2)}`);
  check("T4 server agrees player stopped at wall", Math.abs(seenByAlice.z - devEnd.z) < 0.05, `remote z=${seenByAlice.z.toFixed(2)}`);
  const ys = (await Promise.all(players.map((p) => snap(p.page)))).map((s) => s.local!.y);
  check("T4 nobody fell through the ground", ys.every((y) => y > 0.85 && y < 4), ys.map((y) => y.toFixed(2)).join(", "));
  await dev.page.screenshot({ path: `${OUT}/04-dev-at-wall.png` });

  // ---------- Test 6: capacity ----------
  for (const name of ["Eve", "Finn"]) {
    const p = await openPlayer(browser, name);
    await p.page.fill("#code-input", code);
    await p.page.click("#join-btn");
    await enterGame(p);
    players.push(p);
  }
  const six = await waitFor(async () => (await host.page.textContent("#player-count")) === "6", 5000);
  check("T6 six players in room", six);
  const seventh = await openPlayer(browser, "Gus");
  await seventh.page.fill("#code-input", code);
  await seventh.page.click("#join-btn");
  await seventh.page.waitForFunction(() => (document.getElementById("lobby-error")?.textContent ?? "") !== "", null, { timeout: 5000 });
  const err = await seventh.page.textContent("#lobby-error");
  check("T6 seventh player rejected with clear message", /full/i.test(err ?? ""), `"${err}"`);
  check("T6 seventh player stays in lobby", await seventh.page.isVisible("#lobby"));
  await seventh.page.screenshot({ path: `${OUT}/06-seventh-rejected.png` });
  await seventh.ctx.close();
  check("T6 room unaffected by rejection", (await host.page.textContent("#player-count")) === "6");
  await host.page.screenshot({ path: `${OUT}/06-six-players.png` });

  // ---------- Test 5: disconnect by closing the browser ----------
  const finn = players.pop()!;
  const t0 = Date.now();
  await finn.ctx.close(); // closes the tab/browser for this player
  const hiddenQuickly = await waitFor(async () => {
    const r = (await snap(host.page)).remotes[finn.id];
    return !r || !r.visible;
  }, 15000);
  const hideMs = Date.now() - t0;
  check("T5 closed player disappears for others", hiddenQuickly, `after ${hideMs} ms`);
  const removed = await waitFor(async () => (await host.page.textContent("#player-count")) === "5", 15000);
  check("T5 closed player removed from roster", removed, `after ${Date.now() - t0} ms`);
  // Room still works: Eve moves and Alice sees it.
  const eve = players[players.length - 1]!;
  const eveBefore = (await snap(host.page)).remotes[eve.id]!;
  await setLook(eve.page, Math.PI);
  await eve.page.keyboard.down("KeyW");
  await sleep(800);
  await eve.page.keyboard.up("KeyW");
  await sleep(500);
  const eveAfter = (await snap(host.page)).remotes[eve.id]!;
  check("T5 room still operational after disconnect", dist(eveBefore, eveAfter) > 1.5, `Eve moved ${dist(eveBefore, eveAfter).toFixed(2)} m as seen by Alice`);

  // Leave button (consented leave) returns to lobby and removes player at once.
  const leaver = players.pop()!;
  await leaver.page.click("#leave-btn");
  await leaver.page.waitForSelector("#lobby:not([hidden])", { timeout: 5000 });
  const leftFast = await waitFor(async () => (await host.page.textContent("#player-count")) === "4", 2000);
  check("Leave button returns to lobby and removes player immediately", leftFast);

  for (const p of players) await p.ctx.close();
  await browser.close();
  console.log(failures === 0 ? "\nAll browser checks passed." : `\n${failures} browser check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
