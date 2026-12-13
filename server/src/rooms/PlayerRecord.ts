import { BALANCE, NO_PROP, type ActionKind, type MoveState, type Role, type SurvivorStatus } from "@niddynight/shared";

/**
 * The server's own record of a player: everything the game rules read and
 * write (match, round, combat, abilities work on these). It is NOT synced
 * directly: the room mirrors it each tick into the public PlayerState, the
 * gated TeamState and the gated BodyState, and the VisibilitySystem decides
 * which client receives which of those.
 */
export class PlayerRecord implements MoveState {
  // public
  name = "";
  colorIndex = 0;
  connected = true;
  role: Role = "none";
  alive = true;
  ready = false;
  spawnSeq = 0;
  // team
  health: number = BALANCE.survivor.maxHealth;
  status: SurvivorStatus = "none";
  captures = 0;
  action: ActionKind = "";
  actionProgress = 0;
  protectedUntil = 0;
  abilityReadyTick = 0;
  decoysLeft = 0;
  // body
  x = 0;
  y = 0;
  z = 0;
  vx = 0;
  vy = 0;
  vz = 0;
  yaw = 0;
  pitch = 0;
  grounded = false;
  sprinting = false;
  ack = 0;
  prop: number = NO_PROP;
  heading = 0;
  tiltX = 0;
  tiltZ = 0;
  tiltVX = 0;
  tiltVZ = 0;
  skillCd = 0;
  skillTicks = 0;
  stun = 0;
  scanTick = 0;

  /** Coarse public status. Never "downed": a downed decoy must look like anything else to the hunter. */
  get publicStatus(): string {
    if (this.role === "spectator") return "spectator";
    if (this.role !== "survivor") return "none";
    if (this.status === "active" || this.status === "downed") return "in_play";
    return this.status;
  }
}
