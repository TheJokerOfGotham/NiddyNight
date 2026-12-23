import { Button, MOVEMENT, clamp, normalizeAngle, type DriveInput } from "@niddynight/shared";
import { bindings } from "../input/bindings.js";
import { padDrive } from "./padDrive.js";
import { STANDARD_NAMES, controllerName, resolveLayout, translatePad, type LayoutSource, type PadLayoutKind } from "./padLayouts.js";

/**
 * Controller support via the browser Gamepad API ("standard" mapping: Xbox
 * names, PlayStation in brackets). Polled once per animation frame; gameplay
 * reads the same Button bitmask the keyboard produces. Only the tractor is
 * analog (see `drive`).
 *
 * Defaults below; the player can remap gameplay buttons in Settings ›
 * Controller (input/bindings.ts). Start and the menu buttons are fixed.
 *
 *   Left stick  move            Right stick  look
 *   A (✕)       jump            B (○)        return to normal form
 *   X (□)       interact (hold) / skill check (press)
 *   Y (△)       ready / not ready (farm warm-up)
 *   LB (L1)     ability 1: Prop Scan / decoy
 *   RB (R1)     ability 2: Ground Slam / burst
 *   LT (L2)     sprint (human) · roll (round props)
 *   RT (R2)     swing / copy a prop
 *   Tractor     RT gas · LT brake / reverse · left stick steers
 *   D-pad ↑ / ↓ mic mute / Global Voice · ← / → spectate, lineup role
 *   Start       menu
 * Menus: D-pad / left stick move between buttons, A confirms, B goes back.
 *
 * Pads the browser doesn't map itself (many budget / Android-style pads) are
 * translated to the standard layout first (see padLayouts.ts), so everything
 * below reads standard indices.
 */
export const PAD = {
  A: 0, B: 1, X: 2, Y: 3, LB: 4, RB: 5, LT: 6, RT: 7, View: 8, Start: 9, L3: 10, R3: 11,
  Up: 12, Down: 13, Left: 14, Right: 15,
} as const;

const MOVE_DEADZONE = 0.35;
const LOOK_DEADZONE = 0.12;
const TRIGGER_DOWN = 0.4;
/** Full right-stick deflection turns this fast (rad/s); the response curve is squared for fine aim. */
const LOOK_YAW_SPEED = 3.4;
const LOOK_PITCH_SPEED = 2.4;
const SETTINGS_KEY = "niddynight.pad";
const LAYOUTS_KEY = "niddynight.padLayouts";

/** The player's layout choice per controller (Gamepad.id), kept in localStorage. */
function loadLayoutChoices(): Record<string, PadLayoutKind> {
  try {
    const raw = JSON.parse(localStorage.getItem(LAYOUTS_KEY) ?? "{}") as unknown;
    return raw && typeof raw === "object" ? (raw as Record<string, PadLayoutKind>) : {};
  } catch {
    return {};
  }
}

/** Player settings for the controller (kept in localStorage). */
export interface PadSettings {
  /** Look speed multiplier, 0.25..2. */
  sensitivity: number;
  invertY: boolean;
  rumble: boolean;
}

export function loadPadSettings(): PadSettings {
  const d: PadSettings = { sensitivity: 1, invertY: false, rumble: true };
  try {
    const raw = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") as Partial<PadSettings>;
    return {
      sensitivity: typeof raw.sensitivity === "number" ? clamp(raw.sensitivity, 0.25, 2) : d.sensitivity,
      invertY: typeof raw.invertY === "boolean" ? raw.invertY : d.invertY,
      rumble: typeof raw.rumble === "boolean" ? raw.rumble : d.rumble,
    };
  } catch {
    return d;
  }
}

export function savePadSettings(s: PadSettings): void {
  try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch { /* private mode */ }
}
/** Menu navigation: first repeat after this long, then every `NAV_REPEAT` s. */
const NAV_DELAY = 0.4;
const NAV_REPEAT = 0.14;

export class GamepadInput {
  /** A controller is connected (the first one with the standard mapping). */
  connected = false;
  /** performance.now() of the last real controller input (button or stick). */
  lastUsed = -Infinity;
  private down: boolean[] = [];
  private prev: boolean[] = [];
  /** Button values 0..1 (triggers are analog). */
  private values: number[] = [];
  private axes: number[] = [0, 0, 0, 0];
  private latched = 0;
  private navHeld: { dir: string; t: number; next: number } | null = null;
  private pad: Gamepad | null = null;
  settings: PadSettings = loadPadSettings();
  /** Active controller: Gamepad.id, a readable name, and the layout it is read with. */
  id = "";
  name = "";
  layout: PadLayoutKind = "standard";
  layoutSource: LayoutSource = "browser";
  private layoutChoices = loadLayoutChoices();
  private relayout = false;

  /** The player's layout for the active controller (null: automatic). Remembered per controller. */
  chooseLayout(kind: PadLayoutKind | null): void {
    if (!this.id) return;
    if (kind) this.layoutChoices[this.id] = kind;
    else delete this.layoutChoices[this.id];
    try { localStorage.setItem(LAYOUTS_KEY, JSON.stringify(this.layoutChoices)); } catch { /* private mode */ }
    this.relayout = true; // re-resolve on the next poll
  }

  /** The layout the player chose for the active controller, if any. */
  get chosenLayout(): PadLayoutKind | null {
    return (this.id && this.layoutChoices[this.id]) || null;
  }

  /** Standard names of the buttons held now (the controls guide shows them as a live check). */
  heldNames(): string[] {
    return STANDARD_NAMES.filter((_, i) => this.down[i]);
  }

  /** Read the controller; call once per frame before using anything else. */
  poll(dt: number): void {
    this.prev = this.down;
    const pads = typeof navigator.getGamepads === "function" ? navigator.getGamepads() : [];
    const pad = [...pads].find((p): p is Gamepad => !!p && p.connected && p.mapping === "standard") ?? [...pads].find((p): p is Gamepad => !!p && p.connected) ?? null;
    this.connected = !!pad;
    this.pad = pad;
    if (!pad) {
      this.id = this.name = "";
      this.down = [];
      this.values = [];
      this.axes = [0, 0, 0, 0];
      this.navHeld = null;
      return;
    }
    if (pad.id !== this.id || this.relayout) {
      this.relayout = false;
      this.id = pad.id;
      this.name = controllerName(pad.id);
      const r = resolveLayout(pad, this.layoutChoices[pad.id]);
      this.layout = r.kind;
      this.layoutSource = r.source;
    }
    const st = translatePad(pad, this.layout);
    this.down = st.pressed.map((p, i) => (i === PAD.LT || i === PAD.RT ? st.values[i]! > TRIGGER_DOWN : p));
    this.axes = st.axes;
    this.values = st.values;
    const any = this.down.some((d) => d) || this.axes.some((a, i) => Math.abs(a) > (i < 2 ? MOVE_DEADZONE : LOOK_DEADZONE));
    if (any) this.lastUsed = performance.now();
    for (const i of this.spent) if (!this.down[i]) this.spent.delete(i);
    // Latch fresh presses so a tap shorter than a simulation tick still counts.
    this.latched |= this.heldButtons();
    if (this.navHeld) this.navHeld.t += dt;
  }

  /** Recently used (the player is on the controller rather than mouse and keyboard). */
  get active(): boolean {
    return this.connected && performance.now() - this.lastUsed < 30_000;
  }

  private readonly spent = new Set<number>();

  /** The button went down this frame. */
  pressed(i: number): boolean {
    return !!this.down[i] && !this.prev[i];
  }

  held(i: number): boolean {
    return !!this.down[i];
  }

  /** The first button that went down this frame (-1: none); for rebinding. */
  anyPressed(): number {
    for (let i = 0; i < this.down.length; i++) if (this.down[i] && !this.prev[i]) return i;
    return -1;
  }

  /** Gameplay buttons for one simulation tick (held now, or pressed since the last sample). */
  sample(): number {
    const b = this.latched | this.heldButtons();
    this.latched = 0;
    return b;
  }

  /** Driving the tractor: analog gas, brake and steering (null: nothing touched). The pedals follow the bindings. */
  drive(): DriveInput | null {
    const v = (i: number) => this.values[i] ?? 0;
    return padDrive(v(bindings.padOf("primary")), v(bindings.padOf("sprint")), this.axes[0]!, this.axes[1]!);
  }

  /** Forget latched presses (e.g. when gameplay input is switched off). */
  clear(): void {
    this.latched = 0;
  }

  /** What is held now did its job (it closed a menu): it plays no part in the game until let go. */
  spendHeld(): void {
    this.down.forEach((d, i) => { if (d) this.spent.add(i); });
    this.latched = 0;
  }

  private heldButtons(): number {
    // Held pad buttons -> gameplay buttons, as bound (props can't sprint and humans can't roll, so one button does both).
    let b = bindings.padButtons((i) => !!this.down[i] && !this.spent.has(i));
    const [x, y] = [this.axes[0]!, this.axes[1]!];
    if (Math.hypot(x, y) > MOVE_DEADZONE) {
      // 8 directions (movement is digital, like WASD).
      const a = Math.atan2(y, x);
      const s = Math.sin(a), c = Math.cos(a);
      if (s < -0.38) b |= Button.Forward;
      if (s > 0.38) b |= Button.Back;
      if (c < -0.38) b |= Button.Left;
      if (c > 0.38) b |= Button.Right;
    }
    return b;
  }

  /** Turn the view with the right stick. */
  applyLook(look: { yaw: number; pitch: number }, dt: number): void {
    const curve = (v: number) => {
      const m = Math.abs(v);
      if (m < LOOK_DEADZONE) return 0;
      const t = (m - LOOK_DEADZONE) / (1 - LOOK_DEADZONE);
      return Math.sign(v) * t * t;
    };
    const rx = curve(this.axes[2]!), ry = curve(this.axes[3]!);
    if (rx === 0 && ry === 0) return;
    const k = this.settings.sensitivity;
    look.yaw = normalizeAngle(look.yaw - rx * LOOK_YAW_SPEED * k * dt);
    look.pitch = clamp(look.pitch - (this.settings.invertY ? -ry : ry) * LOOK_PITCH_SPEED * k * dt, -MOVEMENT.pitchLimit, MOVEMENT.pitchLimit);
  }

  /**
   * A short vibration (strength 0..1), if the controller can and the player
   * hasn't turned it off. Browsers without vibration support ignore it.
   */
  rumble(strength: number, ms: number): void {
    this.vibrate(strength, strength * 0.8, ms);
  }

  /** A light tap in the hand for the menus: the small motor only, far softer than anything in play. */
  tap(strength: number, ms: number): void {
    this.vibrate(0, strength, ms);
  }

  private vibrate(strong: number, weak: number, ms: number): void {
    if (!this.settings.rumble || !this.pad) return;
    const act = (this.pad as Gamepad & { vibrationActuator?: { playEffect?: (type: string, p: object) => Promise<unknown> } }).vibrationActuator;
    void act?.playEffect?.("dual-rumble", { startDelay: 0, duration: ms, strongMagnitude: clamp(strong, 0, 1), weakMagnitude: clamp(weak, 0, 1) })?.catch(() => {});
  }

  /**
   * Menu navigation from the D-pad or left stick, with key-repeat while held:
   * "up" / "down" / "left" / "right" on the frame it fires, else null.
   */
  nav(): "up" | "down" | "left" | "right" | null {
    const [x, y] = [this.axes[0]!, this.axes[1]!];
    const dir = this.down[PAD.Up] || y < -0.6 ? "up" : this.down[PAD.Down] || y > 0.6 ? "down" : this.down[PAD.Left] || x < -0.6 ? "left" : this.down[PAD.Right] || x > 0.6 ? "right" : null;
    if (!dir) { this.navHeld = null; return null; }
    if (!this.navHeld || this.navHeld.dir !== dir) {
      this.navHeld = { dir, t: 0, next: NAV_DELAY };
      return dir;
    }
    if (this.navHeld.t >= this.navHeld.next) {
      this.navHeld.next += NAV_REPEAT;
      return dir;
    }
    return null;
  }
}
