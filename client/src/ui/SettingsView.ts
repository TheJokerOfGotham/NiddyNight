import { PAD_ACTIONS, KEY_ACTIONS, PAD_BUTTON, RESERVED_PAD, bindings, keyName, padName, type BindGroup, type KeyAction, type PadAction } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";
import { savePadSettings, type GamepadInput } from "../player/GamepadInput.js";
import { SELECTABLE_LAYOUTS, layoutLabel, type PadLayoutKind } from "../player/padLayouts.js";
import { el } from "./dom.js";
import { glyph } from "./glyphs.js";
import type { MenuNav } from "./MenuNav.js";
import { applyUiPrefs, setUiPref, uiPrefs } from "./uiSettings.js";

const GROUP_TITLE: Record<BindGroup, string> = { move: "Movement", act: "Actions", social: "Voice and lobby", system: "System" };
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

type Capture = { kind: "key"; action: KeyAction; slot: 0 | 1; btn: HTMLButtonElement } | { kind: "pad"; action: PadAction; btn: HTMLButtonElement };

/**
 * Settings › Controls, Controller and Interface: the rebinding tables, the
 * controller's own settings (layout, look speed, invert, vibration, a live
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
    el("kb-reset").addEventListener("click", () => { this.stopCapture(); bindings.resetKeys(); this.say(this.note, "Keyboard reset to the default keys."); });
    el("pad-reset").addEventListener("click", () => { this.stopCapture(); bindings.resetPad(); this.say(this.padNote, "Controller reset to the default buttons."); });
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
      prompts: () => this.capture?.kind === "pad"
        ? [{ pad: PAD_BUTTON.Start, key: "Esc", label: "Cancel" }]
        : [{ pad: PAD_BUTTON.Start, key: "Esc", label: "Cancel" }, { pad: null, key: "Del", label: "Clear" }],
    });
  }

  /** Every frame: the controller line (which pad, read how, what is held). */
  update(dt: number): void {
    if (this.capture && el("pause").hidden) this.stopCapture(); // the menu closed mid-capture
    this.padStatusT -= dt;
    if (this.padStatusT > 0) return;
    this.padStatusT = 0.1;
    const status = document.getElementById("pad-status");
    if (!status || !status.offsetParent) return; // only while the Controller tab is open
    const pad = this.pad;
    let html: string;
    if (!pad.connected) html = "No controller found: connect one and press any button.";
    else {
      const how = pad.layoutSource === "browser" ? "recognised by the browser"
        : pad.layoutSource === "chosen" ? "your choice"
          : pad.layoutSource === "unrecognised" ? "not recognised: if buttons are wrong, pick a layout"
            : "detected";
      const held = pad.heldNames();
      html = `<b>${escapeHtml(pad.name)}</b> · ${escapeHtml(layoutLabel(pad.layout))} (${how})<br>Pressed: ${held.length ? `<b>${escapeHtml(held.join(" "))}</b>` : "press a button to check it reads right"}`;
    }
    if (html !== this.padStatusText) { this.padStatusText = html; status.innerHTML = html; }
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
    const table = el("kb-binds");
    const frag: HTMLElement[] = [];
    let group: BindGroup | null = null;
    for (const a of KEY_ACTIONS) {
      if (a.group !== group) {
        group = a.group;
        const h = document.createElement("div");
        h.className = "bind-head";
        h.innerHTML = `<span>${GROUP_TITLE[group]}</span><span>Primary</span><span>Alternate</span>`;
        frag.push(h);
      }
      const row = document.createElement("div");
      row.className = "bind-row";
      const text = document.createElement("div");
      text.className = "bind-text";
      const label = document.createElement("span");
      label.className = "bind-label";
      label.textContent = a.label;
      const desc = document.createElement("span");
      desc.className = "bind-desc";
      desc.textContent = a.desc;
      text.append(label, desc);
      row.append(text);
      for (const slot of [0, 1] as const) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = "bind-slot";
        b.dataset.action = a.id;
        b.dataset.slot = String(slot);
        b.addEventListener("click", () => this.startKey(a.id, slot, b));
        row.append(b);
      }
      frag.push(row);
    }
    table.replaceChildren(...frag);
    this.refreshKeyTable();
  }

  private refreshKeyTable(): void {
    for (const b of document.querySelectorAll<HTMLButtonElement>("#kb-binds .bind-slot")) {
      const action = b.dataset.action as KeyAction, slot = Number(b.dataset.slot) as 0 | 1;
      if (this.capture?.btn === b) continue;
      const code = bindings.keysOf(action)[slot];
      const label = KEY_ACTIONS.find((k) => k.id === action)!.label;
      b.replaceChildren(code ? glyph("k", keyName(code)) : emptySlot());
      b.setAttribute("aria-label", `${label}, ${slot === 0 ? "primary" : "alternate"} key: ${code ? keyName(code) : "none"}. Press to change.`);
    }
    el("kb-reset").toggleAttribute("disabled", bindings.keysAreDefault);
  }

  private startKey(action: KeyAction, slot: 0 | 1, btn: HTMLButtonElement): void {
    this.stopCapture();
    this.capture = { kind: "key", action, slot, btn };
    btn.classList.add("listening");
    btn.textContent = "Press a key…";
    this.say(this.note, "Press the key to use. Esc cancels, Delete clears.");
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
      this.say(this.note, "Cleared.");
      return true;
    }
    const oldKey = bindings.keysOf(c.action)[c.slot];
    const r = bindings.setKey(c.action, c.slot, e.code);
    if (!r.ok) { this.say(this.note, `${r.reason ?? "That key can't be used"}. Press another key, or Esc to cancel.`); return true; }
    this.capture = null;
    c.btn.classList.remove("listening");
    this.refreshKeyTable();
    const label = KEY_ACTIONS.find((k) => k.id === c.action)!.label;
    const swap = !r.swappedWith ? "" : oldKey ? ` ${r.swappedWith} moved to ${keyName(oldKey)}.` : ` ${r.swappedWith} lost that key: give it another one if you need it.`;
    this.say(this.note, `${keyName(e.code)} is now ${label}.${swap}`);
    return true;
  }

  // ------------------------------------------------------------------ controller

  private buildPadTable(): void {
    const table = el("pad-binds");
    const head = document.createElement("div");
    head.className = "bind-head pad";
    head.innerHTML = "<span>Action</span><span>Button</span>";
    const rows = PAD_ACTIONS.map((a) => {
      const row = document.createElement("div");
      row.className = "bind-row pad";
      const text = document.createElement("div");
      text.className = "bind-text";
      const label = document.createElement("span");
      label.className = "bind-label";
      label.textContent = a.label;
      const desc = document.createElement("span");
      desc.className = "bind-desc";
      desc.textContent = a.desc;
      text.append(label, desc);
      const b = document.createElement("button");
      b.type = "button";
      b.className = "bind-slot";
      b.dataset.pad = a.id;
      b.addEventListener("click", () => this.startPad(a.id, b));
      row.append(text, b);
      return row;
    });
    table.replaceChildren(head, ...rows);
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
    btn.textContent = "Press a button…";
    this.say(this.padNote, this.pad.connected ? "Press the controller button to use. Start (or Esc) cancels." : "Connect a controller and press the button to use. Esc cancels.");
  }

  private onCapturePad(pad: GamepadInput): boolean {
    const c = this.capture;
    if (!c) return false;
    const b = pad.anyPressed();
    if (b < 0) return true;
    if (b === PAD_BUTTON.Start) { this.stopCapture(); this.say(c.kind === "pad" ? this.padNote : this.note, ""); return true; }
    if (c.kind === "key") return true; // waiting for a key
    if (RESERVED_PAD.has(b)) { this.say(this.padNote, "That button is kept for the menu. Press another one."); return true; }
    const oldButton = bindings.padOf(c.action);
    const r = bindings.setPad(c.action, b);
    this.capture = null;
    c.btn.classList.remove("listening");
    this.refreshPadTable();
    const label = PAD_ACTIONS.find((a) => a.id === c.action)!.label;
    const name = c.btn.textContent ?? "";
    this.say(this.padNote, `${name} is now ${label}.${r.swappedWith ? ` ${r.swappedWith} moved to ${padName(oldButton, inputDevice.padStyle)}.` : ""}`);
    return true;
  }

  /** The Controller tab's layout / look speed / invert / vibration (remembered). */
  private bindPadSettings(): void {
    const sens = el<HTMLInputElement>("pad-sens");
    const val = el("pad-sens-val");
    const inv = el<HTMLSelectElement>("pad-invert");
    const rum = el<HTMLSelectElement>("pad-rumble");
    const lay = el<HTMLSelectElement>("pad-layout");
    if (lay.options.length === 1) for (const k of SELECTABLE_LAYOUTS) lay.add(new Option(layoutLabel(k), k));
    lay.value = this.pad.chosenLayout ?? "";
    lay.addEventListener("change", () => this.pad.chooseLayout((lay.value || null) as PadLayoutKind | null));
    const st = this.pad.settings;
    sens.value = String(Math.round(st.sensitivity * 100));
    val.textContent = `${sens.value}%`;
    inv.value = st.invertY ? "1" : "0";
    rum.value = st.rumble ? "1" : "0";
    sens.addEventListener("input", () => {
      st.sensitivity = Number(sens.value) / 100;
      val.textContent = `${sens.value}%`;
      savePadSettings(st);
    });
    inv.addEventListener("change", () => { st.invertY = inv.value === "1"; savePadSettings(st); });
    rum.addEventListener("change", () => {
      st.rumble = rum.value === "1";
      savePadSettings(st);
      if (st.rumble) this.pad.rumble(0.5, 120); // a taste of it
    });
  }

  private bindMouseAndInterface(): void {
    const range = (id: string, valId: string, get: () => number, set: (v: number) => void) => {
      const r = el<HTMLInputElement>(id), v = el(valId);
      r.value = String(Math.round(get() * 100));
      v.textContent = `${r.value}%`;
      r.addEventListener("input", () => { set(Number(r.value) / 100); v.textContent = `${r.value}%`; });
    };
    range("mouse-sens", "mouse-sens-val", () => uiPrefs.mouseSens, (x) => setUiPref("mouseSens", x));
    range("ui-scale", "ui-scale-val", () => uiPrefs.scale, (x) => setUiPref("scale", x));
    range("ui-skillcheck", "ui-skillcheck-val", () => uiPrefs.skillCheck, (x) => setUiPref("skillCheck", x));
    const inv = el<HTMLSelectElement>("mouse-invert");
    inv.value = uiPrefs.mouseInvert ? "1" : "0";
    inv.addEventListener("change", () => setUiPref("mouseInvert", inv.value === "1"));
    const motion = el<HTMLSelectElement>("ui-motion");
    motion.value = uiPrefs.reduceMotion;
    motion.addEventListener("change", () => setUiPref("reduceMotion", motion.value as "auto" | "on" | "off"));
    window.matchMedia?.("(prefers-reduced-motion: reduce)").addEventListener?.("change", applyUiPrefs);
  }

  private say(target: HTMLElement, text: string): void {
    target.textContent = text;
  }
}

function emptySlot(): HTMLElement {
  const s = document.createElement("span");
  s.className = "bind-empty";
  s.textContent = "—";
  return s;
}

/** Device the settings open on (Controls or Controller tab). */
export function settingsTabFor(): "controls" | "pad" {
  return inputDevice.usingPad ? "pad" : "controls";
}
