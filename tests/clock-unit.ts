/**
 * The client's server clock (client/src/networking/ServerClock.ts): the timeline remote players
 * are interpolated on. Offline, simulated time.
 *   npm run test:clock
 *
 * The regression this guards: a busy main thread holds state messages and then handles them in
 * a burst, so each one looks late by the stall. The clock used to snap on any sample more than
 * 250 ms off, throwing every remote player back ~250 ms of motion (and forward again), seen as
 * uneven remote motion under a contended GPU.
 */
import { FIXED_DT_MS } from "@niddynight/shared";
import { ServerClock } from "../client/src/networking/ServerClock.js";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};

/** Server ticks at 60 Hz, a state patch every `patchEvery` ticks, arriving `latency` ms later. */
function scenario(opts: { stallAt?: number; stallMs?: number; shiftAt?: number; shiftMs?: number; seconds?: number }) {
  const clock = new ServerClock();
  const latency = 50, patchEvery = 3, frameMs = 1000 / 60;
  const seconds = opts.seconds ?? 6;
  const renders: Array<[number, number]> = []; // [local time, render time]
  let tick = 0;
  // Messages waiting to be handled: [tick, arrival time].
  const queue: Array<[number, number]> = [];
  let stalledUntil = -1;
  for (let now = 0; now < seconds * 1000; now += frameMs) {
    // The server advances; a patch leaves every `patchEvery` ticks (its timeline may jump: a server change).
    while (tick * FIXED_DT_MS < now) {
      tick++;
      if (tick % patchEvery === 0) {
        const shift = opts.shiftAt !== undefined && now >= opts.shiftAt ? opts.shiftMs! : 0;
        queue.push([tick + Math.round(shift / FIXED_DT_MS), now + latency]);
      }
    }
    if (opts.stallAt !== undefined && stalledUntil < 0 && now >= opts.stallAt) stalledUntil = now + opts.stallMs!;
    if (now < stalledUntil) continue; // main thread busy: no messages handled, no frames
    // Everything that has arrived is handled now (a burst after a stall).
    while (queue.length && queue[0]![1] <= now) clock.onServerTick(queue.shift()![0], now);
    renders.push([now, clock.renderTime(now)]);
  }
  return { clock, renders };
}
/** Largest |render-time advance − local-time advance| between consecutive frames (ms). */
function worstJump(renders: Array<[number, number]>, from = 1500): number {
  let worst = 0;
  for (let i = 1; i < renders.length; i++) {
    if (renders[i]![0] < from) continue;
    const local = renders[i]![0] - renders[i - 1]![0];
    const render = renders[i]![1] - renders[i - 1]![1];
    worst = Math.max(worst, Math.abs(render - local));
  }
  return worst;
}

// Steady delivery: no snaps, render time advances with local time (within the 5% slew).
{
  const { clock, renders } = scenario({});
  check("steady delivery: the clock never snaps", clock.snaps === 0, `${clock.snaps} snaps`);
  check("steady delivery: render time follows local time smoothly", worstJump(renders) < 2, `worst frame deviation ${worstJump(renders).toFixed(2)} ms`);
}

// A main-thread stall: messages held 400 ms, then handled in one burst, all looking late.
for (const stallMs of [300, 400, 900]) {
  const { clock, renders } = scenario({ stallAt: 3000, stallMs });
  const jump = worstJump(renders);
  // Across the stall itself local time leaps stallMs and render time with it (same frame-to-frame
  // relation); what must not happen is render time moving far off local time: a snap.
  check(`a ${stallMs} ms stall (burst of late messages) doesn't snap the clock`, clock.snaps === 0, `${clock.snaps} snaps`);
  check(`after a ${stallMs} ms stall remote time doesn't jump back or forward`, jump < stallMs * 0.05 + 2, `worst frame deviation ${jump.toFixed(1)} ms (slew allows ${(stallMs * 0.05).toFixed(0)})`);
}

// The server's timeline really moves (a different server after a reconnect): still snaps.
{
  const { clock } = scenario({ shiftAt: 3000, shiftMs: -2000 });
  check("a lasting shift later (timeline moved back 2 s) snaps once it persists", clock.snaps === 1, `${clock.snaps} snaps`);
}
{
  const { clock, renders } = scenario({ shiftAt: 3000, shiftMs: 2000 });
  const snapAt = renders.findIndex(([t, r], i) => i > 0 && t > 3000 && r - renders[i - 1]![1] > 1000);
  check("a shift earlier (timeline moved ahead 2 s) snaps at once", clock.snaps === 1 && snapAt >= 0 && renders[snapAt]![0] < 3000 + 200, `${clock.snaps} snaps, at ${snapAt >= 0 ? renders[snapAt]![0].toFixed(0) : "never"} ms`);
}

if (failures) {
  console.log(`\n${failures} clock check(s) FAILED.`);
  process.exit(1);
}
console.log("\nAll clock checks passed.");
