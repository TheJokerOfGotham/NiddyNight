/**
 * Full screen: the game is made for it. Any button with the `fs-btn` class
 * toggles it and shows the current state. (Esc first frees the mouse and
 * opens the menu; the browser leaves full screen on a second Esc or F11.)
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

function refresh(): void {
  const on = isFullscreen();
  for (const b of document.querySelectorAll<HTMLButtonElement>(".fs-btn")) {
    const label = b.querySelector(".mi-label") ?? b;
    label.textContent = on ? "Exit full screen" : "Full screen";
    b.setAttribute("aria-pressed", String(on));
  }
}

/** Wire every `.fs-btn` (once, at start-up). Hidden where the browser can't go full screen. */
export function initFullscreenButtons(): void {
  const supported = typeof document.documentElement.requestFullscreen === "function" && document.fullscreenEnabled !== false;
  for (const b of document.querySelectorAll<HTMLButtonElement>(".fs-btn")) {
    if (!supported) { b.hidden = true; continue; }
    b.addEventListener("click", () => void toggleFullscreen());
  }
  document.addEventListener("fullscreenchange", refresh);
  refresh();
}
