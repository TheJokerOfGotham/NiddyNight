import { BALANCE, DEFAULT_TIMING, type MatchPhase, type Role, type RolePick, type RoundTiming, type SurvivorStatus } from "@niddynight/shared";

/** The fields of a player the match logic reads and writes (the room's PlayerState has them all). */
export interface MatchPlayer {
  role: Role;
  /** Lobby role choice ("" = not chosen yet). Exactly one player may pick "hunter". */
  pick: RolePick;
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
 * Players choose their own role in the lobby (`pickRole`): survivor, or the
 * single hunter slot. A match starts only when everyone has chosen, exactly one
 * player chose hunter, and everyone is ready. Roles never change mid-round.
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
    _rng: () => number = Math.random, // unused since roles are picked by players; kept so callers needn't change
    /** Testing branch: not readonly; the room's switches replace it between rounds. */
    public timing: RoundTiming = DEFAULT_TIMING,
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
    let hunters = 0;
    for (const p of players.values()) {
      if (p.pick === "") return "not everyone has picked a role";
      if (p.pick === "hunter") hunters++;
    }
    if (hunters === 0) return "nobody picked Hunter";
    if (hunters > 1) return "more than one Hunter"; // never reached through pickRole; kept as a hard guard
    for (const p of players.values()) if (!p.ready) return "not everyone is ready";
    return null;
  }

  /** Session id of the player holding the hunter pick, or "". */
  hunterPick(players: ReadonlyMap<string, MatchPlayer>): string {
    for (const [id, p] of players) if (p.pick === "hunter") return id;
    return "";
  }

  /**
   * A player asks for a role. Server-side and sequential (the room handles one
   * message at a time), so of two simultaneous Hunter requests the first wins
   * and the second is told the slot is taken. Only in the lobby / countdown.
   */
  pickRole(players: ReadonlyMap<string, MatchPlayer>, id: string, want: Exclude<RolePick, "">): "ok" | "hunter_taken" | "role_locked" | "invalid" {
    const p = players.get(id);
    if (!p) return "invalid";
    if (this.phase !== "lobby" && this.phase !== "countdown") return "role_locked";
    if (want === "hunter") {
      const holder = this.hunterPick(players);
      if (holder !== "" && holder !== id) return "hunter_taken";
    }
    p.pick = want;
    return "ok";
  }

  /** Role for someone joining now. */
  roleForNewcomer(): Role {
    return this.inRound || this.phase === "ended" ? "spectator" : "none";
  }

  /**
   * Advances the match. Mutates players' role/ready/alive/health/status on
   * start and reset; the room applies spawns and forms for the returned events.
   */
  tick(tick: number, players: ReadonlyMap<string, MatchPlayer>): MatchEvent[] {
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
          events.push(this.start(tick, players));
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
            // Testing branch: no time limit (roundTicks 0): phaseEndsTick holds the release tick, so clients can count up.
            this.phaseEndsTick = this.timing.roundTicks > 0 ? tick + this.timing.roundTicks : tick;
            events.push({ kind: "released" });
          } else if (this.timing.roundTicks > 0) {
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
            // Role picks carry over to the next match (anyone can change theirs); mid-round joiners still have to pick.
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

  /** A player left the room for good (their hunter count is forgotten too). */
  forget(id: string): void {
    this.hunterCount.delete(id);
  }

  private start(tick: number, players: ReadonlyMap<string, MatchPlayer>): MatchEvent {
    const ids = [...players.keys()].sort();
    const hunter = this.hunterPick(players); // startBlocker guaranteed exactly one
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
    const inPlay = survivors.filter((p) => p.status === "active" || p.status === "downed" || p.status === "carried");
    if (inPlay.length === 0) return survivors.some((p) => p.status === "escaped") ? "escaped" : "all_captured";
    return null;
  }
}
