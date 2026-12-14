import { voiceAllowed, type MatchPhase, type Role } from "@niddynight/shared";

export interface VoiceMember {
  role: Role;
  connected: boolean;
}

/**
 * Who may have a voice connection with whom: the server's authority over voice
 * chat. Audio itself goes peer to peer (WebRTC), never through the server; the
 * server only relays the signalling, and only between pairs allowed right now:
 *  - lobby, countdown and results: everyone;
 *  - during a round: teammates (survivors with survivors), unless Global Voice
 *    is on, when everyone hears everyone.
 * Each client is sent its own list whenever it changes; a pair that loses
 * permission disappears from both lists, both ends drop the connection, and a
 * new one can't be negotiated because its offers are no longer relayed. (A
 * client that ignored the change still loses the connection: the honest end
 * closes it.)
 */
export class VoiceSystem {
  private readonly peers = new Map<string, Set<string>>();
  /** Last list sent to each player, as a stable key; absent = never sent (or reconnected). */
  private readonly sent = new Map<string, string>();
  private dirty = true;
  private lastPhase: MatchPhase | "" = "";
  private lastGlobal = false;

  /** Something about the roster changed (join, leave, drop, reconnect, roles). */
  invalidate(): void {
    this.dirty = true;
  }

  /** The player reconnected: re-send their list even if unchanged. */
  resend(id: string): void {
    this.sent.delete(id);
    this.dirty = true;
  }

  forget(id: string): void {
    this.peers.delete(id);
    this.sent.delete(id);
    this.dirty = true;
  }

  /** May `from` signal `to` right now? */
  allowed(from: string, to: string): boolean {
    return from !== to && (this.peers.get(from)?.has(to) ?? false);
  }

  /** Current peers of a player (tests). */
  peersOf(id: string): string[] {
    return [...(this.peers.get(id) ?? [])].sort();
  }

  /**
   * Recomputes the pairs if anything changed and sends each player whose list
   * changed their new list. Cheap: nothing happens on a tick where nothing changed.
   */
  update(phase: MatchPhase, global: boolean, members: ReadonlyMap<string, VoiceMember>, send: (id: string, peers: string[]) => void): void {
    if (!this.dirty && phase === this.lastPhase && global === this.lastGlobal) return;
    this.dirty = false;
    this.lastPhase = phase;
    this.lastGlobal = global;
    for (const [id, m] of members) {
      let set = this.peers.get(id);
      if (!set) this.peers.set(id, (set = new Set()));
      set.clear();
      if (!m.connected) continue;
      for (const [other, o] of members) {
        if (other !== id && o.connected && voiceAllowed(phase, m.role, o.role, global)) set.add(other);
      }
    }
    for (const id of this.peers.keys()) if (!members.has(id)) this.peers.delete(id);
    for (const [id, set] of this.peers) {
      const list = [...set].sort();
      const key = list.join(",");
      if (this.sent.get(id) === key) continue;
      this.sent.set(id, key);
      send(id, list);
    }
  }
}
