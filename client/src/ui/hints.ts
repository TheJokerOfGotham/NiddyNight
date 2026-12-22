import { PAD_BUTTON, bindings } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";
import { actionTok, keyTok, mouseTok, padTok, renderRich } from "./glyphs.js";

/**
 * Every `[data-hint]` element in index.html shows one key or button: the one
 * for the device in use, following the player's bindings. The word next to it
 * says what it does; there are no sentences.
 */
const HINTS: Record<string, (pad: boolean) => string> = {
  back: (pad) => (pad ? padTok(PAD_BUTTON.B) : keyTok("Esc")),
  menu: (pad) => (pad ? padTok(PAD_BUTTON.Start) : keyTok("Esc")),
  select: (pad) => (pad ? padTok(PAD_BUTTON.A) : keyTok("Enter")),
  prev: (pad) => (pad ? padTok(PAD_BUTTON.Left) : keyTok("←")),
  next: (pad) => (pad ? padTok(PAD_BUTTON.Right) : keyTok("→")),
  erase: (pad) => (pad ? padTok(PAD_BUTTON.X) : keyTok("⌫")),
  space: (pad) => (pad ? padTok(PAD_BUTTON.Y) : keyTok("Space")),
  ready: (pad) => actionTok(pad ? "pad" : "kbm", "ready", "ready"),
  /** Lineup: change your name (with a mouse, click it). */
  rename: (pad) => (pad ? padTok(PAD_BUTTON.Y) : ""),
  /** Lineup: go to the farm (the Ready key; A on a controller). */
  enter: (pad) => (pad ? padTok(PAD_BUTTON.A) : actionTok("kbm", "ready", null)),
  spectate: (pad) => (pad ? padTok(PAD_BUTTON.Left) + padTok(PAD_BUTTON.Right) : mouseTok()),
};

let last = "";

/** Changes whenever a drawn key could read differently: the device, the pad's names, or the bindings. */
export function hintKey(): string {
  return `${inputDevice.current}|${inputDevice.padStyle}|${bindings.version}`;
}

/** Every frame: redraws the hints after a change. */
export function syncHints(): void {
  const key = hintKey();
  if (key === last) return;
  last = key;
  for (const e of document.querySelectorAll<HTMLElement>("[data-hint]")) renderRich(e, HINTS[e.dataset.hint!]?.(inputDevice.usingPad) ?? "");
}
