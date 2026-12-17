import type { PadStyle } from "./bindings.js";

/**
 * Which input the player is on right now (keyboard / mouse or controller),
 * for hint glyphs and menu prompts. Whichever was used last wins; small
 * mouse jitter doesn't count. One per page, shared by every screen.
 */

let kbmLastUsed = 0;
let padLastUsed = -Infinity;
let padConnected = false;
let padStyle: PadStyle = "xbox";

const onKbm = (e: Event): void => {
  if (!e.isTrusted) return; // synthetic keys come from the controller bridge
  if (e instanceof MouseEvent && e.type === "mousemove" && Math.hypot(e.movementX, e.movementY) < 4) return;
  kbmLastUsed = performance.now();
};
for (const t of ["keydown", "mousedown", "mousemove"]) window.addEventListener(t, onKbm, true);

export const inputDevice = {
  /** performance.now() of the last real keyboard / mouse input. */
  get kbmLastUsed(): number {
    return kbmLastUsed;
  },
  /** The player is on the controller (used it more recently than keyboard and mouse). */
  get usingPad(): boolean {
    return padConnected && padLastUsed > kbmLastUsed;
  },
  get current(): "kbm" | "pad" {
    return this.usingPad ? "pad" : "kbm";
  },
  /** Button names / glyphs to show: Xbox or PlayStation. */
  get padStyle(): PadStyle {
    return padStyle;
  },
  /** Called every frame by whoever polls the controller. */
  updatePad(connected: boolean, lastUsed: number, id: string): void {
    padConnected = connected;
    padLastUsed = lastUsed;
    padStyle = connected && /054c|dualsense|dualshock|playstation|ps[345]\b/i.test(id) ? "ps" : "xbox";
  },
};
