/**
 * The game server may be asleep: a free host stops it when nobody plays, and the next request
 * starts it again, which takes about a minute. Until then the host answers by itself (429, 502)
 * or holds the request, and it limits how often a sleeping server may be asked. So: one request
 * at a time, spaced out, for as long as a start can take.
 */

/** "waiting": no answer yet, still asking. "down": gave up; `ready()` asks again. */
export type ServerStatus = "up" | "waiting" | "down";

/** Pauses between tries (ms), the last one repeated. */
const PAUSES = [3000, 6000, 10000];
/** How long a sleeping server gets before we call it unreachable. */
const PATIENCE_MS = 180_000;
/** One try: longer than a start, since the host may hold the request until the server is up. */
const TRY_MS = 90_000;
/** An awake server answers well within this; only then is there anything to say. */
const QUIET_MS = 1500;
/** An answer this recent is trusted (the host waits much longer before stopping an idle server). */
const FRESH_MS = 5 * 60_000;

export class ServerWake {
  private readonly http: string;
  private asking: Promise<boolean> | null = null;
  private answeredAt = -Infinity;
  private listener: (s: ServerStatus) => void = () => {};
  private status: ServerStatus = "up";

  constructor(serverUrl: string) {
    this.http = serverUrl.replace(/^ws/, "http");
  }

  /** Called with the current status now, and on every change. */
  onStatus(listener: (s: ServerStatus) => void): void {
    this.listener = listener;
    listener(this.status);
  }

  /** Resolves once the server answers (at once if it just did), or false when it didn't in all that time. */
  ready(): Promise<boolean> {
    if (performance.now() - this.answeredAt < FRESH_MS) return Promise.resolve(true);
    this.asking ??= this.ask().finally(() => { this.asking = null; });
    return this.asking;
  }

  private async ask(): Promise<boolean> {
    const start = performance.now();
    const quiet = window.setTimeout(() => this.set("waiting"), QUIET_MS);
    let up = await this.answers();
    for (let i = 0; !up && performance.now() - start < PATIENCE_MS; i++) {
      await new Promise((r) => window.setTimeout(r, PAUSES[Math.min(i, PAUSES.length - 1)]));
      up = await this.answers();
    }
    window.clearTimeout(quiet);
    if (up) this.answeredAt = performance.now();
    this.set(up ? "up" : "down");
    return up;
  }

  /** Only the game server lets us read its answer (CORS): the host's own error pages fail here. */
  private async answers(): Promise<boolean> {
    try {
      return (await fetch(this.http, { cache: "no-store", signal: AbortSignal.timeout(TRY_MS) })).ok;
    } catch {
      return false;
    }
  }

  private set(s: ServerStatus): void {
    if (s === this.status) return;
    this.status = s;
    this.listener(s);
  }
}
