/** What the network and browser suites share: waiting for a state, and starting a game server. */
import { spawn, type ChildProcess } from "node:child_process";

/**
 * How much longer than usual to wait for something before calling it missing. The runner raises it, because
 * suites that share the computer get their answers later. It never makes a passing check slower.
 */
const PATIENCE = Math.max(1, Number(process.env.TEST_PATIENCE ?? 1) || 1);

/** Wait until `done` holds, up to `ms` (times the patience); the answer is whether it did. A page that is mid-navigation counts as "not yet". */
export async function waitFor(done: () => boolean | Promise<boolean>, ms: number): Promise<boolean> {
  const look = async () => {
    const r = done();
    return typeof r === "boolean" ? r : r.catch(() => false);
  };
  const end = Date.now() + ms * PATIENCE;
  while (Date.now() < end) {
    if (await look()) return true;
    await new Promise((r) => setTimeout(r, 25));
  }
  return look();
}

/** Reads a place until it stays put (a camera glides after a teleport, and on a busy computer it glides late), up to 2 s. */
export async function atRest<T extends { x: number; y: number; z: number }>(read: () => Promise<T>): Promise<T> {
  let at = await read();
  for (const end = Date.now() + 2000; Date.now() < end;) {
    await new Promise((r) => setTimeout(r, 60));
    const next = await read(), moved = Math.hypot(next.x - at.x, next.y - at.y, next.z - at.z);
    at = next;
    if (moved < 0.005) break;
  }
  return at;
}

/** Processor time this process has used (ms). Unlike the clock, it doesn't run while something else has the processor. */
export const cpuMs = (): number => { const u = process.cpuUsage(); return (u.user + u.system) / 1000; };

/** The middle value: one slow run (a busy computer) doesn't move it. */
export const median = (v: readonly number[]): number => [...v].sort((a, b) => a - b)[v.length >> 1] ?? NaN;

/** From source, or with BUILT_SERVER=1 the built one (`npm run build` first), which starts much sooner. */
const SERVER_ARGS = process.env.BUILT_SERVER === "1" ? ["server/dist/index.js"] : ["--import", "tsx", "--conditions=source", "server/src/index.ts"];

/** A game server of the suite's own. `log` receives what it prints. */
export async function startServer(port: number, { latency = 0, hooks = true, log }: { latency?: number; hooks?: boolean; log?: string[] } = {}): Promise<ChildProcess> {
  const server = spawn(process.execPath, SERVER_ARGS, {
    env: { ...process.env, PORT: String(port), HOST: "127.0.0.1", TEST_HOOKS: hooks ? "1" : "0", SIMULATED_LATENCY_MS: String(latency) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let errors = "";
  server.stderr!.on("data", (d: Buffer) => { errors = (errors + d.toString()).slice(-2000); });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { server.kill(); reject(new Error(`the server on port ${port} did not start`)); }, 20000 * PATIENCE);
    // Usually: something else has the port.
    server.once("exit", (code) => { clearTimeout(timer); reject(new Error(`the server on port ${port} stopped (${code}): ${errors}`)); });
    server.stdout!.on("data", (d: Buffer) => { log?.push(d.toString()); if (d.toString().includes("listening")) { clearTimeout(timer); resolve(); } });
  });
  return server;
}
