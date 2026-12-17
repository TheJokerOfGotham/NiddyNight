import { clamp } from "@niddynight/shared";
import { PAD_BUTTON } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";
import type { GamepadInput } from "../player/GamepadInput.js";
import { keyTok, padTok, renderRich } from "./glyphs.js";

/**
 * Menu navigation for every overlay (title screen, pause and settings,
 * dialogs, the on-screen keyboard), the same way on every input:
 *
 *   controller   D-pad / left stick move, A selects, B goes back, LB / RB switch tabs, Start
 *   keyboard     arrows / Tab move, Enter or Space selects, Esc goes back, PgUp / PgDn switch tabs
 *   mouse        hover highlights, click selects
 *
 * Movement is spatial (the nearest control in that direction); vertical lists
 * wrap around, rows don't. One highlighted control at a time (class
 * `nav-focus`); it only becomes the browser's focus for text fields, so a
 * stray Enter never presses a button the game also listens to (Enter is the
 * Ready key on the farm): Enter / Space press the highlighted control only
 * after the player moved the highlight with the keyboard.
 *
 * Layers are registered once; the open one with the highest `z` gets input.
 * Nothing is handled while How to Play is open (it has its own keys; the
 * controller drives it through synthetic arrow / Enter / Esc keys).
 */

export interface NavPrompt {
  /** Pad button shown on a controller (null: not shown there). */
  pad?: number | null;
  /** Key label(s) shown on keyboard (null: not shown there). */
  key?: string | null;
  label: string;
}

export interface NavLayer {
  id: string;
  root: HTMLElement;
  z: number;
  isOpen(): boolean;
  /** B, and Esc unless `escBack` is false (the game handles Esc itself there). */
  back?(): void;
  escBack?: boolean;
  /** Start (defaults to `back`). */
  start?(): void;
  /** LB / RB, PgUp / PgDn. */
  tab?(dir: -1 | 1): void;
  /** Where the highlight starts. */
  initial?(): HTMLElement | null;
  /** A / Enter on a control; true if handled here (else the control is clicked). */
  activate?(el: HTMLElement, via: "pad" | "key"): boolean;
  /** Controller, before navigation; true consumes the frame (capturing a binding, extra buttons). */
  padFirst?(pad: GamepadInput): boolean;
  /** Keyboard, before navigation; true consumes the key. */
  keyFirst?(e: KeyboardEvent): boolean;
  /** Hints for the prompt bar (default: select / back). */
  prompts?(): NavPrompt[];
  /** Vertical wrap-around (default true). */
  wrap?: boolean;
}

type Dir = "up" | "down" | "left" | "right";
const NAV_SELECTOR = "button, input, select, [data-nav]";

export class MenuNav {
  private readonly layers: NavLayer[] = [];
  private cursor: HTMLElement | null = null;
  private cursorLayer: NavLayer | null = null;
  /** How the highlight got where it is (Enter / Space only press a keyboard-placed one). */
  private source: "pad" | "key" | "pointer" = "pointer";
  private lastTop: NavLayer | null = null;
  private readonly bar: HTMLElement;
  private barKey = "";
  /** Something else owns input right now (How to Play). */
  blocked: () => boolean = () => false;
  /** Controller presses for the blocker (How to Play): turned into its keys. */
  private readonly tutorialKeys: Array<[number, string]> = [[PAD_BUTTON.A, "ArrowRight"], [PAD_BUTTON.B, "Escape"], [PAD_BUTTON.Start, "Escape"]];

  constructor(bar: HTMLElement) {
    this.bar = bar;
    window.addEventListener("keydown", this.onKey, true);
    document.addEventListener("pointerover", this.onPointer, true);
  }

  register(layer: NavLayer): void {
    this.layers.push(layer);
    this.layers.sort((a, b) => b.z - a.z);
  }

  /** The open layer that takes input (null: none, or blocked). */
  top(): NavLayer | null {
    if (this.blocked()) return null;
    return this.layers.find((l) => l.isOpen()) ?? null;
  }

  /** Every frame: drop a stale highlight, refresh the prompt bar. */
  sync(): void {
    const top = this.top();
    if (top !== this.lastTop) this.lastTop = top;
    if (this.cursor && (!this.cursor.isConnected || !visible(this.cursor) || !top?.root.contains(this.cursor))) this.setCursor(null, "pointer");
    // On a controller a menu always shows where you are.
    if (top && !this.cursor && inputDevice.usingPad) this.move(top, null, "pad");
    this.renderBar(top);
  }

  /** Controller, every frame (after the pad was polled). True if a menu took the input. */
  handlePad(pad: GamepadInput): boolean {
    if (this.blocked()) {
      // How to Play: D-pad / stick turn pages, A next, B / Start close.
      const d = pad.nav();
      const key = d === "left" ? "ArrowLeft" : d === "right" ? "ArrowRight" : this.tutorialKeys.find(([b]) => pad.pressed(b))?.[1] ?? null;
      if (key) window.dispatchEvent(new KeyboardEvent("keydown", { code: key, key, bubbles: true }));
      return true;
    }
    const layer = this.top();
    if (!layer) return false;
    if (layer.padFirst?.(pad)) return true;
    if (pad.pressed(PAD_BUTTON.Start)) { (layer.start ?? layer.back)?.call(layer); return true; }
    if (pad.pressed(PAD_BUTTON.B)) { layer.back?.(); return true; }
    if (pad.pressed(PAD_BUTTON.LB)) layer.tab?.(-1);
    if (pad.pressed(PAD_BUTTON.RB)) layer.tab?.(1);
    const d = pad.nav();
    if (d) this.move(layer, d, "pad");
    if (pad.pressed(PAD_BUTTON.A)) {
      if (!this.cursor) this.move(layer, null, "pad");
      else this.activate(layer, this.cursor, "pad");
    }
    return true;
  }

  /** Highlight a control (e.g. the first one when a menu opens on a controller). */
  focus(el: HTMLElement | null, source: "pad" | "key" | "pointer" = "pad"): void {
    const layer = this.top();
    if (el && layer && layer.root.contains(el)) {
      this.cursorLayer = layer;
      this.setCursor(el, source);
    }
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
        this.move(layer, e.code === "ArrowUp" ? "up" : "down", "key");
        return;
      case "ArrowLeft": case "ArrowRight":
        if (typing) return; // moving the caret
        consume();
        this.move(layer, e.code === "ArrowLeft" ? "left" : "right", "key");
        return;
      case "Tab": {
        consume();
        const items = this.items(layer);
        if (items.length === 0) return;
        const i = this.cursor ? items.indexOf(this.cursor) : -1;
        this.cursorLayer = layer;
        this.setCursor(items[(i + (e.shiftKey ? -1 : 1) + items.length) % items.length]!, "key");
        return;
      }
      case "Enter": case "NumpadEnter": case "Space":
        if (typing || e.repeat) return;
        if (this.cursor && this.source === "key") { consume(); this.activate(layer, this.cursor, "key"); }
        return;
      case "Escape":
        if (layer.escBack === false || !layer.back || e.repeat) return;
        consume();
        layer.back();
        return;
      case "PageUp": case "PageDown":
        if (!layer.tab) return;
        consume();
        layer.tab(e.code === "PageUp" ? -1 : 1);
        return;
    }
  };

  private readonly onPointer = (e: PointerEvent): void => {
    if (e.pointerType !== "mouse" && e.pointerType !== "pen") return;
    const layer = this.top();
    if (!layer || !(e.target instanceof Element)) return;
    const el = e.target.closest<HTMLElement>(NAV_SELECTOR);
    if (!el || !layer.root.contains(el) || !this.navigable(el)) return;
    this.cursorLayer = layer;
    this.setCursor(el, "pointer");
  };

  private items(layer: NavLayer): HTMLElement[] {
    return Array.from(layer.root.querySelectorAll<HTMLElement>(NAV_SELECTOR)).filter((el) => this.navigable(el));
  }

  private navigable(el: HTMLElement): boolean {
    if ((el as HTMLButtonElement).disabled || el.dataset.navSkip !== undefined || el.closest("[data-nav-skip]")) return false;
    if (el instanceof HTMLInputElement && el.type === "hidden") return false;
    return visible(el);
  }

  private move(layer: NavLayer, dir: Dir | null, source: "pad" | "key"): void {
    const items = this.items(layer);
    if (items.length === 0) return;
    const cur = this.cursor && items.includes(this.cursor) ? this.cursor : null;
    this.cursorLayer = layer;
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
    if (layer.activate?.(el, via)) return;
    if (el instanceof HTMLSelectElement) { adjust(el, 1, true); return; }
    if (el instanceof HTMLInputElement) {
      if (el.type === "range") return;
      if (el.type === "checkbox") { el.click(); return; }
      el.focus({ preventScroll: true });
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
    if (!el) { this.cursorLayer = null; return; }
    el.classList.add("nav-focus");
    if (source !== "pointer") {
      el.scrollIntoView({ block: "nearest", inline: "nearest" });
      if (source === "key" && el instanceof HTMLInputElement && el.type === "text") el.focus({ preventScroll: true });
    }
  }

  private renderBar(top: NavLayer | null): void {
    const pad = inputDevice.usingPad;
    const prompts = top ? (top.prompts?.() ?? defaultPrompts(!!top.back)) : [];
    const shown = prompts.filter((p) => (pad ? p.pad !== undefined && p.pad !== null : p.key !== undefined && p.key !== null));
    const key = `${pad}|${inputDevice.padStyle}|${shown.map((p) => `${pad ? p.pad : p.key}:${p.label}`).join(",")}`;
    if (key === this.barKey) return;
    this.barKey = key;
    this.bar.hidden = shown.length === 0;
    this.bar.replaceChildren(...shown.map((p) => {
      const item = document.createElement("span");
      item.className = "np-item";
      const keys = pad ? padTok(p.pad!) : p.key!.split(" ").map(keyTok).join("");
      renderRich(item, `${keys} ${p.label}`);
      return item;
    }));
  }
}

function defaultPrompts(canGoBack: boolean): NavPrompt[] {
  return [
    { pad: null, key: "↑ ↓", label: "Move" },
    { pad: PAD_BUTTON.A, key: "Enter", label: "Select" },
    ...(canGoBack ? [{ pad: PAD_BUTTON.B, key: "Esc", label: "Back" }] : []),
  ];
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
