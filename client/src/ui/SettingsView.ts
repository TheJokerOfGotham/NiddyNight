import { PAD_ACTIONS, KEY_ACTIONS, PAD_BUTTON, RESERVED_PAD, bindings, keyName, padName, type KeyAction, type PadAction } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";
import { savePadSettings, type GamepadInput } from "../player/GamepadInput.js";
import { SELECTABLE_LAYOUTS, layoutLabel, type PadLayoutKind } from "../player/padLayouts.js";
import { el } from "./dom.js";
import { glyph } from "./glyphs.js";
import type { MenuNav } from "./MenuNav.js";
import { applyUiPrefs, setUiPref, uiPrefs } from "./uiSettings.js";

/** How the keyboard's actions are split into columns (sizes, top to bottom). */
const KEY_COLUMNS = [7, 4, 7];

type Capture = { kind: "key"; action: KeyAction; slot: 0 | 1; btn: HTMLButtonElement } | { kind: "pad"; action: PadAction; btn: HTMLButtonElement };

/**
 * Settings › Controls (Keyboard, Mouse, Controller) and Interface: the bindings,
 * the controller's own settings (layout, sensitivity, invert, vibration, a live
 * button check), mouse look and interface preferences. App-wide (the title
 * screen and the in-game menu share it), built once from the bindings.
 *
 * Rebinding: select a slot, then press the key (or controller button) to
 * use. Esc / Start cancel, Delete clears a keyboard slot. A key already in
 * use by another action swaps over, and the note says which.
 */
export class SettingsView {
  private capture: Capture | null = null;
  private readonly note = el("bind-note");
  private readonly padNote = el("pad-bind-note");
  private padStatusT = 0;
  private padStatusText = "";

  constructor(private readonly pad: GamepadInput, nav: MenuNav) {
    this.buildKeyTable();
    this.buildPadTable();
    bindings.onChange(() => { this.refreshKeyTable(); this.refreshPadTable(); });
    el("kb-reset").addEventListener("click", () => { this.stopCapture(); bindings.resetKeys(); this.say(this.note, ""); });
    el("pad-reset").addEventListener("click", () => { this.stopCapture(); bindings.resetPad(); this.say(this.padNote, ""); });
    this.bindPadSettings();
    this.bindMouseAndInterface();
    // A click anywhere else cancels a capture.
    document.addEventListener("mousedown", (e) => { if (this.capture && e.target !== this.capture.btn) this.stopCapture(); }, true);

    // While capturing, every key / button goes to the capture (above all menus).
    nav.register({
      id: "capture", root: el("pause"), z: 60,
      isOpen: () => this.capture !== null && !el("pause").hidden,
      keyFirst: (e) => this.onCaptureKey(e),
      padFirst: (p) => this.onCapturePad(p),
      back: () => this.stopCapture(),
    });
  }

  /** Every frame: the controller line (which pad, read how, what is held). */
  update(dt: number): void {
    if (this.capture && el("pause").hidden) this.stopCapture(); // the menu closed mid-capture
    this.padStatusT -= dt;
    if (this.padStatusT > 0) return;
    this.padStatusT = 0.1;
    const status = document.getElementById("pad-status");
    if (!status || !status.offsetParent) return; // only while the Controller list is open
    const pad = this.pad;
    const text = !pad.connected ? "Not connected" : [pad.name.replace(/\s*\(.*$/, ""), ...pad.heldNames()].join("  ");
    if (text !== this.padStatusText) { this.padStatusText = text; status.textContent = text; }
    const lay = document.getElementById("pad-layout") as HTMLSelectElement | null;
    if (lay && document.activeElement !== lay) lay.value = pad.chosenLayout ?? "";
  }

  /** Cancel a binding in progress (the menu closed). */
  stopCapture(): void {
    const c = this.capture;
    if (!c) return;
    this.capture = null;
    c.btn.classList.remove("listening");
    if (c.kind === "key") this.refreshKeyTable();
    else this.refreshPadTable();
  }

  // ------------------------------------------------------------------ keyboard

  private buildKeyTable(): void {
    let from = 0;
    el("kb-binds").replaceChildren(...KEY_COLUMNS.map((n) => {
      const rows = KEY_ACTIONS.slice(from, (from += n)).map((a) => bindRow(a.label, ([0, 1] as const).map((slot) => {
        const b = slotButton(slot === 1 ? "bind-slot alt" : "bind-slot", () => this.startKey(a.id, slot, b));
        b.dataset.action = a.id;
        b.dataset.slot = String(slot);
        return b;
      })));
      return column(rows);
    }));
    this.refreshKeyTable();
  }

  private refreshKeyTable(): void {
    for (const b of document.querySelectorAll<HTMLButtonElement>("#kb-binds .bind-slot")) {
      const action = b.dataset.action as KeyAction, slot = Number(b.dataset.slot) as 0 | 1;
      if (this.capture?.btn === b) continue;
      const code = bindings.keysOf(action)[slot];
      const label = KEY_ACTIONS.find((k) => k.id === action)!.label;
      // The main key as a key; the alternate as a dim name after it ("+" on hover where there is none).
      b.replaceChildren(slot === 0 && code ? glyph("k", keyName(code)) : code ? keyName(code) : "+");
      b.classList.toggle("empty", !code);
      b.setAttribute("aria-label", `${label}, ${slot === 0 ? "primary" : "alternate"} key: ${code ? keyName(code) : "none"}. Press to change.`);
    }
    el("kb-reset").toggleAttribute("disabled", bindings.keysAreDefault);
  }

  private startKey(action: KeyAction, slot: 0 | 1, btn: HTMLButtonElement): void {
    this.stopCapture();
    this.capture = { kind: "key", action, slot, btn };
    btn.classList.add("listening");
    btn.textContent = "Press a key";
    this.say(this.note, "");
  }

  private onCaptureKey(e: KeyboardEvent): boolean {
    const c = this.capture;
    if (!c) return false;
    if (e.repeat) return true;
    if (e.code === "Escape") { this.stopCapture(); this.say(this.note, ""); return true; }
    if (c.kind === "pad") return true; // waiting for a controller button: keys do nothing (Esc cancels)
    if (e.code === "Delete") {
      this.capture = null;
      c.btn.classList.remove("listening");
      bindings.clearKey(c.action, c.slot);
      this.refreshKeyTable();
      return true;
    }
    const oldKey = bindings.keysOf(c.action)[c.slot];
    const r = bindings.setKey(c.action, c.slot, e.code);
    if (!r.ok) { this.say(this.note, r.reason ?? "That key can't be used"); return true; }
    this.capture = null;
    c.btn.classList.remove("listening");
    this.refreshKeyTable();
    this.say(this.note, r.swappedWith ? `${r.swappedWith}: ${oldKey ? keyName(oldKey) : "no key"}` : "");
    return true;
  }

  // ------------------------------------------------------------------ controller

  private buildPadTable(): void {
    el("pad-binds").replaceChildren(column(PAD_ACTIONS.map((a) => {
      const b = slotButton("bind-slot", () => this.startPad(a.id, b));
      b.dataset.pad = a.id;
      return bindRow(a.label, [b]);
    })));
    this.refreshPadTable();
  }

  private refreshPadTable(): void {
    for (const b of document.querySelectorAll<HTMLButtonElement>("#pad-binds .bind-slot")) {
      if (this.capture?.btn === b) continue;
      const action = b.dataset.pad as PadAction;
      const btn = bindings.padOf(action);
      b.replaceChildren(glyph("p", String(btn)));
      b.setAttribute("aria-label", `${PAD_ACTIONS.find((a) => a.id === action)!.label}: ${b.textContent}. Press to change.`);
    }
    el("pad-reset").toggleAttribute("disabled", bindings.padIsDefault);
  }

  private startPad(action: PadAction, btn: HTMLButtonElement): void {
    this.stopCapture();
    this.capture = { kind: "pad", action, btn };
    btn.classList.add("listening");
    btn.textContent = "Press a button";
    this.say(this.padNote, "");
  }

  private onCapturePad(pad: GamepadInput): boolean {
    const c = this.capture;
    if (!c) return false;
    const b = pad.anyPressed();
    if (b < 0) return true;
    if (b === PAD_BUTTON.Start) { this.stopCapture(); this.say(c.kind === "pad" ? this.padNote : this.note, ""); return true; }
    if (c.kind === "key") return true; // waiting for a key
    if (RESERVED_PAD.has(b)) { this.say(this.padNote, "That button is taken"); return true; }
    const oldButton = bindings.padOf(c.action);
    const r = bindings.setPad(c.action, b);
    this.capture = null;
    c.btn.classList.remove("listening");
    this.refreshPadTable();
    this.say(this.padNote, r.swappedWith ? `${r.swappedWith}: ${padName(oldButton, inputDevice.padStyle)}` : "");
    return true;
  }

  /** The controller's layout / sensitivity / invert / vibration (remembered). */
  private bindPadSettings(): void {
    const sens = el<HTMLInputElement>("pad-sens");
    const inv = el<HTMLInputElement>("pad-invert");
    const rum = el<HTMLInputElement>("pad-rumble");
    const lay = el<HTMLSelectElement>("pad-layout");
    if (lay.options.length === 1) for (const k of SELECTABLE_LAYOUTS) lay.add(new Option(layoutLabel(k), k));
    lay.value = this.pad.chosenLayout ?? "";
    lay.addEventListener("change", () => this.pad.chooseLayout((lay.value || null) as PadLayoutKind | null));
    const st = this.pad.settings;
    sens.value = String(Math.round(st.sensitivity * 100));
    inv.checked = st.invertY;
    rum.checked = st.rumble;
    sens.addEventListener("input", () => {
      st.sensitivity = Number(sens.value) / 100;
      savePadSettings(st);
    });
    inv.addEventListener("change", () => { st.invertY = inv.checked; savePadSettings(st); });
    rum.addEventListener("change", () => {
      st.rumble = rum.checked;
      savePadSettings(st);
      if (st.rumble) this.pad.rumble(0.5, 120); // a taste of it
    });
  }

  private bindMouseAndInterface(): void {
    const range = (id: string, get: () => number, set: (v: number) => void) => {
      const r = el<HTMLInputElement>(id);
      r.value = String(Math.round(get() * 100));
      r.addEventListener("input", () => set(Number(r.value) / 100));
    };
    range("mouse-sens", () => uiPrefs.mouseSens, (x) => setUiPref("mouseSens", x));
    range("ui-scale", () => uiPrefs.scale, (x) => setUiPref("scale", x));
    range("ui-skillcheck", () => uiPrefs.skillCheck, (x) => setUiPref("skillCheck", x));
    const inv = el<HTMLInputElement>("mouse-invert");
    inv.checked = uiPrefs.mouseInvert;
    inv.addEventListener("change", () => setUiPref("mouseInvert", inv.checked));
    const map = el<HTMLSelectElement>("ui-map");
    map.value = uiPrefs.map;
    map.addEventListener("change", () => setUiPref("map", map.value === "old" ? "old" : "new"));
    // Shows what is in effect: until it is touched, the system's own setting.
    const motion = el<HTMLInputElement>("ui-motion");
    motion.checked = document.documentElement.classList.contains("reduce-motion");
    motion.addEventListener("change", () => setUiPref("reduceMotion", motion.checked ? "on" : "off"));
    window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", () => {
      applyUiPrefs();
      motion.checked = document.documentElement.classList.contains("reduce-motion");
    });
  }

  private say(target: HTMLElement, text: string): void {
    target.textContent = text;
  }
}

function slotButton(cls: string, onClick: () => void): HTMLButtonElement {
  const b = document.createElement("button");
  b.type = "button";
  b.className = cls;
  b.addEventListener("click", onClick);
  return b;
}

/** An action's name and its key(s). */
function bindRow(label: string, slots: HTMLElement[]): HTMLElement {
  const row = document.createElement("div"), name = document.createElement("span");
  row.className = "bind-row";
  name.textContent = label;
  row.append(name, ...slots);
  return row;
}

function column(rows: HTMLElement[]): HTMLElement {
  const c = document.createElement("div");
  c.className = "bind-col";
  c.append(...rows);
  return c;
}
