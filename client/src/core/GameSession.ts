import {
  FIXED_DT,
  FIXED_DT_MS,
  PLAYER_SHAPE,
  SIM_TICKS_PER_INPUT_SEND,
  encodeInputFrame,
  type InputFrame,
  type MoveInput,
  type NetRoomState,
} from "@niddynight/shared";
import { FirstPersonLook } from "../camera/FirstPersonLook.js";
import { NetworkClient } from "../networking/NetworkClient.js";
import { ServerClock } from "../networking/ServerClock.js";
import { KeyboardInput } from "../player/KeyboardInput.js";
import { LocalPlayer } from "../player/LocalPlayer.js";
import { RemotePlayer } from "../player/RemotePlayer.js";
import type { Hud } from "../ui/Hud.js";
import type { Renderer } from "./Renderer.js";

/** Don't simulate more than this much catch-up after a stall (e.g. background tab). */
const MAX_FRAME_DT = 0.25;

/**
 * One joined room: owns the local player, remote players, input sampling and
 * the fixed-timestep loop. Created on join, disposed on leave.
 *
 * Data flow:
 *   keyboard + mouse -> MoveInput (every 1/60 s) -> LocalPlayer.predict()
 *                                              \-> batched to server (30 msg/s)
 *   server patch (30/s) -> LocalPlayer.reconcile() + RemotePlayer snapshots
 */
export class GameSession {
  private readonly keyboard = new KeyboardInput();
  private readonly look: FirstPersonLook;
  private readonly clock = new ServerClock();
  private readonly remotes = new Map<string, RemotePlayer>();
  private local: LocalPlayer | null = null;
  private accumulator = 0;
  private ticks = 0;
  private outbox: InputFrame[] = [];
  private lastServerTick = -1;
  private pingTimer: number;
  private readonly renderPos = { x: 0, y: 0, z: 0 };
  private latestPing = 0;
  private fps = 0;
  private lastDebugUpdate = 0;
  private lastFrameTime = 0;
  private disposed = false;

  constructor(
    private readonly renderer: Renderer,
    private readonly net: NetworkClient,
    private readonly hud: Hud,
  ) {
    this.look = new FirstPersonLook(renderer.canvas);
    this.look.onLockChanged((locked) => this.hud.showPause(!locked));
    this.keyboard.enabled = true;
    renderer.canvas.addEventListener("click", this.requestLock);
    window.addEventListener("keydown", this.onKeyDown);

    this.pingTimer = window.setInterval(() => {
      this.net.ping((ms) => {
        this.latestPing = ms;
        this.hud.setPing(ms);
      });
    }, 2000);
  }

  get selfId(): string {
    return this.net.sessionId;
  }

  readonly requestLock = (): void => {
    void this.look.requestLock();
  };

  /** Apply a decoded server state patch. */
  onState(state: NetRoomState): void {
    if (this.disposed) return;
    const now = performance.now();
    const me = state.players.get(this.selfId);

    if (me) {
      if (!this.local) {
        this.local = new LocalPlayer(me);
        this.look.yaw = me.yaw;
      } else {
        this.local.reconcile(me);
      }
    }

    // Remote players: snapshots are stamped with server time so interpolation
    // follows the server's timeline, not packet arrival times.
    const newTick = state.tick !== this.lastServerTick;
    if (newTick) {
      this.lastServerTick = state.tick;
      this.clock.onServerTick(state.tick, now);
    }
    const t = state.tick * FIXED_DT_MS;

    // Diff against the authoritative player map. Keyed by sessionId, so a
    // repeated full-state sync (e.g. after reconnect) can never create duplicates.
    state.players.forEach((p, id) => {
      if (id === this.selfId) return;
      let remote = this.remotes.get(id);
      if (!remote) {
        remote = new RemotePlayer(id, p.colorIndex, p.name);
        this.remotes.set(id, remote);
        this.renderer.scene.add(remote.root);
      }
      if (!p.connected) {
        // In the reconnection grace window: hide immediately, keep the entity.
        if (remote.root.visible) {
          remote.setVisible(false);
          remote.resetHistory();
        }
        return;
      }
      if (newTick) remote.pushSnapshot(t, p);
      if (!remote.root.visible) remote.setVisible(true);
    });
    for (const [id, remote] of this.remotes) {
      if (!state.players.get(id)) {
        remote.dispose();
        this.remotes.delete(id);
      }
    }

    this.hud.updateRoster(state, this.selfId);
  }

  onDrop(): void {
    this.hud.setBanner("Connection lost, reconnecting…");
  }

  onReconnect(): void {
    this.hud.setBanner("");
    this.clock.reset();
  }

  /** Called every animation frame. */
  frame(now: number, frameDt: number): void {
    if (!this.local) return;
    this.lastFrameTime = now;
    this.fps += (1 / Math.max(frameDt, 1e-3) - this.fps) * 0.05;

    // Fixed-timestep simulation, decoupled from the display refresh rate.
    this.accumulator = Math.min(this.accumulator + frameDt, MAX_FRAME_DT);
    while (this.accumulator >= FIXED_DT) {
      this.accumulator -= FIXED_DT;
      this.tick(this.local);
    }

    const alpha = this.accumulator / FIXED_DT;
    this.local.renderPosition(alpha, frameDt, this.renderPos);
    const cam = this.renderer.camera;
    cam.position.set(this.renderPos.x, this.renderPos.y + PLAYER_SHAPE.eyeOffset, this.renderPos.z);
    cam.rotation.order = "YXZ";
    cam.rotation.set(this.look.pitch, this.look.yaw, 0);

    const renderTime = this.clock.renderTime(now);
    for (const remote of this.remotes.values()) remote.update(renderTime, frameDt);

    // Throttled: writing DOM text every frame would cost layout work for nothing.
    if (now - this.lastDebugUpdate > 200) {
      this.lastDebugUpdate = now;
      this.hud.setDebugText(
        [
          `fps        ${this.fps.toFixed(0)}`,
          `ping       ${this.latestPing.toFixed(0)} ms`,
          `pending    ${this.local.pendingCount} inputs`,
          `correction ${this.local.lastCorrection.toFixed(4)} m (${this.local.corrections} total)`,
          `pos        ${this.local.state.x.toFixed(2)}, ${this.local.state.y.toFixed(2)}, ${this.local.state.z.toFixed(2)}`,
          `grounded   ${this.local.state.grounded}`,
          `remotes    ${this.remotes.size}`,
        ].join("\n"),
      );
    }
  }

  private tick(local: LocalPlayer): void {
    const input: MoveInput = { buttons: this.keyboard.sample(), yaw: this.look.yaw, pitch: this.look.pitch };
    const seq = local.predict(input);
    this.outbox.push(encodeInputFrame(seq, input));
    this.ticks++;
    // Batch 2 ticks per message: ~30 msgs/s instead of 60, same input fidelity.
    if (this.ticks % SIM_TICKS_PER_INPUT_SEND === 0) {
      this.net.sendInputs(this.outbox);
      this.outbox = [];
    }
  }

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if (e.code === "F3") {
      e.preventDefault();
      this.hud.toggleDebug();
      this.lastDebugUpdate = 0; // refresh on the next frame
    }
  };

  /** Snapshot for automated tests (exposed on window.__niddy in debug builds). */
  debugSnapshot() {
    const remotes: Record<string, { x: number; y: number; z: number; visible: boolean }> = {};
    for (const [id, r] of this.remotes) {
      remotes[id] = { x: r.root.position.x, y: r.root.position.y, z: r.root.position.z, visible: r.root.visible };
    }
    return {
      sessionId: this.selfId,
      roomCode: this.net.roomCode,
      /** Timestamp of the frame the remote positions below were computed for. */
      frameTime: this.lastFrameTime,
      local: this.local ? { ...this.local.state, pending: this.local.pendingCount, corrections: this.local.corrections, lastCorrection: this.local.lastCorrection, maxCorrection: this.local.maxCorrection } : null,
      yaw: this.look.yaw,
      remotes,
    };
  }

  /** Test hook: set view direction without a mouse. */
  debugSetLook(yaw: number, pitch = 0): void {
    this.look.yaw = yaw;
    this.look.pitch = pitch;
  }

  dispose(): void {
    this.disposed = true;
    window.clearInterval(this.pingTimer);
    this.renderer.canvas.removeEventListener("click", this.requestLock);
    window.removeEventListener("keydown", this.onKeyDown);
    this.look.releaseLock();
    this.look.dispose();
    this.keyboard.dispose();
    for (const r of this.remotes.values()) r.dispose();
    this.remotes.clear();
    this.local?.dispose();
    this.local = null;
  }
}
