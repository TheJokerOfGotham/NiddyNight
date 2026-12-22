import { PAD_BUTTON, bindings, padName, type KeyAction, type PadAction, type PadStyle } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";

/**
 * Input glyphs: hint text carries small tokens for keys and buttons, drawn as
 * solid keys, controller buttons or a mouse with its left button filled. Tokens: ⟦k:E⟧ (a key, by its label),
 * ⟦p:2⟧ (a standard pad button index, named for the player's controller when
 * drawn) and ⟦m:Left click⟧ (the mouse). Text around tokens is always set as
 * text (never markup), so names from the network stay inert.
 */

const OPEN = "⟦", CLOSE = "⟧";
const TOKEN = /⟦([kpm]):([^⟧]*)⟧/g;

export const keyTok = (label: string): string => `${OPEN}k:${label}${CLOSE}`;
export const padTok = (button: number): string => `${OPEN}p:${button}${CLOSE}`;
export const mouseTok = (label = "Left click"): string => `${OPEN}m:${label}${CLOSE}`;

/** The token for a rebindable action on a device (keyboard / mouse, or controller). */
export function actionTok(device: "kbm" | "pad", key: KeyAction | null, pad: PadAction | null): string {
  if (device === "pad" && pad) return padTok(bindings.padOf(pad));
  if (key) return keyTok(bindings.keyLabel(key));
  return "";
}

/** Tokens replaced by their plain names (for titles, aria labels, logs). */
export function plainText(text: string, style: PadStyle = inputDevice.padStyle): string {
  return text.replace(TOKEN, (_m, kind: string, v: string) => (kind === "p" ? padLabel(Number(v), style) : v));
}

function padLabel(button: number, style: PadStyle): string {
  const n = padName(button, style);
  return button >= PAD_BUTTON.Up && button <= PAD_BUTTON.Right ? `D-pad ${n}` : n;
}

const MOUSE = '<svg viewBox="0 0 22 30" aria-hidden="true"><rect x="1.5" y="1.5" width="19" height="27" rx="9.5" fill="rgba(11,13,20,.45)" stroke="#f3f4f7" stroke-width="2"/><path d="M10 2.5C5.5 2.8 2.6 6 2.6 11v2H10z" fill="#f3f4f7"/></svg>';

/** One glyph element. */
export function glyph(kind: "k" | "p" | "m", value: string, style: PadStyle = inputDevice.padStyle): HTMLElement {
  const g = document.createElement("span");
  if (kind === "m") {
    g.className = "glyph mouse";
    g.setAttribute("role", "img");
    g.setAttribute("aria-label", value);
    g.innerHTML = MOUSE; // fixed markup
    return g;
  }
  const b = Number(value);
  g.textContent = kind === "k" ? value : padName(b, style);
  g.className = `glyph${g.textContent.length > 1 ? " wide" : ""}${kind === "p" && b <= PAD_BUTTON.Y ? " face" : ""}`;
  if (kind === "p" && b >= PAD_BUTTON.Up && b <= PAD_BUTTON.Right) g.setAttribute("aria-label", padLabel(b, style));
  return g;
}

/** Fill `el` with `text`, drawing tokens as glyphs (everything else as plain text). */
export function renderRich(el: HTMLElement, text: string): void {
  const parts: Node[] = [];
  let last = 0;
  for (const m of text.matchAll(TOKEN)) {
    if (m.index! > last) parts.push(document.createTextNode(text.slice(last, m.index)));
    parts.push(glyph(m[1] as "k" | "p" | "m", m[2]!));
    last = m.index! + m[0].length;
  }
  if (last < text.length) parts.push(document.createTextNode(text.slice(last)));
  el.replaceChildren(...parts);
}
