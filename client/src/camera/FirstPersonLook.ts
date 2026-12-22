import { MOVEMENT, clamp, normalizeAngle } from "@niddynight/shared";
import { clientConfig } from "../core/config.js";
import { uiPrefs } from "../ui/uiSettings.js";

/**
 * Mouse look via the Pointer Lock API. Yaw/pitch are updated directly from
 * mouse events (not per sim tick) so looking around is never limited by the
 * simulation rate; each sim tick samples the current values into its input.
 */
export class FirstPersonLook {
  yaw = 0;
  pitch = 0;
  private looseLook = false;
  private lockChangeListeners: Array<(locked: boolean) => void> = [];

  constructor(private readonly element: HTMLElement) {
    document.addEventListener("pointerlockchange", this.onLockChange);
    document.addEventListener("mousemove", this.onMouseMove);
  }

  get locked(): boolean {
    return document.pointerLockElement === this.element;
  }

  /** Back in play but the browser won't capture the mouse yet: it turns the view anyway, as far as the screen goes. */
  set loose(on: boolean) {
    this.looseLook = on;
    this.element.style.cursor = on ? "none" : "";
  }

  /** Must be called from a user gesture (click). */
  async requestLock(): Promise<void> {
    if (this.locked) return;
    try {
      // unadjustedMovement gives raw mouse deltas (no OS acceleration) where supported.
      await this.element.requestPointerLock({ unadjustedMovement: true });
    } catch {
      try {
        await this.element.requestPointerLock();
      } catch {
        // Browsers refuse re-locking for ~1 s after Esc: the caller asks again.
      }
    }
  }

  releaseLock(): void {
    if (this.locked) document.exitPointerLock();
  }

  onLockChanged(cb: (locked: boolean) => void): void {
    this.lockChangeListeners.push(cb);
  }

  dispose(): void {
    document.removeEventListener("pointerlockchange", this.onLockChange);
    document.removeEventListener("mousemove", this.onMouseMove);
    this.lockChangeListeners = [];
  }

  private onLockChange = (): void => {
    for (const cb of this.lockChangeListeners) cb(this.locked);
  };

  private onMouseMove = (e: MouseEvent): void => {
    if (!this.locked && !this.looseLook) return;
    // Look speed and invert from Settings › Controls (defaults: 1×, not inverted).
    const s = clientConfig.mouseSensitivity * uiPrefs.mouseSens;
    const dy = uiPrefs.mouseInvert ? -e.movementY : e.movementY;
    this.yaw = normalizeAngle(this.yaw - e.movementX * s);
    this.pitch = clamp(this.pitch - dy * s, -MOVEMENT.pitchLimit, MOVEMENT.pitchLimit);
  };
}
