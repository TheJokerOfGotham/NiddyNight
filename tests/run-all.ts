/**
 * Every suite, side by side:  npm run test:all
 *
 *   npm run test:all                    everything (builds once, starts its own servers)
 *   npm run test:all -- --changed       the unit suites, and the others that your changes since master touch
 *   npm run test:all -- unit            one layer: unit, net or browser
 *   npm run test:all -- net-round dog   suites whose name contains one of these
 *   --jobs N    how much runs at once (default: from the processors and the free memory)
 *   --repeat N  each suite N times, to find a check that fails now and then
 *   --no-build  use the builds of the last run
 *   --list      say what would run, and stop
 *
 * Most of a network or browser suite is waiting for the game, in real time, so many fit on one computer. A
 * suite that fails is run once more with nothing next to it. If it passes then, the computer was too busy for
 * it: that is listed under "Passed only alone" so the check can be made sturdier, and doesn't fail the run.
 * Everything a suite printed is in test-artifacts/all/<suite>.log.
 */
import { execFileSync, execSync, spawn, type ChildProcess } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { availableParallelism, freemem } from "node:os";

type Layer = "unit" | "net" | "browser";
interface Suite {
  name: string;
  file: string;
  layer: Layer;
  /** About how long it takes (s): the longest start first. */
  secs: number;
  /** Needs a server to talk to (the others start their own). */
  server?: boolean;
  args?: string[];
  env?: (port: number) => Record<string, string>;
  /** Source files that call for this suite with --changed, besides its own file. */
  touches?: RegExp;
}

const OUT = "test-artifacts/all";
/** What one running suite takes of the jobs. A browser suite draws several players' screens. */
const COST: Record<Layer, number> = { unit: 1, net: 1, browser: 2 };
/** Browser suites at once: they share one graphics card. */
const BROWSERS = 3;

// --------------------------------------------------------------------------- the suites
/** Unit suites are found by their name, so a new one can't be forgotten. */
const units: Suite[] = readdirSync("tests").filter((f) => /-unit\.ts$/.test(f) || f === "map-validation.ts" || f === "physics-sanity.ts")
  .map((f) => ({ name: f.replace(".ts", ""), file: f, layer: "unit", secs: f === "map-validation.ts" ? 35 : 4 }));

const round = (part: string, secs: number): Suite => ({
  name: `net-round-${part}`, file: "net-round.ts", layer: "net", secs, args: [...part], env: (p) => ({ ROUND_PORT: String(p) }),
  touches: /RoundSystem|CombatSystem|HeadJump|headJump|DoorView|doors|placement|InteractionSystem/,
});
const net: Suite[] = [
  round("A", 80), round("B", 70), round("CG", 70), round("D", 60), round("EF", 70),
  { name: "net-lag", file: "net-lag.ts", layer: "net", secs: 90, env: (p) => ({ LAG_PORT: String(p) }), touches: /MotionHistory|PingMeter|CombatSystem|[hH]eadJump/ },
  { name: "net-props", file: "net-props.ts", layer: "net", secs: 90, server: true, env: (p) => ({ LATENCY_PORT: String(p) }), touches: /PropSystem|props\/|physics\// },
  { name: "net-security", file: "net-security.ts", layer: "net", secs: 80, env: (p) => ({ SECURITY_PORT: String(p) }), touches: /VisibilitySystem|AbilitySystem|Tractor|Truck/ },
  { name: "net-chaos", file: "net-chaos.ts", layer: "net", secs: 70, env: (p) => ({ CHAOS_PORT: String(p) }), touches: /AbilitySystem|doors|InteractionSystem|CombatSystem/ },
  { name: "net-lobby", file: "net-lobby.ts", layer: "net", secs: 70, env: (p) => ({ LOBBY_PORT: String(p) }), touches: /MatchSystem|[vV]oice|social|roomCodes/ },
  { name: "net-match", file: "net-match.ts", layer: "net", secs: 45, env: (p) => ({ MATCH_PORT: String(p) }), touches: /MatchSystem|SpawnSystem|HealthSystem|CombatSystem/ },
  { name: "net-truck", file: "net-truck.ts", layer: "net", secs: 50, server: true, touches: /[tT]ruck|TractorSystem/ },
  { name: "net-tractor", file: "net-tractor.ts", layer: "net", secs: 25, server: true, touches: /[tT]ractor/ },
  { name: "net-dog", file: "net-dog.ts", layer: "net", secs: 38, server: true, touches: /[dD]og|GroundAnimal/ },
  { name: "net-cow", file: "net-cow.ts", layer: "net", secs: 31, server: true, touches: /[cC]ow|[mM]ilk/ },
  { name: "net-horse", file: "net-horse.ts", layer: "net", secs: 25, server: true, touches: /[hH]orse|riding|GroundAnimal/ },
  { name: "net-prop-variety", file: "net-prop-variety.ts", layer: "net", secs: 16, server: true, touches: /PropActions|props\// },
  { name: "net-integration", file: "net-integration.ts", layer: "net", secs: 15, server: true, touches: /InputQueue|roomCodes/ },
];

const DRAWING = /client\/src\/(render|world|assets)\/|client\/public\//;
const browser: Suite[] = [
  { name: "browser-match", file: "browser-match.ts", layer: "browser", secs: 100, touches: /client\/src\/ui\/|client\/index\.html|RoundView|RoundSystem|MatchSystem/ },
  { name: "browser-chaos", file: "browser-chaos.ts", layer: "browser", secs: 60, touches: /client\/src\/fx\/|LightView|DoorView|AbilitySystem|client\/src\/ui\/Hud/ },
  { name: "browser-ui", file: "browser-ui.ts", layer: "browser", secs: 65, touches: /client\/src\/(ui|input)\/|client\/index\.html|ServerWake|main\.ts|MenuAudio/ },
  { name: "browser-spectate", file: "browser-spectate.ts", layer: "browser", secs: 56, touches: /client\/src\/ui\/(Hud|styles)|client\/index\.html|RoundSystem/ },
  { name: "browser-props", file: "browser-props.ts", layer: "browser", secs: 51, touches: /props\/|physics\/|PropView|client\/src\/(camera|player)\// },
  { name: "browser-multiplayer", file: "browser-multiplayer.ts", layer: "browser", secs: 50, touches: /client\/src\/(networking|player)\// },
  { name: "browser-voice", file: "browser-voice.ts", layer: "browser", secs: 50, touches: /[vV]oice|social/ },
  { name: "browser-visual", file: "browser-visual.ts", layer: "browser", secs: 35, touches: DRAWING },
  { name: "browser-prop-variety", file: "browser-prop-variety.ts", layer: "browser", secs: 27, touches: /PropFx|PropView|PropActions/ },
];
const ALL = [...units, ...net, ...browser];

// --------------------------------------------------------------------------- what to run
const argv = process.argv.slice(2);
const flag = (name: string): boolean => { const i = argv.indexOf(name); if (i >= 0) argv.splice(i, 1); return i >= 0; };
const count = (name: string, none: number): number => {
  const i = argv.indexOf(name);
  if (i < 0) return none;
  const n = Number(argv.splice(i, 2)[1]);
  if (!Number.isInteger(n) || n < 1) { console.error(`${name} needs a number.`); process.exit(2); }
  return n;
};
const jobsAsked = count("--jobs", 0), repeat = count("--repeat", 1);
const changed = flag("--changed"), noBuild = flag("--no-build"), list = flag("--list");
const unknown = argv.find((a) => a.startsWith("-"));
if (unknown) { console.error(`Unknown option ${unknown}. See the top of tests/run-all.ts.`); process.exit(2); }

/** The suites that the changes since master call for. A source file that no suite names calls for all of them. */
function forChanges(): Suite[] {
  const git = (...a: string[]) => execFileSync("git", a, { encoding: "utf8" }).split("\n").filter(Boolean);
  const base = git("merge-base", "HEAD", "origin/master")[0]!;
  const files = [...git("diff", "--name-only", base), ...git("ls-files", "--others", "--exclude-standard")];
  const source = files.filter((f) => /^(client|server|shared)\/|^tests\/support\/|^package/.test(f) && !f.endsWith(".md"));
  const rest = [...net, ...browser];
  const wide = source.find((f) => !rest.some((s) => s.touches!.test(f)));
  if (wide) { console.log(`${wide} can affect anything: running everything.`); return ALL; }
  return ALL.filter((s) => s.layer === "unit" || files.includes(`tests/${s.file}`) || source.some((f) => s.touches!.test(f)));
}
let suites = changed ? forChanges() : ALL;
if (argv.length > 0) suites = suites.filter((s) => argv.some((a) => a === s.layer || (!["unit", "net", "browser"].includes(a) && s.name.includes(a))));
if (suites.length === 0) { console.error(`No suite matches ${argv.join(" ")}.`); process.exit(2); }
if (repeat > 1) suites = suites.flatMap((s) => Array.from({ length: repeat }, (_, i) => ({ ...s, name: `${s.name}.${i + 1}` })));
suites = [...suites].sort((a, b) => Number(b.layer === "browser") - Number(a.layer === "browser") || b.secs - a.secs);
// Six browser pages or bots hold about half a gigabyte a job: a computer short of memory gets fewer.
const JOBS = Math.max(1, jobsAsked || Math.min(12, availableParallelism(), Math.max(3, Math.floor(freemem() / 2 ** 30 / 0.4))));
if (list) { for (const s of suites) console.log(`${s.name.padEnd(24)} ${s.layer}`); process.exit(0); }

// --------------------------------------------------------------------------- processes
const children = new Set<ChildProcess>();
function stop(p: ChildProcess): void {
  if (p.exitCode !== null || !p.pid) return;
  // With what it started itself: a suite's own server, its browser.
  try { if (process.platform === "win32") execSync(`taskkill /T /F /PID ${p.pid}`, { stdio: "ignore" }); else process.kill(-p.pid); } catch { /* already gone */ }
}
function start(args: string[], env: Record<string, string> = {}, cwd = "."): ChildProcess {
  const p = spawn(process.execPath, args, { cwd, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"], detached: process.platform !== "win32" });
  children.add(p);
  p.once("exit", () => children.delete(p));
  return p;
}
process.on("exit", () => { for (const p of children) stop(p); });
for (const s of ["SIGINT", "SIGTERM"] as const) process.on(s, () => process.exit(130));

/** The first of `n` ports in a row that nothing uses and that haven't been handed out. */
let nextPort = 26000;
async function freePorts(n: number): Promise<number> {
  for (;;) {
    const first = nextPort;
    nextPort += n;
    const open = await Promise.all(Array.from({ length: n }, (_, i) => new Promise<boolean>((resolve) => {
      const probe = createServer().once("error", () => resolve(false)).listen(first + i, () => probe.close(() => resolve(true)));
    })));
    if (open.every(Boolean)) return first;
  }
}
async function answers(url: string): Promise<void> {
  const end = Date.now() + 40000;
  while (!(await fetch(url).then(() => true, () => false))) {
    if (Date.now() > end) throw new Error(`nothing answers on ${url}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
async function gameServer(): Promise<{ p: ChildProcess; url: string }> {
  const port = await freePorts(1);
  const p = start(["server/dist/index.js"], { PORT: String(port), HOST: "127.0.0.1", TEST_HOOKS: "1", SIMULATED_LATENCY_MS: "0" });
  p.stdout!.resume();
  p.stderr!.resume();
  await answers(`http://127.0.0.1:${port}`);
  return { p, url: `ws://127.0.0.1:${port}` };
}

const began = Date.now();
const took = (since: number) => `${Math.round((Date.now() - since) / 1000)} s`;
mkdirSync(OUT, { recursive: true });

// --------------------------------------------------------------------------- builds and servers
const needsBuild = suites.some((s) => s.layer !== "unit");
const needsClient = suites.some((s) => s.layer === "browser");
/** The browser suites share one server: its address is part of the client's build, so its port is fixed. */
const CLIENT_SERVER_PORT = 25999;
if (needsBuild && !noBuild) {
  const run = (cmd: string, env: Record<string, string> = {}) => { try { execSync(cmd, { stdio: "pipe", env: { ...process.env, ...env } }); } catch (e) { console.error(String((e as { stdout?: Buffer }).stdout ?? e)); process.exit(1); } };
  run("npm run build -w @niddynight/shared");
  run("npm run build -w @niddynight/server");
  if (needsClient) run(`npx -w @niddynight/client vite build --logLevel error --outDir ../${OUT}/client --emptyOutDir`, { VITE_SERVER_URL: `ws://127.0.0.1:${CLIENT_SERVER_PORT}` });
  console.log(`Built in ${took(began)}.`);
}
const shared: Record<string, string> = {};
if (needsClient) {
  start(["server/dist/index.js"], { PORT: String(CLIENT_SERVER_PORT), HOST: "127.0.0.1", TEST_HOOKS: "1", SIMULATED_LATENCY_MS: "0" }).once("exit", (code) => {
    if (code) { console.error(`The browser suites' server stopped (${code}). Is port ${CLIENT_SERVER_PORT} in use, by another run?`); process.exit(1); }
  }).stdout!.resume();
  const port = await freePorts(1);
  const site = start(["../node_modules/vite/bin/vite.js", "preview", "--outDir", `../${OUT}/client`, "--port", String(port), "--strictPort", "--host", "127.0.0.1"], {}, "client");
  site.stdout!.resume();
  site.stderr!.resume();
  shared.SERVER_URL = `ws://127.0.0.1:${CLIENT_SERVER_PORT}`;
  shared.CLIENT_URL = `http://127.0.0.1:${port}`;
  await Promise.all([answers(`http://127.0.0.1:${CLIENT_SERVER_PORT}`), answers(shared.CLIENT_URL)]);
}

// --------------------------------------------------------------------------- running them
interface Outcome { ok: boolean; passed: number; problems: string[]; secs: number }
async function run(s: Suite, alone = false): Promise<Outcome> {
  const t0 = Date.now();
  const own = s.server ? await gameServer() : null;
  const env = { ...shared, BUILT_SERVER: "1", TEST_PATIENCE: "3", OUT: `${OUT}/${s.name}`, ...s.env?.(await freePorts(8)), ...(own ? { SERVER_URL: own.url } : {}) };
  const p = start(["--import", "tsx", "--conditions=source", `tests/${s.file}`, ...(s.args ?? [])], env);
  let text = "", late = false;
  p.stdout!.on("data", (d: Buffer) => { text += d.toString(); });
  p.stderr!.on("data", (d: Buffer) => { text += d.toString(); });
  const limit = setTimeout(() => { late = true; stop(p); }, (s.secs * 4 + 120) * 1000);
  const code = await new Promise<number | null>((r) => p.once("close", r));
  clearTimeout(limit);
  if (own) stop(own.p);
  writeFileSync(`${OUT}/${s.name}${alone ? ".alone" : ""}.log`, text);
  const lines = text.split(/\r?\n/);
  const problems = lines.filter((l) => /^FAIL /.test(l));
  if (late) problems.push("took far too long and was stopped");
  else if (code !== 0 && problems.length === 0) problems.push(...lines.filter((l) => /Error/.test(l)).slice(0, 3), `stopped with code ${code}`);
  return { ok: code === 0 && !late, passed: lines.filter((l) => /^PASS /.test(l)).length, problems, secs: (Date.now() - t0) / 1000 };
}

console.log(`${suites.length} suite${suites.length === 1 ? "" : "s"}, ${JOBS} jobs at once.\n`);
const waiting = [...suites], failed: Array<{ s: Suite; first: Outcome }> = [];
let used = 0, browsing = 0, checks = 0;
await new Promise<void>((done) => {
  const next = () => {
    // Browser suites first, since only a few fit; then the longest.
    for (let i = 0; i < waiting.length; i++) {
      const s = waiting[i]!, cost = Math.min(JOBS, COST[s.layer]);
      if (used + cost > JOBS || (s.layer === "browser" && browsing >= BROWSERS)) continue;
      if (s.layer === "browser") browsing++;
      waiting.splice(i--, 1);
      used += cost;
      void run(s).catch((e: unknown): Outcome => ({ ok: false, passed: 0, problems: [String(e)], secs: 0 })).then((r) => {
        used -= cost;
        if (s.layer === "browser") browsing--;
        checks += r.passed;
        console.log(`${r.ok ? "PASS" : "FAIL"}  ${s.name.padEnd(24)} ${String(r.passed).padStart(4)} checks  ${r.secs.toFixed(0).padStart(4)} s`);
        for (const l of r.problems) console.log(`        ${l.slice(0, 260)}`);
        if (!r.ok) failed.push({ s, first: r });
        next();
      });
    }
    if (used === 0 && waiting.length === 0) done();
  };
  next();
});

const busy: typeof failed = [], broken: typeof failed = [];
if (failed.length > 0) console.log("\nOnce more, one at a time:");
for (const f of failed) {
  const r = await run(f.s, true);
  console.log(`${r.ok ? "PASS" : "FAIL"}  ${f.s.name.padEnd(24)} ${String(r.passed).padStart(4)} checks  ${r.secs.toFixed(0).padStart(4)} s`);
  for (const l of r.problems) console.log(`        ${l.slice(0, 260)}`);
  (r.ok ? busy : broken).push(f);
}
if (busy.length > 0) {
  console.log("\nPassed only alone (these checks depend on how busy the computer is, and should be made sturdier):");
  for (const f of busy) for (const l of f.first.problems) console.log(`  ${f.s.name}: ${l.slice(0, 260)}`);
}
console.log(broken.length === 0 ? `\nAll ${suites.length} suites passed, ${checks} checks, in ${took(began)}.` : `\n${broken.length} of ${suites.length} suites FAILED (${broken.map((f) => f.s.name).join(", ")}), in ${took(began)}. Logs: ${OUT}/`);
process.exit(broken.length === 0 ? 0 : 1);
