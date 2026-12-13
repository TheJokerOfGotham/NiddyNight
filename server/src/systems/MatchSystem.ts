import { BALANCE, DEFAULT_TIMING, type MatchPhase, type Role, type RoundTiming, type SurvivorStatus } from "@niddynight/shared";

/** The fields of a player the match logic reads and writes (the room's PlayerState has them all). */
export interface MatchPlayer {
  role: Role;
  ready: boolean;
  alive: boolean;
  health: number;
  status: SurvivorStatus;
  captures: number;
}

export type RoundResult = "escaped" | "all_captured" | "time_up" | "hunter_left" | "not_enough_players";
export type Winner = "survivors" | "hunter" | "none";

export type MatchEvent =
  | { kind: "countdown" }
  | { kind: "countdown_cancelled" }
  | { kind: "start"; hunter: string; survivors: string[] }
  | { kind: "released" }
  | { kind: "end"; result: RoundResult; winner: Winner }
  | { kind: "reset" };

/**
 * Round lifecycle for one private room. Pure logic (no networking), so the
 * rules are unit-tested directly:
 *
 *   lobby ─all ready, ≥ minPlayers─► countdown (3 s) ─► preparation (20 s: hunter held)
 *     ▲            └─ someone unready / leaves ─┘              │
 *     │                                                         ▼
 *     └── ended (results, 10 s) ◄── active (9 min: objectives, capture, rescue, escape)
 *
 * Exactly one hunter per round, chosen at random among the players who have
 * been hunter the fewest times in this room. Roles never change mid-round.
 *
 * A round ends when no survivor is left in play (all escaped, captured or
 * eliminated), when time runs out, when the hunter leaves, or when fewer than
 * 2 players remain. Survivors win if at least one of them escaped (or the
 * hunter left); otherwise the hunter wins.
 */
export class MatchSystem {
  phase: MatchPhase = "lobby";
  phaseEndsTick = 0;
  round = 0;
  result: RoundResult | "" = "";
  winner: Winner | "" = "";
  hunter = "";
  /** Tick the current round started (preparation start), and its length once over. */
  roundStartTick = 0;
  roundSeconds = 0;
  escapedCount = 0;
  capturedCount = 0;
  /** Times each session has been hunter in this room. */
  private readonly hunterCount = new Map<string, number>();

  /** Rounds this session has hunted in this room (lobby roster). */
  huntsOf(id: string): number {
    return this.hunterCount.get(id) ?? 0;
  }

  constructor(
    private readonly rng: () => number = Math.random,
    readonly timing: RoundTiming = DEFAULT_TIMING,
  ) {}

  /** Objectives, capture, rescue and escape are live. */
  get active(): boolean {
    return this.phase === "active";
  }

  /** A round is underway (preparation or active). */
  get inRound(): boolean {
    return this.phase === "preparation" || this.phase === "active";
  }

  /** Why a match can't start right now, or null if it can. */
  startBlocker(players: ReadonlyMap<string, MatchPlayer>): string | null {
    if (this.phase !== "lobby" && this.phase !== "countdown") return "match in progress";
    if (players.size < BALANCE.match.minPlayers) return `need at least ${BALANCE.match.minPlayers} players`;
    for (const p of players.values()) if (!p.ready) return "not everyone is ready";
    return null;
  }

  /** Role for someone joining now. */
  roleForNewcomer(): Role {
    return this.inRound || this.phase === "ended" ? "spectator" : "none";
  }

  /**
   * Advances the match. Mutates players' role/ready/alive/health/status on
   * start and reset; the room applies spawns and forms for the returned events.
   * `preferredHunter` (test hook) wins the draw.
   */
  tick(tick: number, players: ReadonlyMap<string, MatchPlayer>, preferredHunter?: string): MatchEvent[] {
    const events: MatchEvent[] = [];
    switch (this.phase) {
      case "lobby":
        if (this.startBlocker(players) === null) {
          this.phase = "countdown";
          this.phaseEndsTick = tick + BALANCE.match.countdownTicks;
          events.push({ kind: "countdown" });
        }
        break;
      case "countdown":
        if (this.startBlocker(players) !== null) {
          this.phase = "lobby";
          this.phaseEndsTick = 0;
          events.push({ kind: "countdown_cancelled" });
        } else if (tick >= this.phaseEndsTick) {
          events.push(this.start(tick, players, preferredHunter));
        }
        break;
      case "preparation":
      case "active": {
        const end = this.endCondition(players);
        if (end) {
          events.push(this.end(tick, players, end));
        } else if (tick >= this.phaseEndsTick) {
          if (this.phase === "preparation") {
            this.phase = "active";
            this.phaseEndsTick = tick + this.timing.roundTicks;
            events.push({ kind: "released" });
          } else {
            events.push(this.end(tick, players, "time_up"));
          }
        }
        break;
      }
      case "ended":
        if (tick >= this.phaseEndsTick) {
          this.phase = "lobby";
          this.phaseEndsTick = 0;
          this.result = "";
          this.winner = "";
          this.hunter = "";
          for (const p of players.values()) {
            p.role = "none";
            p.ready = false;
            p.alive = true;
            p.health = BALANCE.survivor.maxHealth;
            p.status = "none";
            p.captures = 0;
          }
          events.push({ kind: "reset" });
        }
        break;
    }
    return events;
  }

  /** Picks the hunter: uniformly among the players who have hunted least in this room. */
  pickHunter(ids: string[], preferred?: string): string {
    if (preferred && ids.includes(preferred)) return preferred;
    const least = Math.min(...ids.map((id) => this.hunterCount.get(id) ?? 0));
    const pool = ids.filter((id) => (this.hunterCount.get(id) ?? 0) === least);
    return pool[Math.min(pool.length - 1, Math.floor(this.rng() * pool.length))]!;
  }

  /** A player left the room for good (their hunter count is forgotten too). */
  forget(id: string): void {
    this.hunterCount.delete(id);
  }

  private start(tick: number, players: ReadonlyMap<string, MatchPlayer>, preferred?: string): MatchEvent {
    const ids = [...players.keys()].sort();
    const hunter = this.pickHunter(ids, preferred);
    this.hunterCount.set(hunter, (this.hunterCount.get(hunter) ?? 0) + 1);
    this.hunter = hunter;
    this.phase = "preparation";
    this.phaseEndsTick = tick + this.timing.preparationTicks;
    this.roundStartTick = tick;
    this.result = "";
    this.winner = "";
    this.round++;
    for (const [id, p] of players) {
      p.role = id === hunter ? "hunter" : "survivor";
      p.status = id === hunter ? "none" : "active";
      p.alive = true;
      p.health = BALANCE.survivor.maxHealth;
      p.captures = 0;
      p.ready = false;
    }
    return { kind: "start", hunter, survivors: ids.filter((id) => id !== hunter) };
  }

  private end(tick: number, players: ReadonlyMap<string, MatchPlayer>, result: RoundResult): MatchEvent {
    const survivors = [...players.values()].filter((p) => p.role === "survivor");
    this.escapedCount = survivors.filter((p) => p.status === "escaped").length;
    this.capturedCount = survivors.filter((p) => p.status === "captured" || p.status === "eliminated").length;
    const winner: Winner = result === "hunter_left" || this.escapedCount > 0 ? "survivors"
      : result === "not_enough_players" ? "none"
      : "hunter";
    this.phase = "ended";
    this.result = result;
    this.winner = winner;
    this.roundSeconds = Math.round((tick - this.roundStartTick) / 60);
    this.phaseEndsTick = tick + this.timing.endedHoldTicks;
    return { kind: "end", result, winner };
  }

  private endCondition(players: ReadonlyMap<string, MatchPlayer>): RoundResult | null {
    if (!players.has(this.hunter)) return "hunter_left";
    const survivors = [...players.values()].filter((p) => p.role === "survivor");
    if (survivors.length === 0) return "not_enough_players";
    const inPlay = survivors.filter((p) => p.status === "active" || p.status === "downed");
    if (inPlay.length === 0) return survivors.some((p) => p.status === "escaped") ? "escaped" : "all_captured";
    return null;
  }
}
