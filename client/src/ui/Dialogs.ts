import { ROOM_CODE_ALPHABET } from "@niddynight/shared";
import { PAD_BUTTON } from "../input/bindings.js";
import type { GamepadInput } from "../player/GamepadInput.js";
import { el } from "./dom.js";
import type { MenuNav } from "./MenuNav.js";

/**
 * A yes / no question over everything (e.g. "Leave the room?"). The safe
 * answer is highlighted first, and B / Esc / a click outside pick it, so a
 * stray press never does the destructive thing.
 */
export class Confirm {
  private readonly root = el("confirm");
  private readonly title = el("confirm-title");
  private readonly text = el("confirm-text");
  private readonly ok = el<HTMLButtonElement>("confirm-ok");
  private readonly cancel = el<HTMLButtonElement>("confirm-cancel");
  private onOk: (() => void) | null = null;

  constructor(private readonly nav: MenuNav) {
    this.ok.addEventListener("click", () => this.close(true));
    this.cancel.addEventListener("click", () => this.close(false));
    this.root.addEventListener("click", (e) => { if (e.target === this.root) this.close(false); });
    nav.register({
      id: "confirm", root: this.root, z: 50,
      isOpen: () => !this.root.hidden,
      back: () => this.close(false),
      initial: () => this.cancel,
      wrap: false,
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  ask(opts: { title: string; text: string; ok: string; cancel: string; danger?: boolean }, onOk: () => void): void {
    this.title.textContent = opts.title;
    this.text.textContent = opts.text;
    this.ok.textContent = opts.ok;
    this.cancel.textContent = opts.cancel;
    this.ok.classList.toggle("danger", opts.danger !== false);
    this.onOk = onOk;
    this.root.hidden = false;
    if (document.pointerLockElement) document.exitPointerLock();
    // Highlighted as if chosen with the keyboard: Enter / A answers "stay", never the game's Ready.
    this.nav.focus(this.cancel, "key");
  }

  close(accept: boolean): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    const cb = this.onOk;
    this.onOk = null;
    (document.activeElement as HTMLElement | null)?.blur?.();
    if (accept) cb?.();
  }
}

type OskMode = "name" | "code";
const NAME_KEYS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789-_.";

/**
 * On-screen keyboard for a controller: type a name or a room code without a
 * keyboard. Opens when A is pressed on a text field. D-pad / stick move,
 * A types, X deletes, Y adds a space (names), Start or the Done key finish,
 * B closes. The physical keyboard still works while it is open.
 */
export class OnScreenKeyboard {
  private readonly root = el("osk");
  private readonly label = el("osk-label");
  private readonly field = el("osk-field");
  private readonly keys = el("osk-keys");
  private target: HTMLInputElement | null = null;
  private mode: OskMode = "name";
  private done: (() => void) | null = null;

  constructor(private readonly nav: MenuNav) {
    el("osk-del").addEventListener("click", () => this.erase());
    el("osk-space").addEventListener("click", () => this.type(" "));
    el("osk-done").addEventListener("click", () => this.close(true));
    this.keys.addEventListener("click", (e) => {
      const k = (e.target as HTMLElement).closest<HTMLElement>("[data-char]")?.dataset.char;
      if (k) this.type(k);
    });
    nav.register({
      id: "osk", root: this.root, z: 45,
      isOpen: () => !this.root.hidden,
      back: () => this.close(true),
      start: () => this.close(true),
      initial: () => this.keys.querySelector<HTMLElement>("button"),
      wrap: false,
      padFirst: (pad: GamepadInput) => {
        if (pad.pressed(PAD_BUTTON.X)) { this.erase(); return true; }
        if (pad.pressed(PAD_BUTTON.Y) && this.mode === "name") { this.type(" "); return true; }
        return false;
      },
      keyFirst: (e) => {
        // A physical keyboard types straight in.
        if (e.code === "Backspace") { this.erase(); return true; }
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey && /[\w .-]/.test(e.key)) { this.type(e.key); return true; }
        return false;
      },
      prompts: () => [
        { pad: PAD_BUTTON.A, key: "Enter", label: "Type" },
        { pad: PAD_BUTTON.X, key: "Backspace", label: "Delete" },
        ...(this.mode === "name" ? [{ pad: PAD_BUTTON.Y, key: null, label: "Space" }] : []),
        { pad: PAD_BUTTON.Start, key: "Esc", label: "Done" },
      ],
    });
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  open(input: HTMLInputElement, mode: OskMode, label: string, onDone?: () => void): void {
    this.target = input;
    this.mode = mode;
    this.done = onDone ?? null;
    this.label.textContent = label;
    const chars = mode === "code" ? ROOM_CODE_ALPHABET : NAME_KEYS;
    this.keys.className = `osk-keys ${mode}`;
    this.keys.replaceChildren(...[...chars].map((c) => {
      const b = document.createElement("button");
      b.type = "button";
      b.className = "osk-key";
      b.dataset.char = c;
      b.textContent = c;
      return b;
    }));
    el("osk-space").hidden = mode === "code";
    this.render();
    this.root.hidden = false;
    this.nav.focus(this.keys.querySelector<HTMLElement>("button"), "pad");
  }

  close(commit: boolean): void {
    if (this.root.hidden) return;
    this.root.hidden = true;
    const cb = this.done;
    this.done = null;
    this.target = null;
    if (commit) cb?.();
  }

  private type(ch: string): void {
    const t = this.target;
    if (!t) return;
    const max = t.maxLength > 0 ? t.maxLength : 32;
    if (t.value.length >= max) return;
    t.value += ch;
    t.dispatchEvent(new Event("input", { bubbles: true })); // the room code field normalises itself
    this.render();
  }

  private erase(): void {
    const t = this.target;
    if (!t || !t.value) return;
    t.value = t.value.slice(0, -1);
    t.dispatchEvent(new Event("input", { bubbles: true }));
    this.render();
  }

  private render(): void {
    const v = this.target?.value ?? "";
    this.field.textContent = v || (this.target?.placeholder ?? "");
    this.field.classList.toggle("empty", !v);
  }
}
