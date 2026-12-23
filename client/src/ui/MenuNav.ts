import { clamp } from "@niddynight/shared";
import { PAD_BUTTON } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";
import type { GamepadInput } from "../player/GamepadInput.js";

/**
 * Menu navigation for every overlay (title screen, pause and settings, How to
 * play, dialogs, the on-screen keyboard), the same way on every input:
 *
 *   controller   D-pad / left stick move, A selects, B goes back, Start
 *   keyboard     arrows / Tab move, Enter or Space selects, Esc goes back
 *   mouse        hover highlights, click selects
 *
 * Movement is spatial (the nearest control in that direction); vertical lists
 * wrap around, rows don't. An open menu always has one highlighted control
 * (class `nav-focus`); it only becomes the browser's focus for text fields, so
 * a stray Enter never presses a button the game also listens to (Enter is the
 * Ready key on the farm). While a menu is open Enter / Space belong to it.
 *
 * What the player does is reported to `onFeedback` (a sound, a tap in the controller: main.ts), the same from every menu.
 *
 * Layers are registered once; the open one with the highest `z` gets input.
 */

export interface NavLayer {
  id: string;
  root: HTMLElement;
  z: number;
  isOpen(): boolean;
  /** B, and Esc unless `escBack` says no (the game handles Esc itself there). False: there was nowhere to go back to. */
  back?(): void | false;
  escBack?(): boolean;
  /** Start (defaults to `back`). */
  start?(): void | false;
  /** Where the highlight starts. */
  initial?(): HTMLElement | null;
  /** A / Enter on a control; true if handled here (else the control is clicked). */
  activate?(el: HTMLElement, via: "pad" | "key"): boolean;
  /** Controller, before navigation; true consumes the frame (capturing a binding, extra buttons). */
  padFirst?(pad: GamepadInput): boolean;
  /** Keyboard, before navigation; true consumes the key. */
  keyFirst?(e: KeyboardEvent): boolean;
  /** Enter presses the highlight without moving it first (everywhere but the on-screen keyboard and rebinding). */
  enterSelects?(): boolean;
  /** Opening and closing it is feedback too, however that happens (Esc, Start, a click on the farm). */
  announce?: boolean;
  /** Vertical wrap-around (default true). */
  wrap?: boolean;
}

/** What the player just did: moved the highlight, chose something, went back, or changed a value. */
export type NavFeedback = "move" | "select" | "back" | "change";
/** One action can report twice (a choice opens a list under the pointer): only the first counts, for this long (ms). */
const QUIET = { move: 70, select: 40, back: 40, change: 60 } as const;
/** What goes back rather than on: every Back button, and the safe choice of a dialog. */
const GOES_BACK = "[data-nav-back], :has(> [data-hint=back])";

type Dir = "up" | "down" | "left" | "right";
const NAV_SELECTOR = "button, input, select, [data-nav]";

export class MenuNav {
  private readonly layers: NavLayer[] = [];
  private cursor: HTMLElement | null = null;
  /** How the highlight got where it is (Enter / Space only press a keyboard-placed one). */
  private source: "pad" | "key" | "pointer" = "pointer";
  onFeedback: ((kind: NavFeedback, onPad: boolean) => void) | null = null;
  private toldAt = -Infinity;
  private told: NavFeedback = "move";
  /** The controller is at work right now (its presses arrive as clicks). */
  private onPad = false;
  private wasOpen: NavLayer | null = null;
  private mouseX = -1;
  private mouseY = -1;

  constructor() {
    // Before the control's own handler, which may close the menu.
    document.addEventListener("click", this.onClick, true);
    document.addEventListener("input", (e) => { if (e.target instanceof HTMLInputElement && e.target.type === "range") this.changed(e.target); }, true);
    document.addEventListener("change", (e) => { if (e.target instanceof HTMLSelectElement) this.changed(e.target); }, true);
    window.addEventListener("keydown", this.onKey, true);
    document.addEventListener("pointerover", this.onPointer, true);
    document.addEventListener("pointermove", (e) => { this.mouseX = e.clientX; this.mouseY = e.clientY; }, { capture: true, passive: true });
  }

  register(layer: NavLayer): void {
    this.layers.push(layer);
    this.layers.sort((a, b) => b.z - a.z);
  }

  /** The open layer that takes input (null: none). */
  top(): NavLayer | null {
    return this.layers.find((l) => l.isOpen()) ?? null;
  }

  /** Reports what the player did, for a sound and a tap. */
  tell(kind: NavFeedback): void {
    const now = performance.now();
    // A press right after a move is still a press.
    const press = kind === "select" || kind === "back";
    if (now - this.toldAt < QUIET[kind] && !(press && this.told === "move")) return;
    this.toldAt = now;
    this.told = kind;
    this.onFeedback?.(kind, this.onPad);
  }

  private changed(el: HTMLElement): void {
    if (this.top()?.root.contains(el)) this.tell("change");
  }

  private readonly onClick = (e: MouseEvent): void => {
    const layer = this.top(), el = e.target instanceof Element ? e.target.closest<HTMLElement>(NAV_SELECTOR) : null;
    if (!layer || !el || !layer.root.contains(el) || el instanceof HTMLSelectElement) return;
    if (el instanceof HTMLInputElement && el.type !== "checkbox") return;
    this.tell(el.matches(GOES_BACK) ? "back" : "select");
  };

  /** A menu that announces itself opened over the game, or closed. */
  private announce(top: NavLayer | null): void {
    const was = this.wasOpen;
    if (was === top) return;
    this.wasOpen = top;
    if (this.told !== "move" && performance.now() - this.toldAt < 250) return; // the press that did it was heard already
    this.onPad = inputDevice.usingPad;
    if (!was && top?.announce) this.tell("select");
    else if (!top && was?.announce) this.tell("back");
    this.onPad = false;
  }

  /** Every frame: drop a stale highlight; an open menu always shows where you are. */
  sync(): void {
    const top = this.top();
    this.announce(top);
    if (this.cursor && (!this.cursor.isConnected || !visible(this.cursor) || !top?.root.contains(this.cursor))) this.setCursor(null, "pointer");
    if (top && !this.cursor) this.move(top, null, inputDevice.usingPad ? "pad" : "pointer");
  }

  /** Controller, every frame (after the pad was polled). True if a menu took the input. */
  handlePad(pad: GamepadInput): boolean {
    this.onPad = true;
    try {
      return this.takePad(pad);
    } finally {
      this.onPad = false;
    }
  }

  private takePad(pad: GamepadInput): boolean {
    const layer = this.top();
    if (!layer) return false;
    if (layer.padFirst?.(pad)) return true;
    if (pad.pressed(PAD_BUTTON.Start)) { if ((layer.start ?? layer.back)?.call(layer) !== false) this.tell("back"); return true; }
    if (pad.pressed(PAD_BUTTON.B)) { if (layer.back && layer.back() !== false) this.tell("back"); return true; }
    const d = pad.nav();
    if (d) this.step(layer, d, "pad");
    if (pad.pressed(PAD_BUTTON.A)) {
      if (!this.cursor) this.move(layer, null, "pad");
      else this.activate(layer, this.cursor, "pad");
    }
    return true;
  }

  /** Highlight a control (e.g. the first one when a menu opens on a controller). */
  focus(el: HTMLElement | null, source: "pad" | "key" | "pointer" = "pad"): void {
    const layer = this.top();
    if (el && layer && layer.root.contains(el)) this.setCursor(el, source);
  }

  /** The open menu's list changed: highlight `el` (or its first control), keeping the way the player moves. */
  refocus(el: HTMLElement | null = null): void {
    const source = this.source, layer = this.top();
    this.setCursor(null, source);
    if (!layer) return;
    if (el && layer.root.contains(el) && this.navigable(el)) this.setCursor(el, source);
    else this.move(layer, null, source);
  }

  /** The highlighted control (tests, settings). */
  get current(): HTMLElement | null {
    return this.cursor;
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    const layer = this.top();
    if (!layer) return;
    const consume = () => { e.preventDefault(); e.stopImmediatePropagation(); };
    if (layer.keyFirst?.(e)) { consume(); return; }
    const t = e.target;
    const typing = t instanceof HTMLInputElement && (t.type === "text" || t.type === "search") || t instanceof HTMLTextAreaElement;
    switch (e.code) {
      case "ArrowUp": case "ArrowDown":
        consume();
        this.step(layer, e.code === "ArrowUp" ? "up" : "down", "key");
        return;
      case "ArrowLeft": case "ArrowRight":
        if (typing) return; // moving the caret
        consume();
        this.step(layer, e.code === "ArrowLeft" ? "left" : "right", "key");
        return;
      case "Tab": {
        consume();
        const items = this.items(layer);
        if (items.length === 0) return;
        const i = this.cursor ? items.indexOf(this.cursor) : -1;
        const from = this.cursor;
        this.setCursor(items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]!, "key");
        if (this.cursor !== from) this.tell("move");
        return;
      }
      case "Enter": case "NumpadEnter": case "Space":
        if (typing || e.repeat) return;
        if (this.cursor && (this.source === "key" || layer.enterSelects?.())) { consume(); this.activate(layer, this.cursor, "key"); }
        return;
      case "Escape":
        if (layer.escBack?.() === false || !layer.back || e.repeat) return;
        consume();
        if (layer.back() !== false) this.tell("back");
        return;
    }
  };

  private readonly onPointer = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    const layer = this.top();
    if (!layer || !(e.target instanceof Element)) return;
    // Anywhere on a settings row counts as its control.
    const el = e.target.closest<HTMLElement>(NAV_SELECTOR) ?? e.target.closest("label")?.querySelector<HTMLElement>(NAV_SELECTOR);
    if (!el || !layer.root.contains(el) || !this.navigable(el)) return;
    const from = this.cursor;
    this.setCursor(el, "pointer");
    // A list that changed under a resting mouse is not a move.
    if (from !== el && (e.clientX !== this.mouseX || e.clientY !== this.mouseY)) this.tell("move");
  };

  private items(layer: NavLayer): HTMLElement[] {
    return Array.from(layer.root.querySelectorAll<HTMLElement>(NAV_SELECTOR)).filter((el) => this.navigable(el));
  }

  private navigable(el: HTMLElement): boolean {
    if ((el as HTMLButtonElement).disabled || el.dataset.navSkip !== undefined || el.closest("[data-nav-skip]")) return false;
    if (el instanceof HTMLInputElement && el.type === "hidden") return false;
    return visible(el);
  }

  /** A move the player asked for. */
  private step(layer: NavLayer, dir: Dir, source: "pad" | "key"): void {
    const from = this.cursor;
    this.move(layer, dir, source);
    if (this.cursor !== from) this.tell("move");
  }

  private move(layer: NavLayer, dir: Dir | null, source: "pad" | "key" | "pointer"): void {
    const items = this.items(layer);
    if (items.length === 0) return;
    const cur = this.cursor && items.includes(this.cursor) ? this.cursor : null;
    if (!cur || !dir) {
      const first = layer.initial?.();
      this.setCursor(first && items.includes(first) ? first : items[0]!, source);
      return;
    }
    // Sliders and lists change value with left / right.
    if ((dir === "left" || dir === "right") && adjust(cur, dir === "right" ? 1 : -1)) {
      this.setCursor(cur, source);
      return;
    }
    const next = nearest(cur, items, dir, layer.wrap !== false);
    this.setCursor(next ?? cur, source);
  }

  private activate(layer: NavLayer, el: HTMLElement, via: "pad" | "key"): void {
    if (layer.activate?.(el, via)) { this.tell("select"); return; }
    if (el instanceof HTMLSelectElement) { adjust(el, 1, true); return; }
    if (el instanceof HTMLInputElement) {
      if (el.type === "range") return;
      if (el.type === "checkbox") { el.click(); return; }
      el.focus({ preventScroll: true });
      this.tell("select");
      return;
    }
    el.click();
  }

  private setCursor(el: HTMLElement | null, source: "pad" | "key" | "pointer"): void {
    if (this.cursor && this.cursor !== el) {
      this.cursor.classList.remove("nav-focus");
      // Leaving a text field with the keyboard / controller: stop typing into it.
      if (source !== "pointer" && document.activeElement === this.cursor) this.cursor.blur();
    }
    this.cursor = el;
    this.source = source;
    if (!el) return;
    el.classList.add("nav-focus");
    if (source !== "pointer") {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (source === "key" && el instanceof HTMLInputElement && el.type === "text") el.focus({ preventScroll: true });
    }
  }

}

function visible(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  const s = getComputedStyle(el);
  return s.visibility !== "hidden" && s.display !== "none";
}

/** Step a slider or a list; `wrap` cycles a list (A on a list). */
function adjust(el: HTMLElement, step: 1 | -1, wrap = false): boolean {
  if (el instanceof HTMLInputElement && el.type === "range") {
    const s = Number(el.step) || 1;
    const v = clamp(Number(el.value) + step * s, Number(el.min), Number(el.max));
    if (String(v) !== el.value) {
      el.value = String(v);
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return true;
  }
  if (el instanceof HTMLSelectElement) {
    const n = el.options.length;
    const i = wrap ? (el.selectedIndex + step + n) % n : clamp(el.selectedIndex + step, 0, n - 1);
    if (i !== el.selectedIndex) {
      el.selectedIndex = i;
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }
    return true;
  }
  return false;
}

/** The nearest control from `from` in a direction (centre to centre, preferring ones in line). */
function nearest(from: HTMLElement, items: HTMLElement[], dir: Dir, wrap: boolean): HTMLElement | null {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2, ay = a.top + a.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of items) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    const bx = b.left + b.width / 2, by = b.top + b.height / 2;
    const dx = bx - ax, dy = by - ay;
    let main: number, cross: number;
    switch (dir) {
      case "down": main = b.top - a.bottom + a.height / 2; cross = overlapGap(a.left, a.right, b.left, b.right); if (dy <= 2) continue; break;
      case "up": main = a.top - b.bottom + a.height / 2; cross = overlapGap(a.left, a.right, b.left, b.right); if (dy >= -2) continue; break;
      case "right": main = b.left - a.right + a.width / 2; cross = overlapGap(a.top, a.bottom, b.top, b.bottom); if (dx <= 2) continue; break;
      case "left": main = a.left - b.right + a.width / 2; cross = overlapGap(a.top, a.bottom, b.top, b.bottom); if (dx >= -2) continue; break;
    }
    const score = Math.max(0, main) + cross * 3;
    if (score < bestScore) { bestScore = score; best = el; }
  }
  if (best || !wrap || dir === "left" || dir === "right") return best;
  // Wrap a vertical list: the far end, in line with where we are.
  let far: HTMLElement | null = null;
  let farScore = Infinity;
  for (const el of items) {
    if (el === from) continue;
    const b = el.getBoundingClientRect();
    const score = (dir === "down" ? b.top : -b.bottom) + Math.abs(b.left + b.width / 2 - ax) * 0.5;
    if (score < farScore) { farScore = score; far = el; }
  }
  return far;
}

/** 0 when two spans overlap, else the gap between them. */
function overlapGap(a0: number, a1: number, b0: number, b1: number): number {
  return Math.max(0, Math.max(a0, b0) - Math.min(a1, b1));
}
