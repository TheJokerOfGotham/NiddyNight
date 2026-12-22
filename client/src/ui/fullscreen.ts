import { el } from "./dom.js";

/**
 * Full screen: the game is made for it. The Graphics page has the switch. Where the
 * browser allows it (Chromium) Esc belongs to the game while in full screen, so it opens and closes the
 * menu without leaving full screen; holding Esc, F11 or the switch leaves it. Elsewhere Esc leaves it.
 */

export function isFullscreen(): boolean {
  return !!document.fullscreenElement;
}

export async function toggleFullscreen(): Promise<void> {
  try {
    if (isFullscreen()) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: "hide" });
  } catch {
    /* not allowed here (iframe, no user gesture): nothing to do */
  }
}

/** Not in TypeScript's DOM library: Chromium's Keyboard Lock. */
interface KeyboardLock { lock?(codes: string[]): Promise<void>; unlock?(): void }

function refresh(): void {
  const keyboard = (navigator as Navigator & { keyboard?: KeyboardLock }).keyboard;
  if (isFullscreen()) void keyboard?.lock?.(["Escape"]).catch(() => {});
  else keyboard?.unlock?.();
  el<HTMLInputElement>("fullscreen").checked = isFullscreen();
}

/** Wire the switch (once, at start-up). Hidden where the browser can't go full screen. */
export function initFullscreen(): void {
  const supported = typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled !== false;
  const box = el<HTMLInputElement>("fullscreen");
  if (!supported) { box.closest<HTMLElement>(".set-row")!.hidden = true; return; }
  // The browser may refuse: the switch follows what actually happened.
  box.addEventListener("change", () => void toggleFullscreen().then(refresh));
  document.addEventListener("fullscreenchange", refresh);
  refresh();
}
