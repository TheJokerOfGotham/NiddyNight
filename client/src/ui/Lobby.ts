import { ROOM_CODE_LENGTH, normalizeRoomCode } from "@niddynight/shared";
import type { OnScreenKeyboard } from "./Dialogs.js";
import type { ServerStatus, ServerWake } from "../networking/ServerWake.js";
import { el } from "./dom.js";
import type { MenuNav } from "./MenuNav.js";

const NAME_KEY = "niddynight.name";

export interface LobbyActions {
  create(name: string): Promise<void>;
  join(code: string, name: string): Promise<void>;
}

/** Title screen: the main list, and the Join room page (its five slots). Owns no networking itself; it calls the provided actions. */
export class Lobby {
  private readonly root = el("lobby");
  private readonly nameInput = el<HTMLInputElement>("name-input");
  private readonly codeInput = el<HTMLInputElement>("code-input");
  private readonly createBtn = el<HTMLButtonElement>("create-btn");
  private readonly joinBtn = el<HTMLButtonElement>("join-btn");
  private readonly errorText = el("lobby-error");
  private readonly statusText = el("lobby-status");
  private readonly slots = el("code-slots");
  private nav: MenuNav | null = null;

  constructor(private readonly actions: LobbyActions, private readonly server: ServerWake) {
    server.onStatus((s) => this.showServer(s));
    // Not over a name typed while the game was still loading.
    this.nameInput.value ||= safeStorageGet(NAME_KEY) ?? "";
    // Support invite links: ?room=CODE prefills the code field.
    const invited = new URLSearchParams(window.location.search).get("room");
    if (invited) this.codeInput.value = normalizeRoomCode(invited);
    this.slots.replaceChildren(...Array.from({ length: ROOM_CODE_LENGTH }, () => document.createElement("span")));
    this.showJoin(!!invited);

    this.codeInput.addEventListener("input", () => {
      this.codeInput.value = normalizeRoomCode(this.codeInput.value);
      this.errorText.textContent = "";
      this.renderCode();
    });
    el("join-open").addEventListener("click", () => this.showJoin(true));
    el("join-back").addEventListener("click", () => this.showJoin(false));
    this.createBtn.addEventListener("click", () => void this.run(() => this.actions.create(this.name()), "Creating room…"));
    this.joinBtn.addEventListener("click", () => this.submitJoin());
    this.codeInput.addEventListener("keydown", (e) => {
      if (e.key === "Enter") this.submitJoin();
    });
  }

  private get joining(): boolean {
    return !el("join-page").hidden;
  }

  /** The Join room page, or back to the main list. */
  private showJoin(on: boolean): void {
    const from = this.joining;
    el("home-page").hidden = on;
    el("name-field").hidden = on;
    el("join-page").hidden = !on;
    el("join-back").hidden = this.joinBtn.hidden = !on;
    this.errorText.textContent = "";
    this.renderCode();
    this.nav?.refocus(on ? this.codeInput : from ? el("join-open") : null);
    if (on) this.codeInput.focus({ preventScroll: true });
    else this.codeInput.blur();
  }

  /** The typed letters over their lines; Join waits for all five. */
  private renderCode(): void {
    const code = this.codeInput.value;
    [...this.slots.children].forEach((s, i) => {
      s.textContent = code[i] ?? "";
      s.className = i < code.length ? "full" : i === code.length ? "next" : "";
    });
    this.joinBtn.disabled = this.busy || code.length !== ROOM_CODE_LENGTH;
  }

  /**
   * Controller / keyboard navigation of the title menu. A on a text field
   * opens the on-screen keyboard; a full room code then moves on to Join.
   */
  attachNav(nav: MenuNav, osk: OnScreenKeyboard, openSettings: () => void): void {
    this.nav = nav;
    el("settings-title").addEventListener("click", openSettings);
    nav.register({
      id: "title", root: this.root, z: 10,
      isOpen: () => !this.root.hidden,
      enterSelects: () => true,
      escBack: () => this.joining,
      back: () => {
        if (!this.joining || this.busy) return false;
        this.showJoin(false);
        return;
      },
      initial: () => (this.joining ? this.codeInput : this.createBtn.disabled ? this.nameInput : this.createBtn),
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

  /** Said only when the server doesn't answer at once: it is being waited for, or it can't be reached. */
  private showServer(status: ServerStatus): void {
    const text = el("server-status");
    text.hidden = status === "up";
    text.className = status === "down" ? "error" : "status";
    text.textContent = status === "up" ? "" : status === "waiting" ? "Waiting for the server…" : "The game server isn't answering";
  }

  show(error = ""): void {
    void this.server.ready();
    this.root.hidden = false;
    this.setBusy(false);
    this.errorText.textContent = error;
    this.statusText.textContent = "";
  }

  hide(): void {
    this.root.hidden = true;
    this.showJoin(false); // the next visit starts at the main list (the first one may be an invite link's Join room)
  }

  private busy = false;

  private submitJoin(): void {
    if (this.joinBtn.disabled) return;
    void this.run(() => this.actions.join(this.codeInput.value, this.name()), "Joining…");
  }

  /** The name was changed in a room: it is the one for the next room too. */
  setName(name: string): void {
    this.nameInput.value = name;
    safeStorageSet(NAME_KEY, name);
  }

  private name(): string {
    const name = this.nameInput.value.trim();
    safeStorageSet(NAME_KEY, name);
    return name;
  }

  private async run(action: () => Promise<void>, status: string): Promise<void> {
    this.setBusy(true);
    this.errorText.textContent = "";
    this.statusText.textContent = "";
    // A sleeping server: this goes on by itself once it is up. If it never is, showServer has said so.
    if (!(await this.server.ready())) {
      this.setBusy(false);
      return;
    }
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
    this.busy = busy;
    this.createBtn.disabled = busy;
    this.renderCode();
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
