/**
 * Controller layouts: how a pad's raw buttons and axes map onto the W3C
 * "standard" gamepad layout (Xbox order) the rest of the game reads.
 *
 * Browsers only translate pads they recognise (`mapping === "standard"`).
 * Many budget pads (EvoFox, BETOP, ShanWan and other Android-style pads) come
 * through raw instead, so B reads as A, RB as RT, RT as Start and so on. Those
 * are translated here, at the source, by a detected or player-chosen layout,
 * so nothing downstream ever sees raw indices. (Ported from skyduel, where the
 * HID layout's A/B and X/Y order was checked on physical BETOP / ShanWan pads.)
 */

/** The part of the Gamepad API the translation reads (tests can pass fakes). */
export interface PadLike {
  readonly id: string;
  readonly mapping: string;
  readonly axes: readonly number[];
  readonly buttons: readonly { readonly pressed: boolean; readonly value: number }[];
}

export type PadLayoutKind = "standard" | "xinput-raw" | "hid-gamepad" | "dinput-ps" | "unknown";

/** Layouts the player can choose in the controls guide (besides Auto). */
export const SELECTABLE_LAYOUTS: readonly PadLayoutKind[] = ["standard", "hid-gamepad", "dinput-ps", "xinput-raw"];

interface PadLayout {
  label: string;
  /** Standard button index -> raw button index (-1: none / comes from an axis). */
  buttons: readonly number[];
  axes: { leftX: number; leftY: number; rightX: number; rightY: number };
  /** Analog trigger axes [LT, RT] (raw index, -1: none); used only if the axis sits before the hat axes. */
  triggerAxes: readonly [number, number];
  /** D-pad delivered as the pad's last two axes (a hat: X, Y). */
  hatAxes: boolean;
}

/** Standard buttons 0..16 (A B X Y LB RB LT RT View Start L3 R3 Up Down Left Right Guide). */
export const STANDARD_BUTTONS = 17;

const STANDARD: PadLayout = {
  label: "Standard (Xbox / PlayStation)",
  buttons: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16],
  axes: { leftX: 0, leftY: 1, rightX: 2, rightY: 3 },
  triggerAxes: [-1, -1],
  hatAxes: false,
};

/** Linux xpad / Firefox: axes [LX, LY, LT, RX, RY, RT, DX, DY]; buttons A B X Y LB RB View Menu Guide LS RS. */
const XINPUT_RAW: PadLayout = {
  label: "Xbox raw",
  buttons: [0, 1, 2, 3, 4, 5, -1, -1, 6, 7, 9, 10, -1, -1, -1, -1, 8],
  axes: { leftX: 0, leftY: 1, rightX: 3, rightY: 4 },
  triggerAxes: [2, 5],
  hatAxes: true,
};

/**
 * Generic HID gamepad (Android-style pads: EvoFox, BETOP, ShanWan, many
 * others). Buttons follow the kernel's BTN_A B C X Y Z TL TR TL2 TR2 SELECT
 * START MODE THUMBL THUMBR, so the pad's A is raw 1 and B raw 0, X raw 4 and
 * Y raw 3, LT / RT raw 8 / 9 and View / Start raw 10 / 11. Axes
 * [LX, LY, RX, RY, (RT, LT,) hatX, hatY].
 */
const HID_GAMEPAD: PadLayout = {
  label: "Generic gamepad (Android-style)",
  buttons: [1, 0, 4, 3, 6, 7, 8, 9, 10, 11, 13, 14, -1, -1, -1, -1, 12],
  axes: { leftX: 0, leftY: 1, rightX: 2, rightY: 3 },
  triggerAxes: [5, 4],
  hatAxes: true,
};

/** DirectInput, PS3-style face order (Y A B X... as 0 1 2 3); digital triggers 6 / 7, hat D-pad. */
const DINPUT_PS: PadLayout = {
  label: "DirectInput (PC mode)",
  buttons: [2, 1, 3, 0, 4, 5, 6, 7, 8, 9, 10, 11, -1, -1, -1, -1, 12],
  axes: { leftX: 0, leftY: 1, rightX: 2, rightY: 3 },
  triggerAxes: [-1, -1],
  hatAxes: true,
};

const LAYOUTS: Record<PadLayoutKind, PadLayout> = {
  standard: STANDARD,
  "xinput-raw": XINPUT_RAW,
  "hid-gamepad": HID_GAMEPAD,
  "dinput-ps": DINPUT_PS,
  unknown: { ...STANDARD, label: "Unrecognised (read as standard)" },
};

/** Non-standard pads by USB vendor:product. */
const KNOWN_PADS: Readonly<Record<string, PadLayoutKind>> = {
  "20bc:5500": "hid-gamepad", // BETOP / ShanWan Gamepad
  "2563:0526": "hid-gamepad", // SHANWAN Android Gamepad
  "2563:0575": "dinput-ps", // ShanWan USB WirelessGamepad (PC mode)
};

export function layoutLabel(kind: PadLayoutKind): string {
  return LAYOUTS[kind].label;
}

/** "vvvv:pppp" from a Chromium ("(Vendor: 20bc Product: 5500)") or Firefox ("20bc-5500-Name") id. */
export function padUsbId(id: string): string | null {
  const m = /Vendor:\s*([0-9a-f]{1,4})\s+Product:\s*([0-9a-f]{1,4})/i.exec(id) ?? /^([0-9a-f]{1,4})-([0-9a-f]{1,4})-/i.exec(id);
  return m ? `${m[1]!.toLowerCase().padStart(4, "0")}:${m[2]!.toLowerCase().padStart(4, "0")}` : null;
}

/** "Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)" -> "Xbox Wireless Controller". */
export function controllerName(id: string): string {
  const clean = id
    .replace(/\((?:STANDARD GAMEPAD\s*)?Vendor:[^)]*\)/i, "")
    .replace(/^[0-9a-f]{1,4}-[0-9a-f]{1,4}-/i, "")
    .replace(/\s+/g, " ")
    .trim();
  return clean || "Controller";
}

export type LayoutSource = "browser" | "known device" | "detected" | "chosen" | "unrecognised";

/** The layout a pad is read with: the player's choice, else the browser's mapping, a known device or its shape. */
export function resolveLayout(pad: PadLike, chosen?: PadLayoutKind): { kind: PadLayoutKind; source: LayoutSource } {
  if (chosen && chosen in LAYOUTS && chosen !== "unknown") return { kind: chosen, source: "chosen" };
  if (pad.mapping === "standard") return { kind: "standard", source: "browser" };
  const known = KNOWN_PADS[padUsbId(pad.id) ?? ""];
  if (known) return { kind: known, source: "known device" };
  if (pad.axes.length >= 8 && pad.buttons.length >= 11 && /xbox|x-box|045e|xinput/i.test(pad.id)) return { kind: "xinput-raw", source: "detected" };
  // The Linux HID gamepad: BTN_A..BTN_THUMBR (15) plus at most one extra.
  if ((pad.buttons.length === 15 || pad.buttons.length === 16) && pad.axes.length >= 6) return { kind: "hid-gamepad", source: "detected" };
  return { kind: "unknown", source: "unrecognised" };
}

/** A pad's state in standard terms: button values 0..1 (triggers analog) and [LX, LY, RX, RY]. */
export interface StandardState {
  values: number[];
  pressed: boolean[];
  axes: [number, number, number, number];
}

/** Translates a pad's raw state to the standard layout. */
export function translatePad(pad: PadLike, kind: PadLayoutKind): StandardState {
  const L = LAYOUTS[kind];
  const values: number[] = [];
  const pressed: boolean[] = [];
  for (let b = 0; b < STANDARD_BUTTONS; b++) {
    const raw = L.buttons[b]!;
    const btn = raw >= 0 && raw < pad.buttons.length ? pad.buttons[raw]! : null;
    // Some drivers report a pressed digital button with value 0.
    values[b] = btn ? (btn.pressed && !(btn.value > 0) ? 1 : btn.value) : 0;
    pressed[b] = !!btn?.pressed;
  }
  // Analog triggers on their own axes where the pad has them.
  const hat = L.hatAxes && pad.axes.length >= 6 ? pad.axes.length - 2 : -1;
  const limit = hat >= 0 ? hat : pad.axes.length;
  L.triggerAxes.forEach((ax, i) => {
    if (ax >= 0 && ax < limit) values[6 + i] = Math.max(values[6 + i]!, triggerAxis(pad.axes[ax]));
  });
  // Hat D-pad.
  if (hat >= 0) {
    const dx = pad.axes[hat] ?? 0, dy = pad.axes[hat + 1] ?? 0;
    const dirs: Array<[number, boolean]> = [[12, dy < -0.5], [13, dy > 0.5], [14, dx < -0.5], [15, dx > 0.5]];
    for (const [b, on] of dirs) if (on) { values[b] = 1; pressed[b] = true; }
  }
  const a = L.axes;
  return { values, pressed, axes: [pad.axes[a.leftX] ?? 0, pad.axes[a.leftY] ?? 0, pad.axes[a.rightX] ?? 0, pad.axes[a.rightY] ?? 0] };
}

/** A trigger axis rests at -1 (0 before the first touch in some browsers); 0..1. */
function triggerAxis(v: number | undefined): number {
  if (v === undefined || v === 0) return 0;
  return Math.min(1, Math.max(0, (v + 1) / 2));
}

/** Standard button names (Xbox), for the controller status line. */
export const STANDARD_NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Start", "L3", "R3", "↑", "↓", "←", "→", "Home"];
