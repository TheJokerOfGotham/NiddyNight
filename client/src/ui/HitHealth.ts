import type { HitMessage } from "@niddynight/shared";
import { el } from "./dom.js";

/** A bar stays this long after the last hit on that target, then fades. */
const SHOW_MS = 3000;
const FADE_MS = 300;
/** How long the marker on the crosshair stays. */
const MARKER_MS = 160;
/** The target's body may arrive a patch after the message (a disguise that just broke). */
const ARRIVE_MS = 600;

/** Where a target's bar goes, in CSS pixels; "hidden": we know where it is but can't see it; null: no longer sent to us. */
export type HitPlace = { x: number; y: number } | "hidden" | null;

interface Bar {
  root: HTMLDivElement;
  fill: HTMLElement;
  trail: HTMLElement;
  at: number;
  /** Full pool the bar is drawn against (HitMessage.max). */
  max: number;
  found: boolean;
  transform: string;
}

/**
 * Hunter only: a health bar floating over each survivor the hunter just hit, and a short
 * marker on the crosshair. Driven by the server's `hit` messages; a disguised survivor and
 * a decoy get exactly the same bar, and nothing here says which or whose it is.
 */
export class HitHealth {
  private readonly root = el("hit-bars");
  private readonly marker = el("hit-marker");
  private readonly bars = new Map<string, Bar>();
  private markerTimer = 0;

  hit(msg: HitMessage, now: number): void {
    const pct = (v: number) => `${(Math.min(1, Math.max(0, v / msg.max)) * 100).toFixed(0)}%`;
    let b = this.bars.get(msg.target);
    // The survivor whose disguise the last hit broke: this one is off their own health, so a new bar.
    if (b && b.max !== msg.max) {
      b.root.remove();
      this.bars.delete(msg.target);
      b = undefined;
    }
    if (!b) {
      const root = document.createElement("div");
      root.className = "hit-bar";
      root.hidden = true;
      root.innerHTML = '<div class="hb-track"><div class="hb-trail"></div><div class="hb-fill"></div></div>';
      const part = (c: string) => root.querySelector<HTMLElement>(c)!;
      b = { root, fill: part(".hb-fill"), trail: part(".hb-trail"), at: now, max: msg.max, found: false, transform: "" };
      // Starts at what they had before the blow, so the loss is seen to drain.
      b.fill.style.width = b.trail.style.width = pct(msg.health + msg.damage);
      this.bars.set(msg.target, b);
      this.root.appendChild(root);
      void root.offsetWidth;
    }
    b.at = now;
    b.fill.style.width = b.trail.style.width = pct(msg.health);

    this.marker.classList.add("on");
    window.clearTimeout(this.markerTimer);
    this.markerTimer = window.setTimeout(() => this.marker.classList.remove("on"), MARKER_MS);
  }

  /** Every frame: keeps each bar over its target, and drops those that are over or gone. */
  update(now: number, place: (target: string) => HitPlace): void {
    for (const [target, b] of this.bars) {
      const age = now - b.at;
      const p = place(target);
      if (p) b.found = true;
      if (age > SHOW_MS + FADE_MS || (!p && (b.found || age > ARRIVE_MS))) {
        b.root.remove();
        this.bars.delete(target);
        continue;
      }
      const at = p === "hidden" ? null : p;
      if (b.root.hidden !== !at) b.root.hidden = !at;
      b.root.classList.toggle("fading", age > SHOW_MS);
      if (!at) continue;
      const t = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      if (t !== b.transform) b.root.style.transform = b.transform = t;
    }
  }

  clear(): void {
    if (this.bars.size === 0) return;
    for (const b of this.bars.values()) b.root.remove();
    this.bars.clear();
    window.clearTimeout(this.markerTimer);
    this.marker.classList.remove("on");
  }
}
