import { ROOM_CODE_LENGTH, normalizeRoomCode } from "@niddynight/shared";
import type { OnScreenKeyboard } from "./Dialogs.js";
import { el } from "./dom.js";
import type { MenuNav } from "./MenuNav.js";

const NAME_KEY = "niddynight.name";

export interface LobbyActions {
  create(name: string): Promise<void>;
  join(code: string, name: string): Promise<void>;
}

/** Create/join screen. Owns no networking itself; it calls the provided actions. */
export class Lobby {
  private readonly root = el("lobby");
  private readonly nameInput = el<HTMLInputElement>("name-input");
  private readonly codeInput = el<HTMLInputElement>("code-input");
  private readonly createBtn = el<HTMLButtonElement>("create-btn");
  private readonly joinBtn = el<HTMLButtonElement>("join-btn");
  private readonly errorText = el("lobby-error");
  private readonly statusText = el("lobby-status");

  constructor(private readonly actions: LobbyActions, private readonly serverUrl = "") {
    void this.probe();
    this.nameInput.value = safeStorageGet(NAME_KEY) ?? "";
    // Support invite links: ?room=CODE prefills the code field.
    const invited = new URLSearchParams(window.location.search).get("room");
    if (invited) this.codeInput.value = normalizeRoomCode(invited);

    this.codeInput.addEventListener("input", () => {
      this.codeInput.value = normalizeRoomCode(this.codeInput.value);
    });
    this.createBtn.addEventListener("click", () => void this.run(() => this.actions.create(this.name()), "Creating room…"));
    this.joinBtn.addEventListener("click", () => this.submitJoin());
    this.codeInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.submitJoin();
    });
  }

  /**
   * Controller / keyboard navigation of the title menu. A on a text field
   * opens the on-screen keyboard; a full room code then moves on to Join.
   */
  attachNav(nav: MenuNav, osk: OnScreenKeyboard, openSettings: () => void): void {
    el("settings-title").addEventListener("click", openSettings);
    nav.register({
      id: "title", root: this.root, z: 10,
      isOpen: () => !this.root.hidden,
      initial: () => (this.createBtn.disabled ? this.nameInput : this.createBtn),
      activate: (target, via) => {
        if (via !== "pad") return false;
        if (target === this.nameInput) { osk.open(this.nameInput, "name", "Your name"); return true; }
        if (target === this.codeInput) {
          osk.open(this.codeInput, "code", "Room code", () => {
            if (this.codeInput.value.length === ROOM_CODE_LENGTH) nav.focus(this.joinBtn, "pad");
          });
          return true;
        }
        return false;
      },
    });
  }

  /** Is the game server reachable? (A plain HTTP request to its host; any answer means it's up.) */
  private async probe(): Promise<void> {
    const dot = el("server-dot"), text = el("server-status");
    if (!this.serverUrl) return;
    const http = this.serverUrl.replace(/^ws/, "http");
    try {
      const ctrl = new AbortController();
      const timer = window.setTimeout(() => ctrl.abort(), 4000);
      await fetch(http, { mode: "no-cors", signal: ctrl.signal });
      window.clearTimeout(timer);
      dot.className = "dot-status ok";
      text.textContent = "Server online";
    } catch {
      dot.className = "dot-status bad";
      text.textContent = `Can't reach the game server (${this.serverUrl})`;
    }
  }

  show(error = ""): void {
    void this.probe();
    this.root.hidden = false;
    this.setBusy(false);
    this.errorText.textContent = error;
    this.statusText.textContent = "";
  }

  hide(): void {
    this.root.hidden = true;
  }

  private submitJoin(): void {
    void this.run(() => this.actions.join(this.codeInput.value, this.name()), "Joining…");
  }

  private name(): string {
    const name = this.nameInput.value.trim();
    safeStorageSet(NAME_KEY, name);
    return name;
  }

  private async run(action: () => Promise<void>, status: string): Promise<void> {
    this.setBusy(true);
    this.errorText.textContent = "";
    this.statusText.textContent = status;
    try {
      await action();
    } catch (err) {
      this.errorText.textContent = err instanceof Error ? err.message : String(err);
      this.statusText.textContent = "";
      this.setBusy(false);
    }
  }

  private setBusy(busy: boolean): void {
    this.createBtn.disabled = busy;
    this.joinBtn.disabled = busy;
  }
}

function safeStorageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function safeStorageSet(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Storage unavailable (private mode etc.): name just won't be remembered.
  }
}
