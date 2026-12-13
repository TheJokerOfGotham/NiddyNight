/** Server configuration from environment variables (see server/.env.example). */
function intFromEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) throw new Error(`Invalid integer for ${name}: ${raw}`);
  return n;
}

export const config = {
  port: intFromEnv("PORT", 2567),
  /** 0.0.0.0 so friends on the LAN can connect; set 127.0.0.1 to keep it local. */
  host: process.env.HOST ?? "0.0.0.0",
  /** Artificial latency (ms) for testing prediction/interpolation. 0 disables. */
  simulatedLatencyMs: intFromEnv("SIMULATED_LATENCY_MS", 0),
  /** Enables test-only join options (e.g. choosing the hunter). Never set in production. */
  testHooks: process.env.TEST_HOOKS === "1",
} as const;
