import { ClientMessage, VOICE, type MicState, type VoiceSignalIn, type VoiceSignalOut } from "@niddynight/shared";

/** How the voice module talks to the server (signalling only: audio goes peer to peer). */
export interface VoiceTransport {
  send(type: string, payload: unknown): void;
}

interface Peer {
  id: string;
  pc: RTCPeerConnection;
  sender: RTCRtpSender | null;
  audio: HTMLAudioElement;
  /** This side makes the offer (the lower session id), so the two ends never both offer. */
  offerer: boolean;
  /** Remote ICE candidates that arrived before the remote description. */
  pendingIce: RTCIceCandidateInit[];
  /** Local candidates waiting to be sent in one batch. */
  iceOut: string[];
  iceTimer: number;
  /** When this connection was (re)started, for the connect timeout. */
  startedAt: number;
  connected: boolean;
  /** Speaking meter. */
  analyser: AnalyserNode | null;
  source: MediaStreamAudioSourceNode | null;
  level: number;
}

/** Per-peer state for the HUD and tests. */
export interface VoicePeerInfo {
  id: string;
  state: RTCPeerConnectionState;
  connected: boolean;
  speaking: boolean;
  mutedByMe: boolean;
  /** Playback volume of this peer (0 when muted by us). */
  volume: number;
}

const ICE_BATCH_MS = 120;
/**
 * Offer / answer not exchanged this long after (re)starting: start over (a signal was lost,
 * e.g. the offer arrived before the other end was told it may talk to us).
 */
const SIGNAL_TIMEOUT_MS = 8_000;
/**
 * Offer and answer exchanged but still not connected this long: start over. Generous on
 * purpose: ICE across the internet (STUN, TURN) can take a while, and a connection that
 * really can't work reports "failed" by itself. Restarting too early kept slow pairs
 * "connecting" forever.
 */
const CONNECT_TIMEOUT_MS = 45_000;
/** "disconnected" this long: start over (it often recovers on its own first). */
const DISCONNECTED_GRACE_MS = 4_000;
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 8_000;
/** Speaking threshold (RMS of the analyser's time-domain samples). */
const SPEAKING_RMS = 0.02;

/**
 * Voice chat over WebRTC: one peer connection per allowed peer (a full mesh,
 * at most 5 per player). Colyseus only carries the signalling; the server says
 * who we may connect to (`setPeers`) and relays offers / answers / ICE only
 * between allowed pairs, so team-only voice is enforced by the server.
 *
 *  - The microphone is asked for once. Without one (refused, missing, busy)
 *    the player still hears everyone; their mic shows as blocked.
 *  - Muting replaces the outgoing track with nothing (no audio is sent at
 *    all, no renegotiation); echo cancellation, noise suppression and auto
 *    gain are on, our own voice is never played back, and Opus is capped at
 *    32 kbit/s per peer.
 *  - Changing who we may talk to (Global Voice, a round starting or ending)
 *    only opens or closes the affected connections; the rest keep running.
 *  - Connections that fail or never connect are restarted with backoff while
 *    the pair is still allowed; leaving closes everything and stops the mic.
 */
export class VoiceChat {
  private readonly peers = new Map<string, Peer>();
  private readonly retryAt = new Map<string, number>();
  private readonly retryDelay = new Map<string, number>();
  private readonly mutedPeers = new Set<string>();
  private allowed = new Set<string>();
  private stream: MediaStream | null = null;
  private track: MediaStreamTrack | null = null;
  private _mic: MicState = "off";
  private _muted = false;
  private _volume = 1;
  private meterCtx: AudioContext | null = null;
  private localAnalyser: AnalyserNode | null = null;
  private readonly samples = new Float32Array(256);
  private meterClock = 0;
  private localLevel = 0;
  private started = false;
  private disposed = false;
  /** Fired when something the HUD shows changed (peers, mic, speaking). */
  onChange: () => void = () => {};

  constructor(
    private readonly net: VoiceTransport,
    private readonly selfId: () => string,
    private iceServers: RTCIceServer[],
  ) {}

  /**
   * The server's STUN / TURN list (sent on join and on reconnect). Used by connections
   * made from now on; a pair that isn't connected yet starts over with it.
   */
  setIceServers(list: RTCIceServer[]): void {
    const changed = JSON.stringify(list) !== JSON.stringify(this.iceServers);
    this.iceServers = list;
    if (!changed || this.disposed) return;
    for (const p of [...this.peers.values()]) if (!p.connected) this.restart(p.id);
  }

  get mic(): MicState {
    return this._mic;
  }

  get muted(): boolean {
    return this._muted;
  }

  get volume(): number {
    return this._volume;
  }

  /** Asks for the microphone (once) and reports its state. Hearing others works either way. */
  async start(): Promise<void> {
    if (this.started || this.disposed) return;
    this.started = true;
    try {
      if (!navigator.mediaDevices?.getUserMedia) throw new Error("no getUserMedia");
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
        video: false,
      });
      if (this.disposed) { stream.getTracks().forEach((t) => t.stop()); return; }
      this.stream = stream;
      this.track = stream.getAudioTracks()[0] ?? null;
      if (!this.track) throw new Error("no audio track");
      // A device unplugged mid-game: mic blocked, keep listening.
      this.track.addEventListener("ended", () => { this.track = null; this.setMic("blocked"); this.applyTrack(); });
      this.localAnalyser = this.meter(stream);
      this.setMic(this._muted ? "muted" : "live");
      this.applyTrack();
    } catch {
      this.setMic("blocked");
    }
  }

  /** Mute / unmute our own microphone. Returns the new muted state. */
  toggleMute(): boolean {
    this.setMuted(!this._muted);
    return this._muted;
  }

  setMuted(muted: boolean): void {
    this._muted = muted;
    if (this.track) this.setMic(muted ? "muted" : "live");
    this.applyTrack();
    this.onChange();
  }

  /** Silence one player for us only (their audio still arrives; we just don't play it). */
  setPeerMuted(id: string, muted: boolean): void {
    if (muted) this.mutedPeers.add(id); else this.mutedPeers.delete(id);
    const p = this.peers.get(id);
    if (p) p.audio.volume = muted ? 0 : this._volume;
    this.onChange();
  }

  isPeerMuted(id: string): boolean {
    return this.mutedPeers.has(id);
  }

  setVolume(v: number): void {
    this._volume = Math.min(1, Math.max(0, v));
    for (const p of this.peers.values()) p.audio.volume = this.mutedPeers.has(p.id) ? 0 : this._volume;
  }

  /** The server's authoritative list of who we may talk to right now. */
  setPeers(list: string[]): void {
    if (this.disposed) return;
    this.allowed = new Set(list.filter((id) => id !== this.selfId()));
    for (const id of [...this.peers.keys()]) if (!this.allowed.has(id)) this.close(id, true);
    for (const id of this.allowed) {
      if (!this.peers.has(id) && this.isOfferer(id)) void this.connect(id);
    }
    this.onChange();
  }

  /** A signal relayed by the server from an allowed peer. */
  onSignal(msg: VoiceSignalIn): void {
    if (this.disposed || !msg || typeof msg.from !== "string") return;
    const id = msg.from;
    if (msg.kind === "bye") {
      // The other end hung up (or restarts): drop ours; the offerer starts again if still allowed.
      this.close(id, false);
      if (this.allowed.has(id) && this.isOfferer(id)) this.scheduleRetry(id, RETRY_MIN_MS);
      return;
    }
    if (!this.allowed.has(id)) return; // never accept a connection the server didn't allow us
    if (msg.kind === "offer") void this.answer(id, msg.sdp);
    else if (msg.kind === "answer") void this.accept(id, msg.sdp);
    else if (msg.kind === "ice") this.addIce(id, msg.candidates);
  }

  /** Our own connection to the server came back: rebuild every voice connection. */
  reconnected(): void {
    for (const id of [...this.peers.keys()]) this.close(id, true);
    this.allowed.clear(); // the server re-sends our list
    this.onChange();
  }

  /** Per frame: restarts, timeouts and the speaking meters (10 times a second). */
  update(dt: number): void {
    if (this.disposed) return;
    const now = performance.now();
    for (const [id, at] of this.retryAt) {
      if (now < at) continue;
      this.retryAt.delete(id);
      if (this.allowed.has(id) && !this.peers.has(id) && this.isOfferer(id)) void this.connect(id);
    }
    for (const p of this.peers.values()) {
      if (p.connected) continue;
      const signalled = p.pc.remoteDescription !== null && p.pc.localDescription !== null;
      if (now - p.startedAt > (signalled ? CONNECT_TIMEOUT_MS : SIGNAL_TIMEOUT_MS)) this.restart(p.id);
    }
    this.meterClock += dt;
    if (this.meterClock < 0.1) return;
    this.meterClock = 0;
    let changed = false;
    for (const p of this.peers.values()) {
      const was = p.level > SPEAKING_RMS;
      p.level = p.analyser ? this.rms(p.analyser) : 0;
      if (was !== p.level > SPEAKING_RMS) changed = true;
    }
    const wasLocal = this.localLevel > SPEAKING_RMS;
    this.localLevel = this.localAnalyser && !this._muted ? this.rms(this.localAnalyser) : 0;
    if (wasLocal !== this.localLevel > SPEAKING_RMS) changed = true;
    if (changed) this.onChange();
  }

  get speaking(): boolean {
    return this.localLevel > SPEAKING_RMS;
  }

  peerInfo(): VoicePeerInfo[] {
    return [...this.peers.values()].map((p) => ({
      id: p.id, state: p.pc.connectionState, connected: p.connected, speaking: p.level > SPEAKING_RMS, mutedByMe: this.mutedPeers.has(p.id), volume: p.audio.volume,
    }));
  }

  /** Allowed peers (the server's list). */
  get allowedPeers(): string[] {
    return [...this.allowed].sort();
  }

  /** Transport statistics per peer (tests): audio bytes in and out, received audio level. */
  async stats(): Promise<Array<{ id: string; state: string; bytesIn: number; bytesOut: number; level: number; sending: boolean }>> {
    const out: Array<{ id: string; state: string; bytesIn: number; bytesOut: number; level: number; sending: boolean }> = [];
    for (const p of this.peers.values()) {
      let bytesIn = 0, bytesOut = 0, level = 0;
      try {
        const r = await p.pc.getStats();
        r.forEach((s: any) => {
          if (s.type === "inbound-rtp" && s.kind === "audio") { bytesIn += s.bytesReceived ?? 0; level = Math.max(level, s.audioLevel ?? 0); }
          if (s.type === "outbound-rtp" && s.kind === "audio") bytesOut += s.bytesSent ?? 0;
        });
      } catch {
        /* closed meanwhile */
      }
      out.push({ id: p.id, state: p.pc.connectionState, bytesIn, bytesOut, level, sending: !!p.sender?.track });
    }
    return out;
  }

  /** Leaving the room: close every connection, stop the microphone. */
  dispose(): void {
    if (this.disposed) return;
    for (const id of [...this.peers.keys()]) this.close(id, true);
    this.disposed = true;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.track = null;
    this.localAnalyser = null;
    void this.meterCtx?.close().catch(() => {});
    this.meterCtx = null;
    this.retryAt.clear();
  }

  // ------------------------------------------------------------------ internals

  private isOfferer(id: string): boolean {
    return this.selfId() < id;
  }

  private setMic(m: MicState): void {
    if (this._mic === m) return;
    this._mic = m;
    this.net.send(ClientMessage.VoiceMic, m);
    this.onChange();
  }

  /** Re-announce the mic state (after a reconnect the server still has it, but cheap and safe). */
  announce(): void {
    this.net.send(ClientMessage.VoiceMic, this._mic);
  }

  /** Sends a signal, never one the server would refuse as malformed (that counts against the player). */
  private signal(s: VoiceSignalOut): void {
    if ((s.kind === "offer" || s.kind === "answer") && s.sdp.length > VOICE.maxSdp) throw new Error("voice: SDP too large");
    if (s.kind === "ice" && s.candidates.length === 0) return;
    this.net.send(ClientMessage.VoiceSignal, s);
  }

  /** The outgoing track for every peer: the mic, or nothing while muted / without a mic. */
  private applyTrack(): void {
    const t = this._muted ? null : this.track;
    for (const p of this.peers.values()) {
      if (p.sender && p.sender.track !== t) void p.sender.replaceTrack(t).catch(() => {});
    }
  }

  private create(id: string, offerer: boolean): Peer {
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    // One audio transceiver both ways, even without a mic: we still hear the peer, and a mic
    // granted or unmuted later is just a replaceTrack (no renegotiation). The offerer creates it;
    // the answerer uses the one the offer creates (see bindSender): a transceiver added before
    // the remote offer would be a second, unnegotiated one, and our audio would never reach them.
    const tr = offerer ? pc.addTransceiver("audio", { direction: "sendrecv" }) : null;
    const audio = new Audio();
    audio.autoplay = true;
    audio.volume = this.mutedPeers.has(id) ? 0 : this._volume;
    const peer: Peer = {
      id, pc, sender: tr?.sender ?? null, audio, offerer, pendingIce: [], iceOut: [], iceTimer: 0,
      startedAt: performance.now(), connected: false, analyser: null, source: null, level: 0,
    };
    const t = this._muted ? null : this.track;
    if (tr && t) void tr.sender.replaceTrack(t).catch(() => {});
    pc.onicecandidate = (e) => {
      if (!e.candidate || this.peers.get(id) !== peer) return;
      const c = JSON.stringify(e.candidate.toJSON());
      if (c.length > VOICE.maxCandidate) return; // never seen in practice; the others still connect us
      peer.iceOut.push(c);
      if (peer.iceTimer) return;
      // Candidates go out in small batches (keeps the message rate well under the server's limit).
      peer.iceTimer = window.setTimeout(() => {
        peer.iceTimer = 0;
        while (peer.iceOut.length > 0 && this.peers.get(id) === peer) {
          this.signal({ to: id, kind: "ice", candidates: peer.iceOut.splice(0, VOICE.maxCandidates) });
        }
      }, ICE_BATCH_MS);
    };
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      audio.srcObject = stream;
      void audio.play().catch(() => {});
      peer.source?.disconnect();
      peer.analyser = this.meter(stream);
    };
    pc.onconnectionstatechange = () => {
      if (this.peers.get(id) !== peer) return;
      const s = pc.connectionState;
      if (s === "connected") {
        peer.connected = true;
        this.retryDelay.delete(id);
        // Speech-grade Opus: cap the bitrate per peer.
        const sender = peer.sender;
        const params = sender?.getParameters();
        if (sender && params?.encodings && params.encodings.length > 0) {
          params.encodings[0]!.maxBitrate = VOICE.maxBitrate;
          void sender.setParameters(params).catch(() => {});
        }
      } else if (s === "failed") {
        this.restart(id);
      } else if (s === "disconnected") {
        window.setTimeout(() => { if (this.peers.get(id) === peer && pc.connectionState === "disconnected") this.restart(id); }, DISCONNECTED_GRACE_MS);
      }
      this.onChange();
    };
    this.peers.set(id, peer);
    return peer;
  }

  private async connect(id: string): Promise<void> {
    const peer = this.create(id, true);
    try {
      const offer = await peer.pc.createOffer();
      if (this.peers.get(id) !== peer) return;
      await peer.pc.setLocalDescription(offer);
      if (this.peers.get(id) !== peer) return;
      this.signal({ to: id, kind: "offer", sdp: peer.pc.localDescription!.sdp });
    } catch {
      this.restart(id);
    }
  }

  private async answer(id: string, sdp: string): Promise<void> {
    // A new offer replaces whatever we had with this peer (they restarted).
    if (this.peers.has(id)) this.close(id, false);
    const peer = this.create(id, false);
    try {
      await peer.pc.setRemoteDescription({ type: "offer", sdp });
      if (this.peers.get(id) !== peer) return;
      this.bindSender(peer);
      await this.flushPendingIce(peer);
      const ans = await peer.pc.createAnswer();
      if (this.peers.get(id) !== peer) return;
      await peer.pc.setLocalDescription(ans);
      if (this.peers.get(id) !== peer) return;
      this.signal({ to: id, kind: "answer", sdp: peer.pc.localDescription!.sdp });
    } catch {
      this.restart(id);
    }
  }

  /** Answerer: send on the audio transceiver the offer created (both ways), with our mic if we have one. */
  private bindSender(peer: Peer): void {
    const tr = peer.pc.getTransceivers().find((x) => x.receiver.track.kind === "audio");
    if (!tr) return;
    tr.direction = "sendrecv";
    peer.sender = tr.sender;
    const t = this._muted ? null : this.track;
    if (t) void tr.sender.replaceTrack(t).catch(() => {});
  }

  private async accept(id: string, sdp: string): Promise<void> {
    const peer = this.peers.get(id);
    if (!peer || !peer.offerer || peer.pc.signalingState !== "have-local-offer") return;
    try {
      await peer.pc.setRemoteDescription({ type: "answer", sdp });
      await this.flushPendingIce(peer);
    } catch {
      this.restart(id);
    }
  }

  private addIce(id: string, candidates: string[]): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    for (const c of candidates) {
      let init: RTCIceCandidateInit;
      try { init = JSON.parse(c) as RTCIceCandidateInit; } catch { continue; }
      if (peer.pc.remoteDescription) void peer.pc.addIceCandidate(init).catch(() => {});
      else peer.pendingIce.push(init);
    }
  }

  private async flushPendingIce(peer: Peer): Promise<void> {
    const list = peer.pendingIce.splice(0);
    for (const c of list) await peer.pc.addIceCandidate(c).catch(() => {});
  }

  /** Start this pair over: the offerer re-offers after a backoff; the answerer asks it to. */
  private restart(id: string): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.close(id, true);
    if (!this.allowed.has(id)) return;
    const delay = Math.min(RETRY_MAX_MS, (this.retryDelay.get(id) ?? RETRY_MIN_MS / 2) * 2);
    this.retryDelay.set(id, delay);
    if (peer.offerer) this.scheduleRetry(id, delay);
  }

  private scheduleRetry(id: string, ms: number): void {
    this.retryAt.set(id, performance.now() + ms);
  }

  private close(id: string, tellPeer: boolean): void {
    const peer = this.peers.get(id);
    if (!peer) return;
    this.peers.delete(id);
    if (peer.iceTimer) window.clearTimeout(peer.iceTimer);
    peer.pc.onicecandidate = null;
    peer.pc.ontrack = null;
    peer.pc.onconnectionstatechange = null;
    try { peer.pc.close(); } catch { /* already closed */ }
    peer.source?.disconnect();
    peer.audio.pause();
    peer.audio.srcObject = null;
    if (tellPeer) this.signal({ to: id, kind: "bye" });
    this.onChange();
  }

  /** An analyser on a stream (not connected to the speakers: metering only). */
  private meter(stream: MediaStream): AnalyserNode | null {
    try {
      this.meterCtx ??= new AudioContext();
      void this.meterCtx.resume().catch(() => {});
      const src = this.meterCtx.createMediaStreamSource(stream);
      const an = this.meterCtx.createAnalyser();
      an.fftSize = this.samples.length;
      src.connect(an);
      return an;
    } catch {
      return null;
    }
  }

  private rms(an: AnalyserNode): number {
    an.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (let i = 0; i < this.samples.length; i++) sum += this.samples[i]! * this.samples[i]!;
    return Math.sqrt(sum / this.samples.length);
  }
}
