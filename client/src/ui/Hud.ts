import { MAX_PLAYERS, PLAYER_COLORS, type NetRoomState } from "@niddynight/shared";
import { el } from "./dom.js";

/** In-game overlays: room info, player list, pause menu, banners, debug stats. */
export class Hud {
  private readonly root = el("hud");
  private readonly pause = el("pause");
  private readonly banner = el("banner");
  private readonly roomCode = el("room-code");
  private readonly playerCount = el("player-count");
  private readonly playerList = el("player-list");
  private readonly ping = el("ping");
  private readonly debugOverlay = el("debug-overlay");
  private lastRosterKey = "";

  constructor(handlers: { onResume(): void; onLeave(): void }) {
    el("resume-btn").addEventListener("click", handlers.onResume);
    el("leave-btn").addEventListener("click", handlers.onLeave);
    el("copy-code-btn").addEventListener("click", () => {
      void navigator.clipboard?.writeText(this.roomCode.textContent ?? "").catch(() => {});
    });
  }

  show(code: string): void {
    this.roomCode.textContent = code;
    this.lastRosterKey = "";
    this.root.hidden = false;
    this.showPause(true);
  }

  hide(): void {
    this.root.hidden = true;
    this.pause.hidden = true;
    this.setBanner("");
    this.debugOverlay.hidden = true;
  }

  showPause(visible: boolean): void {
    this.pause.hidden = !visible;
  }

  setBanner(text: string): void {
    this.banner.textContent = text;
    this.banner.hidden = text === "";
  }

  setPing(ms: number): void {
    this.ping.textContent = `${Math.round(ms)} ms`;
  }

  toggleDebug(): void {
    this.debugOverlay.hidden = !this.debugOverlay.hidden;
  }

  setDebugText(text: string): void {
    if (!this.debugOverlay.hidden) this.debugOverlay.textContent = text;
  }

  /** Rebuilds the roster only when something visible changed (called every patch). */
  updateRoster(state: NetRoomState, selfId: string): void {
    const rows: Array<{ id: string; name: string; color: number; connected: boolean }> = [];
    state.players.forEach((p, id) => rows.push({ id, name: p.name, color: p.colorIndex, connected: p.connected }));
    rows.sort((a, b) => a.color - b.color);
    const key = rows.map((r) => `${r.id}:${r.name}:${r.color}:${r.connected}`).join("|");
    if (key === this.lastRosterKey) return;
    this.lastRosterKey = key;

    this.playerCount.textContent = String(rows.length);
    this.playerList.replaceChildren(
      ...rows.map((r) => {
        const li = document.createElement("li");
        if (!r.connected) li.classList.add("away");
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = `#${(PLAYER_COLORS[r.color] ?? 0xffffff).toString(16).padStart(6, "0")}`;
        const name = document.createElement("span");
        name.textContent = r.name; // textContent: names are untrusted input
        li.append(dot, name);
        if (r.id === selfId) {
          const you = document.createElement("span");
          you.className = "you";
          you.textContent = "(you)";
          li.append(you);
        }
        if (!r.connected) {
          const away = document.createElement("span");
          away.className = "you";
          away.textContent = "reconnecting…";
          li.append(away);
        }
        return li;
      }),
    );
    el("player-count").title = `${rows.length} of ${MAX_PLAYERS}`;
  }
}
