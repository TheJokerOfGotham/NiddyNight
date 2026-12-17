import { PAD_BUTTON, bindings, padName, type KeyAction, type PadAction, type PadStyle } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";

/**
 * Input glyphs: hint text carries small tokens for keys and buttons, drawn as
 * keycaps, controller buttons or a mouse. Tokens: ⟦k:E⟧ (a key, by its label),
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

/** One glyph element. */
export function glyph(kind: "k" | "p" | "m", value: string, style: PadStyle = inputDevice.padStyle): HTMLElement {
  const g = document.createElement("span");
  if (kind === "k") {
    g.className = `glyph key${value.length > 2 ? " wide" : ""}`;
    g.textContent = value;
    return g;
  }
  if (kind === "m") {
    g.className = "glyph mouse";
    g.setAttribute("aria-label", value);
    const icon = document.createElement("span");
    icon.className = "mouse-icon";
    icon.setAttribute("aria-hidden", "true");
    const label = document.createElement("span");
    label.className = "mouse-label";
    label.textContent = value;
    g.append(icon, label);
    return g;
  }
  const b = Number(value);
  const name = padName(b, style);
  if (b <= PAD_BUTTON.Y) g.className = `glyph pad face ${style} f${b}`;
  else if (b === PAD_BUTTON.LB || b === PAD_BUTTON.RB) g.className = "glyph pad bumper";
  else if (b === PAD_BUTTON.LT || b === PAD_BUTTON.RT) g.className = "glyph pad trigger";
  else if (b >= PAD_BUTTON.Up && b <= PAD_BUTTON.Right) g.className = `glyph pad dpad d${b - PAD_BUTTON.Up}`;
  else g.className = "glyph pad menu";
  g.textContent = b >= PAD_BUTTON.Up && b <= PAD_BUTTON.Right ? `D-pad ${name}` : name;
  if (b >= PAD_BUTTON.Up && b <= PAD_BUTTON.Right) g.setAttribute("aria-label", `D-pad ${name}`);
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

/** Tokens in an HTML string (built only from fixed strings and escaped names) replaced by glyph markup (outerHTML escapes the label). */
export function richHtml(html: string): string {
  return html.replace(TOKEN, (_m, kind: "k" | "p" | "m", v: string) => glyph(kind, v).outerHTML);
}
