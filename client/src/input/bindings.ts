import { Button } from "@niddynight/shared";

/**
 * Key and controller bindings: the single source of truth for which key or
 * button does what, and how it is named in hints. Defaults are the game's
 * original mapping; the player's changes are kept in localStorage.
 *
 * Keyboard actions have two slots (primary, alternate), stored as physical
 * key codes (KeyboardEvent.code), so WASD stays in place on AZERTY etc.
 * Controller actions have one slot, a "standard" gamepad button index (after
 * the layout translation in padLayouts.ts).
 *
 * Fixed and not rebindable: mouse look, left click (copy a prop / swing), Esc
 * (menu, and the browser's own pointer-lock release), the lineup's 1 / 2,
 * spectating's 1–9, and on a controller Start (menu) plus the menu buttons.
 */

export type KeyAction =
  | "forward" | "back" | "left" | "right" | "jump" | "sprint" | "roll"
  | "interact" | "revert" | "ability1" | "ability2"
  | "ready" | "mic" | "global" | "sound" | "netstats" | "colliders";

export type PadAction = "jump" | "revert" | "interact" | "ability1" | "ability2" | "sprint" | "primary" | "ready" | "mic" | "global";

export type BindGroup = "move" | "act" | "social" | "system";

export interface KeyActionInfo {
  id: KeyAction;
  label: string;
  /** What it does, shown under the label in the settings. */
  desc: string;
  group: BindGroup;
  /** The gameplay button it holds down (sampled every tick), if any. */
  button?: number;
}

export const KEY_ACTIONS: readonly KeyActionInfo[] = [
  { id: "forward", label: "Move forward", desc: "Vehicles: drive", group: "move", button: Button.Forward },
  { id: "back", label: "Move back", desc: "Vehicles: brake / reverse", group: "move", button: Button.Back },
  { id: "left", label: "Move left", desc: "Vehicles: steer", group: "move", button: Button.Left },
  { id: "right", label: "Move right", desc: "Vehicles: steer", group: "move", button: Button.Right },
  { id: "jump", label: "Jump", desc: "Land on the hunter's head as a prop to stun them", group: "move", button: Button.Jump },
  { id: "sprint", label: "Sprint", desc: "Normal form; survivors tire after about 4 s", group: "move", button: Button.Sprint },
  { id: "roll", label: "Roll", desc: "Round props only", group: "move", button: Button.Roll },
  { id: "interact", label: "Interact", desc: "Hold: repair, gate switch, rescue, lock up · Tap: pick up / put down, doors, lights, distractions, skill checks", group: "act", button: Button.Interact },
  { id: "revert", label: "Return to normal form", desc: "Drop your disguise", group: "act", button: Button.Revert },
  { id: "ability1", label: "Ability 1", desc: "Hunter: Prop Scan · Survivor (disguised): Decoy", group: "act", button: Button.Ability1 },
  { id: "ability2", label: "Ability 2", desc: "Hunter: Ground Slam · Survivor (disguised): Burst", group: "act", button: Button.Ability2 },
  { id: "ready", label: "Ready / not ready", desc: "Farm warm-up; in the lineup: go to the farm", group: "social" },
  { id: "mic", label: "Mute microphone", desc: "Voice chat", group: "social" },
  { id: "global", label: "Global voice", desc: "In a match: everyone hears everyone", group: "social" },
  { id: "sound", label: "Sound on / off", desc: "All game sound", group: "system" },
  { id: "netstats", label: "Network stats", desc: "Ping, frame rate, prediction", group: "system" },
  { id: "colliders", label: "Collision outlines", desc: "Testing build: red outlines of every collision shape", group: "system" },
];

export const DEFAULT_KEYS: Readonly<Record<KeyAction, readonly [string | null, string | null]>> = {
  forward: ["KeyW", "ArrowUp"],
  back: ["KeyS", "ArrowDown"],
  left: ["KeyA", "ArrowLeft"],
  right: ["KeyD", "ArrowRight"],
  jump: ["Space", null],
  sprint: ["ShiftLeft", "ShiftRight"],
  roll: ["KeyC", null],
  interact: ["KeyE", null],
  revert: ["KeyR", null],
  ability1: ["KeyQ", null],
  ability2: ["KeyF", null],
  ready: ["Enter", null],
  mic: ["KeyT", null],
  global: ["KeyV", null],
  sound: ["KeyM", null],
  netstats: ["F3", null],
  colliders: ["F4", null],
};

/** Standard gamepad button indices (Xbox names). */
export const PAD_BUTTON = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, View: 8, Start: 9, L3: 10, R3: 11,
  Up: 12, Down: 13, Left: 14, Right: 15, Home: 16,
} as const;

export interface PadActionInfo {
  id: PadAction;
  label: string;
  desc: string;
  /** Gameplay buttons held while the pad button is down (one-shot actions have none). */
  buttons?: number;
}

export const PAD_ACTIONS: readonly PadActionInfo[] = [
  { id: "primary", label: "Copy prop / swing", desc: "Survivor: become the prop under the crosshair · Hunter: swing · Vehicles: drive" },
  { id: "jump", label: "Jump", desc: "Land on the hunter's head as a prop to stun them", buttons: Button.Jump },
  { id: "sprint", label: "Sprint / roll", desc: "Sprint in normal form · roll as a round prop · Vehicles: brake / reverse", buttons: Button.Sprint | Button.Roll },
  { id: "interact", label: "Interact", desc: "Hold: repair, gate switch, rescue, lock up · Press: pick up / put down, doors, lights, skill checks", buttons: Button.Interact },
  { id: "revert", label: "Return to normal form", desc: "Drop your disguise", buttons: Button.Revert },
  { id: "ability1", label: "Ability 1", desc: "Hunter: Prop Scan · Survivor (disguised): Decoy", buttons: Button.Ability1 },
  { id: "ability2", label: "Ability 2", desc: "Hunter: Ground Slam · Survivor (disguised): Burst", buttons: Button.Ability2 },
  { id: "ready", label: "Ready / not ready", desc: "Farm warm-up", },
  { id: "mic", label: "Mute microphone", desc: "Voice chat" },
  { id: "global", label: "Global voice", desc: "In a match: everyone hears everyone" },
];

export const DEFAULT_PAD: Readonly<Record<PadAction, number>> = {
  primary: PAD_BUTTON.RT,
  jump: PAD_BUTTON.A,
  sprint: PAD_BUTTON.LT,
  interact: PAD_BUTTON.X,
  revert: PAD_BUTTON.B,
  ability1: PAD_BUTTON.LB,
  ability2: PAD_BUTTON.RB,
  ready: PAD_BUTTON.Y,
  mic: PAD_BUTTON.Up,
  global: PAD_BUTTON.Down,
};

/** Pad buttons that can't be bound: the menu buttons and the guide button. */
export const RESERVED_PAD = new Set<number>([PAD_BUTTON.Start, PAD_BUTTON.View, PAD_BUTTON.Home]);

/** Keys that can't be bound: Esc (menu / pointer lock), Tab (focus), browser and OS keys. */
const RESERVED_KEYS = new Set(["Escape", "Tab", "F1", "F5", "F11", "F12", "MetaLeft", "MetaRight", "ContextMenu", "CapsLock", "NumLock", "ScrollLock", "PrintScreen", "Pause"]);

export function isReservedKey(code: string): boolean {
  return RESERVED_KEYS.has(code) || code === "" || code === "Unidentified";
}

const KEY_NAMES: Record<string, string> = {
  Space: "Space", Enter: "Enter", NumpadEnter: "Num Enter", Backspace: "Backspace", Delete: "Del", Insert: "Ins",
  Home: "Home", End: "End", PageUp: "PgUp", PageDown: "PgDn",
  ShiftLeft: "Shift", ShiftRight: "R Shift", ControlLeft: "Ctrl", ControlRight: "R Ctrl", AltLeft: "Alt", AltRight: "R Alt",
  ArrowUp: "↑", ArrowDown: "↓", ArrowLeft: "←", ArrowRight: "→",
  Backquote: "`", Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Backslash: "\\", IntlBackslash: "\\",
  Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/",
  NumpadAdd: "Num +", NumpadSubtract: "Num -", NumpadMultiply: "Num *", NumpadDivide: "Num /", NumpadDecimal: "Num .",
};

/** A short, readable name for a physical key code ("KeyW" -> "W", "ShiftRight" -> "R Shift"). */
export function keyName(code: string | null): string {
  if (!code) return "—";
  if (KEY_NAMES[code]) return KEY_NAMES[code]!;
  let m = /^Key([A-Z])$/.exec(code);
  if (m) return m[1]!;
  m = /^Digit(\d)$/.exec(code);
  if (m) return m[1]!;
  m = /^Numpad(\d)$/.exec(code);
  if (m) return `Num ${m[1]}`;
  return code;
}

export type PadStyle = "xbox" | "ps";

const PAD_NAMES: Record<PadStyle, readonly string[]> = {
  xbox: ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Start", "L3", "R3", "↑", "↓", "←", "→", "Home"],
  ps: ["✕", "○", "□", "△", "L1", "R1", "L2", "R2", "Create", "Options", "L3", "R3", "↑", "↓", "←", "→", "PS"],
};

/** A button's name on the player's controller ("A" / "✕"). */
export function padName(button: number, style: PadStyle = "xbox"): string {
  return PAD_NAMES[style][button] ?? `#${button}`;
}

const KEYS_STORAGE = "niddynight.keys";
const PAD_STORAGE = "niddynight.padmap";

type KeyMap = Record<KeyAction, [string | null, string | null]>;

function loadKeys(): KeyMap {
  const out = Object.fromEntries(Object.entries(DEFAULT_KEYS).map(([k, v]) => [k, [v[0], v[1]]])) as KeyMap;
  try {
    const raw = JSON.parse(localStorage.getItem(KEYS_STORAGE) ?? "null") as unknown;
    if (raw && typeof raw === "object") {
      for (const a of Object.keys(out) as KeyAction[]) {
        const v = (raw as Record<string, unknown>)[a];
        if (Array.isArray(v) && v.length === 2 && v.every((c) => c === null || (typeof c === "string" && !isReservedKey(c)))) out[a] = [v[0] as string | null, v[1] as string | null];
      }
    }
  } catch { /* corrupt or no storage: defaults */ }
  dedupeKeys(out);
  return out;
}

/** A key may only do one thing: later duplicates (from hand-edited storage) are dropped. */
function dedupeKeys(map: KeyMap): void {
  const seen = new Set<string>();
  for (const a of Object.keys(map) as KeyAction[]) {
    for (const s of [0, 1] as const) {
      const c = map[a][s];
      if (!c) continue;
      if (seen.has(c)) map[a][s] = null;
      else seen.add(c);
    }
  }
}

function loadPad(): Record<PadAction, number> {
  const out = { ...DEFAULT_PAD } as Record<PadAction, number>;
  try {
    const raw = JSON.parse(localStorage.getItem(PAD_STORAGE) ?? "null") as unknown;
    if (raw && typeof raw === "object") {
      for (const a of Object.keys(out) as PadAction[]) {
        const v = (raw as Record<string, unknown>)[a];
        if (typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= 15 && !RESERVED_PAD.has(v)) out[a] = v;
      }
    }
  } catch { /* defaults */ }
  // Two actions on one button: fall back to the defaults entirely (can only happen with hand-edited storage).
  if (new Set(Object.values(out)).size !== Object.keys(out).length) return { ...DEFAULT_PAD } as Record<PadAction, number>;
  return out;
}

/** The result of a rebind: what (if anything) gave up its key or button. */
export interface RebindResult {
  ok: boolean;
  /** The action that lost the key / button to the new binding and got the old one instead. */
  swappedWith?: string;
  reason?: string;
}

export class Bindings {
  private keys: KeyMap = loadKeys();
  private pad: Record<PadAction, number> = loadPad();
  private codeToAction = new Map<string, KeyAction>();
  private listeners = new Set<() => void>();
  /** Bumped on every change (cheap "did anything change" checks for hint text). */
  version = 0;

  constructor() {
    this.reindex();
  }

  /** The action a physical key is bound to (null: none). */
  actionForCode(code: string): KeyAction | null {
    return this.codeToAction.get(code) ?? null;
  }

  /** The gameplay button a physical key holds down (0: none). */
  buttonForCode(code: string): number {
    const a = this.codeToAction.get(code);
    return a ? KEY_ACTIONS.find((k) => k.id === a)?.button ?? 0 : 0;
  }

  keysOf(action: KeyAction): readonly [string | null, string | null] {
    return this.keys[action];
  }

  padOf(action: PadAction): number {
    return this.pad[action];
  }

  /** Gameplay buttons held for a set of held pad buttons. */
  padButtons(held: (i: number) => boolean): number {
    let b = 0;
    for (const info of PAD_ACTIONS) if (info.buttons && held(this.pad[info.id])) b |= info.buttons;
    return b;
  }

  /** "W" (primary key; the alternate if there's no primary) for hints. */
  keyLabel(action: KeyAction): string {
    const [a, b] = this.keys[action];
    return keyName(a ?? b);
  }

  padLabel(action: PadAction, style: PadStyle = "xbox"): string {
    return padName(this.pad[action], style);
  }

  /** Bind `code` to one slot of an action; a key used elsewhere swaps over (that action gets this slot's old key). */
  setKey(action: KeyAction, slot: 0 | 1, code: string): RebindResult {
    if (isReservedKey(code)) return { ok: false, reason: `${keyName(code)} can't be bound` };
    const old = this.keys[action][slot];
    if (old === code) return { ok: true };
    let swappedWith: string | undefined;
    for (const other of Object.keys(this.keys) as KeyAction[]) {
      for (const s of [0, 1] as const) {
        if ((other !== action || s !== slot) && this.keys[other][s] === code) {
          this.keys[other][s] = other === action ? null : old;
          if (other !== action) swappedWith = KEY_ACTIONS.find((k) => k.id === other)?.label;
        }
      }
    }
    this.keys[action][slot] = code;
    this.changed(KEYS_STORAGE, this.keys);
    return { ok: true, swappedWith };
  }

  clearKey(action: KeyAction, slot: 0 | 1): void {
    if (this.keys[action][slot] === null) return;
    this.keys[action][slot] = null;
    this.changed(KEYS_STORAGE, this.keys);
  }

  resetKeys(): void {
    this.keys = Object.fromEntries(Object.entries(DEFAULT_KEYS).map(([k, v]) => [k, [v[0], v[1]]])) as KeyMap;
    this.changed(KEYS_STORAGE, null);
  }

  /** Bind a pad button; a button used by another action swaps over. */
  setPad(action: PadAction, button: number): RebindResult {
    if (RESERVED_PAD.has(button) || button < 0 || button > 15) return { ok: false, reason: "That button is kept for the menu" };
    const old = this.pad[action];
    if (old === button) return { ok: true };
    let swappedWith: string | undefined;
    for (const other of Object.keys(this.pad) as PadAction[]) {
      if (other !== action && this.pad[other] === button) {
        this.pad[other] = old;
        swappedWith = PAD_ACTIONS.find((p) => p.id === other)?.label;
      }
    }
    this.pad[action] = button;
    this.changed(PAD_STORAGE, this.pad);
    return { ok: true, swappedWith };
  }

  resetPad(): void {
    this.pad = { ...DEFAULT_PAD } as Record<PadAction, number>;
    this.changed(PAD_STORAGE, null);
  }

  /** Every keyboard binding is the default one. */
  get keysAreDefault(): boolean {
    return (Object.keys(DEFAULT_KEYS) as KeyAction[]).every((a) => this.keys[a][0] === DEFAULT_KEYS[a][0] && this.keys[a][1] === DEFAULT_KEYS[a][1]);
  }

  get padIsDefault(): boolean {
    return (Object.keys(DEFAULT_PAD) as PadAction[]).every((a) => this.pad[a] === DEFAULT_PAD[a]);
  }

  onChange(cb: () => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  private reindex(): void {
    this.codeToAction.clear();
    for (const a of Object.keys(this.keys) as KeyAction[]) for (const c of this.keys[a]) if (c) this.codeToAction.set(c, a);
  }

  private changed(storageKey: string, value: unknown): void {
    this.reindex();
    this.version++;
    try {
      if (value === null) localStorage.removeItem(storageKey);
      else localStorage.setItem(storageKey, JSON.stringify(value));
    } catch { /* private mode: this session only */ }
    for (const cb of this.listeners) cb();
  }
}

/** The app's bindings (one per page). */
export const bindings = new Bindings();
