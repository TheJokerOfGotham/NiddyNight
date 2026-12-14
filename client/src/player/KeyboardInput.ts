import { Button } from "@niddynight/shared";

/** Physical key codes (layout-independent: WASD stays in place on AZERTY etc.). */
const KEY_TO_BUTTON: Record<string, number> = {
  KeyW: Button.Forward,
  ArrowUp: Button.Forward,
  KeyS: Button.Back,
  ArrowDown: Button.Back,
  KeyA: Button.Left,
  ArrowLeft: Button.Left,
  KeyD: Button.Right,
  ArrowRight: Button.Right,
  Space: Button.Jump,
  ShiftLeft: Button.Sprint,
  ShiftRight: Button.Sprint,
  KeyR: Button.Revert,
  KeyE: Button.Interact,
  KeyQ: Button.Ability1,
  KeyF: Button.Ability2,
  KeyC: Button.Roll,
};

/**
 * Tracks held movement keys as a button bitmask. Keys are ignored while typing
 * in a text field, and all keys are released when the window loses focus so a
 * key can never get "stuck" held down.
 *
 * Presses are latched until the next sample: a tap shorter than one frame
 * (easy at low frame rates) still reaches at least one simulation tick.
 */
export class KeyboardInput {
  private held = new Set<string>();
  private latched = 0;
  enabled = false;

  constructor() {
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.clear);
  }

  /** Buttons for one simulation tick: currently held keys plus any press since the last sample. */
  sample(): number {
    if (!this.enabled) return 0;
    let b = this.latched;
    this.latched = 0;
    for (const code of this.held) b |= KEY_TO_BUTTON[code] ?? 0;
    return b;
  }

  clear = (): void => {
    this.held.clear();
    this.latched = 0;
  };

  dispose(): void {
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.clear);
  }

  private onKeyDown = (e: KeyboardEvent): void => {
    if (!this.enabled || isTyping(e.target)) return;
    const button = KEY_TO_BUTTON[e.code];
    if (button !== undefined) {
      this.held.add(e.code);
      this.latched |= button;
      e.preventDefault(); // stop Space/arrows from scrolling the page
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.held.delete(e.code);
  };
}

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement;
}
