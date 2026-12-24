import { BALANCE, NO_PROP, STAMINA, type ActionKind, type MicState, type MoveState, type Role, type RolePick, type SurvivorStatus } from "@niddynight/shared";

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
  pick: RolePick = "";
  /** Lobby: in the character lineup (choosing a role), not yet on the farm. */
  lineup = false;
  mic: MicState = "off";
  // team
  health: number = BALANCE.survivor.maxHealth;
  status: SurvivorStatus = "none";
  captures = 0;
  action: ActionKind = "";
  actionProgress = 0;
  protectedUntil = 0;
  abilityReadyTick = 0;
  decoysLeft = 0;
  /** Health of the current disguise (0 in human form); see BALANCE.propHealth. */
  propHealth = 0;
  // server only
  /** Full pool of that disguise, the share of it left (kept after reverting), and whether the last damage went there. */
  propMax = 0;
  propWear = 1;
  poolHit = false;
  /** Tick of the last damage (or rescue / getting up): human health regenerates only well after it. */
  lastHurtTick = -Infinity;
  /** Fractional human health regenerated but not yet whole. */
  regenCarry = 0;
  /** No new disguise before this tick (a disguise just broke). */
  disguiseLockedUntil = 0;
  /** The disguise broke but there was no room to stand up as a human yet: retried every tick. */
  breakPending = false;
  /** Last Global Voice toggle (rate limit). */
  voiceModeTick = -Infinity;
  /** Testing branch: last room-switch toggle (Short timers / time limit; rate limit). */
  settingTick = -Infinity;
  /** Last hunter-proximity level sent to this player, and when. */
  dreadSent = 0;
  dreadSentTick = -Infinity;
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
  /** Driving (body field), and whether it is the pickup rather than the tractor (body field). */
  driving = false;
  truck = false;
  /** On a horse's back: its index + 1, else 0 (body field). */
  riding = 0;
  /** Had their tractor ride this round (team field), and fuel left while driving either vehicle. */
  tractorUsed = false;
  /** Milking a cow (its index in COWS + 1) since `milkSince`; then drinking. */
  milking = 0;
  milkSince = 0;
  drinking = false;
  milkHealth = 0;
  /** For what the hunter is told of their health (seenByHunter). */
  milkSaved = 0;
  seenLoss = 0;
  /** Had their milk this round. */
  milked = false;
  tractorFuel = 0;
  heading = 0;
  tiltX = 0;
  tiltZ = 0;
  tiltVX = 0;
  tiltVZ = 0;
  skillCd = 0;
  skillTicks = 0;
  stun = 0;
  stamina = STAMINA.full;
  winded = false;
  pose = 0;
  poseTicks = 0;
  rollHeld = false;
  jumpHeld = false;
  airJumped = false;
  steer = 0;
  scanTick = 0;
  /** Disguised: the copy's prop flags (PROP_FLAG; mirrored from PropActions). */
  flags = 0;

  /** Body flag: down or carried (a downed survivor is always in human form, so this reveals no decoy). */
  get downed(): boolean {
    return this.status === "downed" || this.status === "carried";
  }

  /** Coarse public status. Never "downed": whether an unseen survivor is up or down is not the hunter's to know. */
  get publicStatus(): string {
    if (this.role === "spectator") return "spectator";
    if (this.role !== "survivor") return "none";
    if (this.status === "active" || this.status === "downed" || this.status === "carried") return "in_play";
    return this.status;
  }
}
