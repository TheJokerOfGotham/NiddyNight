/**
 * Waiting for a game server that is asleep, offline and on a made-up clock:  npm run test:wake
 *
 * The host stops an idle server and limits how often it may be asked while it starts. Checks what the
 * player is told and when, that the asking is one at a time and spaced out, that it ends, and that
 * asking again works. (That the title screen acts on it: browser-ui.)
 */
import type { ServerStatus } from "../client/src/networking/ServerWake.js";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

// A clock that only moves when told to, with everything that waits for it.
let now = 0, nextId = 1;
const timers = new Map<number, { at: number; run: () => void }>();
const later = (run: () => void, ms: number) => { timers.set(nextId, { at: now + ms, run }); return nextId++; };
performance.now = () => now;
Object.assign(globalThis, { window: { setTimeout: later, clearTimeout: (id: number) => timers.delete(id) } });
const settle = () => new Promise<void>((r) => setImmediate(() => setImmediate(r)));
async function pass(ms: number): Promise<void> {
  const end = now + ms;
  await settle();
  for (;;) {
    const due = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
    if (!due) break;
    now = due[1].at;
    timers.delete(due[0]);
    due[1].run();
    await settle();
  }
  now = end;
}

/** What the host does with a request: how long it takes, then an answer or an error page we may not read. */
let host: () => { ms: number; ok: boolean } = () => ({ ms: 100, ok: true });
let asked: number[] = [], open = 0, most = 0;
globalThis.fetch = (() => {
  const { ms, ok } = host();
  asked.push(now);
  most = Math.max(most, ++open);
  return new Promise((resolve, reject) => later(() => { open--; if (ok) resolve({ ok: true }); else reject(new TypeError("Failed to fetch")); }, ms));
}) as unknown as typeof fetch;

const { ServerWake } = await import("../client/src/networking/ServerWake.js");
function visit() {
  asked = [];
  most = 0;
  const seen: Array<[ServerStatus, number]> = [], w = new ServerWake("wss://game.example");
  w.onStatus((s) => seen.push([s, now]));
  return { w, seen, said: () => seen.map(([s]) => s).join(" ") };
}
/** `ready()`, and what came of it so far. */
const ask = (w: InstanceType<typeof ServerWake>) => { const r: { v?: boolean } = {}; void w.ready().then((v) => { r.v = v; }); return r; };

{
  const { w, said } = visit(), r = ask(w);
  await pass(1000);
  check("an awake server: ready, and nothing is said", r.v === true && said() === "up" && asked.length === 1);
  await pass(60_000);
  const again = ask(w);
  await settle();
  check("asked again soon after: the answer is trusted", again.v === true && asked.length === 1);
  await pass(6 * 60_000);
  const old = ask(w);
  await pass(1000);
  check("after a longer pause it is asked again (the host may have stopped it)", old.v === true && asked.length === 2);
}
{
  const start = now, up = start + 45_000;
  host = () => ({ ms: 200, ok: now >= up });
  const { w, seen, said } = visit(), a = ask(w), b = ask(w);
  await pass(2000);
  const early = said(), at = (seen[1]?.[1] ?? 0) - start;
  await pass(70_000);
  const gaps = asked.slice(1).map((t, i) => t - asked[i]!);
  check("a sleeping server: the player is told to wait, then it goes on by itself", early === "up waiting" && at > 1000 && at < 2000 && a.v === true && b.v === true && said() === "up waiting up", said());
  check("...asked one at a time, seconds apart, ever more slowly", most === 1 && gaps.every((g, i) => g >= 3000 && g >= (gaps[i - 1] ?? 0)) && asked.length < 10, `${asked.length} requests, ${gaps.map((g) => (g / 1000).toFixed(1)).join(", ")} s apart`);
}
{
  host = () => ({ ms: 40_000, ok: true });
  const { w, said } = visit(), r = ask(w);
  await pass(41_000);
  check("a host that holds the request until the server is up: one request does it", r.v === true && asked.length === 1 && said() === "up waiting up");
}
{
  host = () => ({ ms: 200, ok: false });
  const { w, said } = visit(), start = now, r = ask(w);
  let gaveUp = 0;
  for (; r.v === undefined && now - start < 20 * 60_000;) { await pass(5000); gaveUp = now - start; }
  const tries = asked.length;
  await pass(5 * 60_000);
  check("no server at all: it says so after a few minutes, and stops asking", r.v === false && said() === "up waiting down" && gaveUp > 120_000 && gaveUp < 300_000 && asked.length === tries, `gave up after ${Math.round(gaveUp / 1000)} s and ${tries} requests`);
  host = () => ({ ms: 200, ok: true });
  const again = ask(w);
  await pass(1000);
  check("trying again then works", again.v === true && said() === "up waiting down up", said());
}

console.log(failures === 0 ? "\nAll server-wake checks passed." : `\n${failures} server-wake check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
