import { Client, type Room } from "@colyseus/sdk";
import {
  ClientMessage,
  ROOM_NAME,
  isValidRoomCode,
  normalizeRoomCode,
  type InputFrame,
  type JoinOptions,
  type NetRoomState,
} from "@niddynight/shared";

export type GameRoom = Room<any, NetRoomState>;

export interface ConnectionEvents {
  /** Fired after every decoded state patch. */
  onState(state: NetRoomState): void;
  /** Connection lost; the SDK is retrying automatically. */
  onDrop(): void;
  onReconnect(): void;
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

  async createRoom(name: string): Promise<GameRoom> {
    const options: JoinOptions = { name };
    return this.adopt(await this.client.create<NetRoomState>(ROOM_NAME, options));
  }

  async joinRoom(rawCode: string, name: string): Promise<GameRoom> {
    const code = normalizeRoomCode(rawCode);
    if (!isValidRoomCode(code)) throw new Error("Room codes are 5 characters, e.g. K7QXM.");
    const options: JoinOptions = { name };
    return this.adopt(await this.client.joinById<NetRoomState>(code, options));
  }

  /** Wire up room events. Call once per joined room. */
  listen(events: ConnectionEvents): void {
    const room = this.room;
    if (!room) throw new Error("Not in a room");
    room.onStateChange((state: NetRoomState) => events.onState(state));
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
