import { bindings } from "../input/bindings.js";

/**
 * Tracks held movement keys as a button bitmask (which key does what comes
 * from the player's bindings; see input/bindings.ts). Keys are ignored while typing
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
    for (const code of this.held) b |= bindings.buttonForCode(code);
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
    const button = bindings.buttonForCode(e.code);
    if (button !== 0) {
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
