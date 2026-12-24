import { Client, type Room } from "@colyseus/sdk";
import {
  ClientMessage,
  ROOM_NAME,
  ServerMessage,
  isValidRoomCode,
  normalizeRoomCode,
  type InputFrame,
  type JoinOptions,
  type NetRoomState,
  type NoticeMessage,
  type AttackMessage,
  type HitMessage,
  type HurtMessage,
  type RoundEventMessage,
  type ScanResultMessage,
  type SkillCheckMessage,
  type VoiceConfigMessage,
  type VoiceSignalIn,
} from "@niddynight/shared";

export type GameRoom = Room<any, NetRoomState>;

export interface ConnectionEvents {
  /** Fired after every decoded state patch. */
  onState(state: NetRoomState): void;
  /** Connection lost; the SDK is retrying automatically. */
  onDrop(): void;
  onReconnect(): void;
  /** The server refused a prop action. */
  onNotice(msg: NoticeMessage): void;
  onAttack(msg: AttackMessage): void;
  onHurt(msg: HurtMessage): void;
  /** Hunter only: the health of a survivor or decoy they just hit. */
  onHit(msg: HitMessage): void;
  onEvent(msg: RoundEventMessage): void;
  /** Hunter only: Prop Scan result. */
  onScan(msg: ScanResultMessage): void;
  /** A skill check starts (only the survivor doing it receives this). */
  onSkillCheck(msg: SkillCheckMessage): void;
  /** Voice: the peers the server allows a voice connection with right now. */
  onVoicePeers(peers: string[]): void;
  /** Voice: a WebRTC signal relayed from an allowed peer. */
  onVoiceSignal(msg: VoiceSignalIn): void;
  /** Voice: the server's STUN / TURN servers for our connections. */
  onVoiceConfig(msg: VoiceConfigMessage): void;
  /** Hunter proximity level (survivors only). */
  onDread(level: number): void;
  /** Left for good: `consented` is false when kicked or reconnection failed. */
  onLeave(consented: boolean, code: number): void;
}

/** Thin wrapper over the Colyseus SDK: room lifecycle + sending inputs. */
export class NetworkClient {
  private readonly client: Client;
  private room: GameRoom | null = null;
  private leaving = false;

  constructor(endpoint: string) {
    this.client = new Client(endpoint);
  }

  get sessionId(): string {
    return this.room?.sessionId ?? "";
  }

  get roomCode(): string {
    return this.room?.roomId ?? "";
  }

  /** Test hook: ask to be the hunter (honoured only by a server running with TEST_HOOKS=1). */
  preferHunter = false;

  /** Test hook: short round timings (TEST_HOOKS=1 servers only). */
  fastRound = false;
  /** Test hook (?thunder=N with ?fast=1): thunder every N seconds. */
  thunderSeconds = 0;
  /** Test hook (?dog=0): the farm dog sleeps by its kennel. */
  calmDog = false;

  async createRoom(name: string): Promise<GameRoom> {
    const options: JoinOptions = { name, preferHunter: this.preferHunter, fastRound: this.fastRound, ...(this.thunderSeconds > 0 ? { thunderSeconds: this.thunderSeconds } : {}), ...(this.calmDog ? { calmDog: true } : {}) };
    return this.adopt(await this.client.create<NetRoomState>(ROOM_NAME, options));
  }

  async joinRoom(rawCode: string, name: string): Promise<GameRoom> {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) throw new Error("Room codes are 5 characters, e.g. K7QXM.");
    const options: JoinOptions = { name, preferHunter: this.preferHunter };
    return this.adopt(await this.client.joinById<NetRoomState>(code, options));
  }

  /** Wire up room events. Call once per joined room. */
  listen(events: ConnectionEvents): void {
    const room = this.room;
    if (!room) throw new Error("Not in a room");
    room.onStateChange((state: NetRoomState) => events.onState(state));
    room.onMessage(ServerMessage.Notice, (msg: NoticeMessage) => events.onNotice(msg));
    room.onMessage(ServerMessage.Attack, (msg: AttackMessage) => events.onAttack(msg));
    room.onMessage(ServerMessage.Hurt, (msg: HurtMessage) => events.onHurt(msg));
    room.onMessage(ServerMessage.Hit, (msg: HitMessage) => events.onHit(msg));
    room.onMessage(ServerMessage.Event, (msg: RoundEventMessage) => events.onEvent(msg));
    room.onMessage(ServerMessage.Scan, (msg: ScanResultMessage) => events.onScan(msg));
    room.onMessage(ServerMessage.SkillCheck, (msg: SkillCheckMessage) => events.onSkillCheck(msg));
    room.onMessage(ServerMessage.VoicePeers, (msg: string[]) => events.onVoicePeers(Array.isArray(msg) ? msg.filter((x) => typeof x === "string") : []));
    room.onMessage(ServerMessage.VoiceSignal, (msg: VoiceSignalIn) => events.onVoiceSignal(msg));
    room.onMessage(ServerMessage.VoiceConfig, (msg: VoiceConfigMessage) => events.onVoiceConfig(msg));
    room.onMessage(ServerMessage.Dread, (msg: number) => events.onDread(typeof msg === "number" ? msg : 0));
    room.onMessage(ServerMessage.Probe, (id: number) => room.send(ClientMessage.ProbeReply, id));
    room.onDrop(() => events.onDrop());
    room.onReconnect(() => events.onReconnect());
    room.onLeave((code: number) => {
      const consented = this.leaving;
      this.room = null;
      this.leaving = false;
      events.onLeave(consented, code);
    });
  }

  sendInputs(frames: InputFrame[]): void {
    if (frames.length === 0 || !this.room) return;
    this.room.send(ClientMessage.Input, frames);
  }

  /** A small control message (e.g. ready toggle). */
  send(type: string, payload: unknown): void {
    this.room?.send(type, payload);
  }

  ping(cb: (ms: number) => void): void {
    this.room?.ping(cb);
  }

  async leave(): Promise<void> {
    if (!this.room) return;
    this.leaving = true;
    try {
      await this.room.leave(true);
    } catch {
      // Socket may already be gone; onLeave still fires.
    }
  }

  private adopt(room: GameRoom): GameRoom {
    this.room = room;
    this.leaving = false;
    return room;
  }
}

/** Turns SDK/matchmaker errors into messages a player can act on. */
export function describeJoinError(err: unknown, serverUrl: string): string {
  const msg = err instanceof Error ? err.message : String(err);
  if (/locked/i.test(msg)) return "That room is full (6/6 players).";
  if (/not found/i.test(msg)) return "No room with that code. Check the code and try again.";
  if (/failed to fetch|network|ECONNREFUSED|websocket|xhr/i.test(msg) || msg === "" || msg === "undefined") {
    return `Can't reach the game server at ${serverUrl}. Is it running?`;
  }
  return msg;
}
