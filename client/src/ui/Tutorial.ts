import { el } from "./dom.js";
import { PAD_BUTTON } from "../input/bindings.js";
import { keyTok, padTok, renderRich } from "./glyphs.js";
import { TUTORIALS, TUTORIAL_IMAGE_SIZE, fillKeys, fillKeysRich, type TutorialMark, type TutorialRole } from "./tutorialSlides.js";

/**
 * How to Play: an optional slideshow (one per role) over everything else.
 *
 * - Opened from the title screen, the in-room lobby panel and the pause menu;
 *   never automatically.
 * - While open it swallows keydown in the capture phase, so movement, Enter
 *   (ready), T / V / M and the like never reach the game; keyup still passes,
 *   so nothing is left held. It covers the canvas, so no click can request
 *   pointer lock either. The game keeps running underneath, untouched.
 * - Completion is remembered per role in localStorage ("done" on Finish,
 *   "skipped" on Skip); either can be replayed any time.
 * - Images load lazily: only the current slide, plus the neighbours preloaded.
 */

type Progress = Partial<Record<TutorialRole, "done" | "skipped">>;

const STORAGE_KEY = "niddynight.tutorial";
const SVG_NS = "http://www.w3.org/2000/svg";
const ROLES: TutorialRole[] = ["survivor", "hunter"];
const imageUrl = (file: string) => `${import.meta.env.BASE_URL}tutorial/${file}`;

function loadProgress(): Progress {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? "{}") as Record<string, unknown>;
    const out: Progress = {};
    for (const r of ROLES) if (raw[r] === "done" || raw[r] === "skipped") out[r] = raw[r];
    return out;
  } catch {
    return {};
  }
}

export class Tutorial {
  private readonly root = el("tutorial");
  private readonly img = el("tut-img") as HTMLImageElement;
  private readonly marks = el("tut-marks") as unknown as SVGSVGElement;
  private readonly labels = el("tut-labels");
  private readonly stage = el("tut-stage");
  private readonly heading = el("tut-heading");
  private readonly lines = el("tut-lines");
  private readonly step = el("tut-step");
  private readonly dots = el("tut-dots");
  private readonly prevBtn = el("tut-prev") as HTMLButtonElement;
  private readonly nextBtn = el("tut-next") as HTMLButtonElement;
  private readonly skipBtn = el("tut-skip") as HTMLButtonElement;
  private role: TutorialRole = "survivor";
  private index = 0;
  private progress = loadProgress();
  private returnFocus: Element | null = null;
  private readonly preloaded = new Set<string>();
  /** Which key names to show: keyboard / mouse, or controller (set by the app). */
  deviceOf: () => "kbm" | "pad" = () => "kbm";

  constructor() {
    this.prevBtn.addEventListener("click", () => this.go(this.index - 1));
    this.nextBtn.addEventListener("click", () => this.next());
    this.skipBtn.addEventListener("click", () => this.skip());
    el("tut-close").addEventListener("click", () => this.close());
    for (const tab of this.root.querySelectorAll<HTMLButtonElement>(".tut-tab")) {
      tab.addEventListener("click", () => this.setRole(tab.dataset.role as TutorialRole));
    }
    // Click on the dimmed backdrop (outside the panel) exits too.
    this.root.addEventListener("click", (e) => { if (e.target === this.root) this.close(); });
    this.img.addEventListener("load", () => this.stage.classList.remove("loading"));
    this.img.addEventListener("error", () => this.stage.classList.remove("loading"));
    this.refreshBadges();
  }

  get isOpen(): boolean {
    return !this.root.hidden;
  }

  /** Open on a role (default: the first one not finished yet), from the first slide. */
  open(role?: TutorialRole | null): void {
    const start = role ?? ROLES.find((r) => this.progress[r] !== "done") ?? "survivor";
    if (!this.isOpen) {
      this.returnFocus = document.activeElement;
      this.root.hidden = false;
      window.addEventListener("keydown", this.onKey, true);
      if (document.pointerLockElement) document.exitPointerLock();
    }
    this.setRole(start);
    this.nextBtn.focus({ preventScroll: true });
  }

  close(): void {
    if (!this.isOpen) return;
    this.root.hidden = true;
    window.removeEventListener("keydown", this.onKey, true);
    // Back to the opener on the title screen (keyboard users); in a room, leave nothing focused:
    // Enter is the Ready key there, and a focused button would click itself as well.
    const back = this.returnFocus;
    this.returnFocus = null;
    if (back instanceof HTMLElement && back.isConnected && back.closest("#lobby")) back.focus({ preventScroll: true });
    else (document.activeElement as HTMLElement | null)?.blur?.();
  }

  private setRole(role: TutorialRole): void {
    this.role = role;
    for (const tab of this.root.querySelectorAll<HTMLButtonElement>(".tut-tab")) {
      const on = tab.dataset.role === role;
      tab.classList.toggle("active", on);
      tab.setAttribute("aria-selected", String(on));
    }
    const slides = TUTORIALS[role].slides;
    this.dots.replaceChildren(...slides.map((s, i) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "tut-dot";
      b.title = `${i + 1}. ${s.heading}`;
      b.setAttribute("aria-label", `Slide ${i + 1}: ${s.heading}`);
      b.addEventListener("click", () => this.go(i));
      li.append(b);
      return li;
    }));
    this.index = -1;
    this.go(0);
  }

  private go(i: number): void {
    const slides = TUTORIALS[this.role].slides;
    const n = Math.max(0, Math.min(slides.length - 1, i));
    if (n === this.index) return;
    this.index = n;
    const slide = slides[n]!;
    const last = n === slides.length - 1;

    const src = imageUrl(slide.image);
    if (!this.img.src.endsWith(src)) {
      this.stage.classList.toggle("loading", !this.preloaded.has(src));
      this.img.src = src;
    }
    this.img.alt = slide.alt;
    this.renderMarks(slide.marks);
    this.heading.textContent = slide.heading;
    this.lines.replaceChildren(...slide.lines.map((t) => {
      const li = document.createElement("li");
      renderRich(li, fillKeysRich(t, this.deviceOf()));
      return li;
    }));
    this.step.textContent = `${TUTORIALS[this.role].title} · ${n + 1} of ${slides.length}`;
    const keys = this.root.querySelector(".tut-keys");
    if (keys instanceof HTMLElement) renderRich(keys, this.deviceOf() === "pad" ? `${padTok(PAD_BUTTON.Left)}${padTok(PAD_BUTTON.Right)} Move · ${padTok(PAD_BUTTON.A)} Next · ${padTok(PAD_BUTTON.B)} Exit` : `${keyTok("←")}${keyTok("→")} Move · ${keyTok("Enter")} Next · ${keyTok("Esc")} Exit`);
    this.dots.querySelectorAll(".tut-dot").forEach((d, k) => {
      d.classList.toggle("active", k === n);
      d.classList.toggle("seen", k < n);
      if (k === n) d.setAttribute("aria-current", "step"); else d.removeAttribute("aria-current");
    });
    this.prevBtn.disabled = n === 0;
    this.nextBtn.textContent = last ? "Finish" : "Next →";
    this.nextBtn.classList.toggle("finish", last);
    this.skipBtn.hidden = last;
    // Replay the slide-in animation.
    this.stage.classList.remove("enter");
    void this.stage.offsetWidth;
    this.stage.classList.add("enter");
    // Preload the neighbours so Next / Previous show instantly.
    for (const k of [n + 1, n - 1]) {
      const s = slides[k];
      if (s) this.preload(imageUrl(s.image));
    }
  }

  private preload(src: string): void {
    if (this.preloaded.has(src)) return;
    this.preloaded.add(src);
    const im = new Image();
    im.decoding = "async";
    im.src = src;
  }

  private next(): void {
    const slides = TUTORIALS[this.role].slides;
    if (this.index < slides.length - 1) { this.go(this.index + 1); return; }
    if (this.index >= slides.length) { this.close(); return; } // the end card's "Close"
    this.finish();
  }

  private finish(): void {
    this.save(this.role, "done");
    // Offer the other role next if it hasn't been finished; otherwise we're done.
    const other = ROLES.find((r) => r !== this.role && this.progress[r] !== "done");
    if (other) this.showOffer(other);
    else this.close();
  }

  private skip(): void {
    if (this.progress[this.role] !== "done") this.save(this.role, "skipped");
    this.close();
  }

  /** After finishing one role: a small end card offering the other tutorial. */
  private showOffer(other: TutorialRole): void {
    this.index = TUTORIALS[this.role].slides.length; // past the end
    this.heading.textContent = `${TUTORIALS[this.role].title} tutorial complete`;
    const li = document.createElement("li");
    li.textContent = `Want to learn the ${TUTORIALS[other].title} side too? ${TUTORIALS[other].blurb}`;
    this.lines.replaceChildren(li);
    this.step.textContent = "All done";
    this.dots.querySelectorAll(".tut-dot").forEach((d) => { d.classList.remove("active"); d.classList.add("seen"); d.removeAttribute("aria-current"); });
    this.renderMarks([]);
    this.prevBtn.disabled = false;
    this.skipBtn.hidden = true;
    this.nextBtn.textContent = "Close";
    this.nextBtn.classList.remove("finish");
    const offer = document.createElement("button");
    offer.type = "button";
    offer.className = "tut-offer";
    offer.textContent = `Start the ${TUTORIALS[other].title} tutorial →`;
    offer.addEventListener("click", () => this.setRole(other));
    const li2 = document.createElement("li");
    li2.className = "tut-offer-row";
    li2.append(offer);
    this.lines.append(li2);
    offer.focus({ preventScroll: true });
  }

  private save(role: TutorialRole, state: "done" | "skipped"): void {
    this.progress[role] = state;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress)); } catch { /* private mode: session only */ }
    this.refreshBadges();
  }

  /** "New" on the entry buttons until a tutorial was finished or skipped; ✓ on finished role tabs. */
  private refreshBadges(): void {
    const fresh = !ROLES.some((r) => this.progress[r]);
    for (const b of document.querySelectorAll<HTMLElement>(".htp-btn")) b.classList.toggle("fresh", fresh);
    for (const tab of this.root.querySelectorAll<HTMLElement>(".tut-tab")) {
      tab.classList.toggle("done", this.progress[tab.dataset.role as TutorialRole] === "done");
    }
  }

  private readonly onKey = (e: KeyboardEvent): void => {
    if (!this.isOpen) return;
    // Nothing reaches the game while the tutorial is open.
    e.stopPropagation();
    if (e.repeat && e.code !== "ArrowLeft" && e.code !== "ArrowRight") { if (e.code !== "Tab") e.preventDefault(); return; }
    const onButton = e.target instanceof HTMLButtonElement && this.root.contains(e.target);
    const pastEnd = this.index >= TUTORIALS[this.role].slides.length;
    switch (e.code) {
      case "ArrowRight": case "PageDown": case "KeyD":
        e.preventDefault();
        if (!pastEnd) this.next();
        break;
      case "ArrowLeft": case "PageUp": case "KeyA":
        e.preventDefault();
        this.go(pastEnd ? TUTORIALS[this.role].slides.length - 1 : this.index - 1);
        break;
      case "Home": e.preventDefault(); this.go(0); break;
      case "End": e.preventDefault(); this.go(TUTORIALS[this.role].slides.length - 1); break;
      case "Escape": e.preventDefault(); this.close(); break;
      case "Enter": case "NumpadEnter": case "Space":
        // A focused button activates itself; otherwise Enter / Space means Next.
        if (!onButton) { e.preventDefault(); this.next(); }
        break;
      case "Tab": this.trapFocus(e); break;
      default:
        // Plain keys do nothing here (and must not scroll / type anywhere behind).
        if (!e.ctrlKey && !e.metaKey && !e.altKey && !/^F\d+$/.test(e.code)) e.preventDefault();
    }
  };

  /** Keep Tab inside the dialog. */
  private trapFocus(e: KeyboardEvent): void {
    const items = [...this.root.querySelectorAll<HTMLElement>("button:not([disabled])")].filter((b) => b.offsetParent !== null);
    if (items.length === 0) return;
    const first = items[0]!, last = items[items.length - 1]!;
    const active = document.activeElement;
    if (e.shiftKey && (active === first || !this.root.contains(active))) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (active === last || !this.root.contains(active))) { e.preventDefault(); first.focus(); }
  }

  /** Highlights (SVG, in the screenshot's 960×540 space) plus label chips (HTML, positioned in %). */
  private renderMarks(marks: TutorialMark[]): void {
    const { w: W, h: H } = TUTORIAL_IMAGE_SIZE;
    const svg = this.marks;
    svg.replaceChildren();
    this.labels.replaceChildren();
    const shapes = marks.filter((m) => m.kind !== "arrow");
    // Spotlight: dim everything except the highlighted shapes.
    if (shapes.length > 0) {
      const defs = document.createElementNS(SVG_NS, "defs");
      const mask = document.createElementNS(SVG_NS, "mask");
      mask.id = "tut-spot";
      mask.append(svgEl("rect", { x: 0, y: 0, width: W, height: H, fill: "white" }));
      for (const m of shapes) mask.append(shapeEl(m, { fill: "black" }));
      defs.append(mask);
      svg.append(defs, svgEl("rect", { x: 0, y: 0, width: W, height: H, fill: "rgba(4,6,16,0.42)", mask: "url(#tut-spot)", class: "tut-dim" }));
    }
    marks.forEach((m, i) => {
      const delay = `${120 + i * 140}ms`;
      if (m.kind === "arrow") {
        const [x1, y1] = m.from, [x2, y2] = m.to;
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const head = 14;
        const p = (a: number) => `${x2 - head * Math.cos(ang + a)},${y2 - head * Math.sin(ang + a)}`;
        const g = svgEl("g", { class: "tut-arrow", style: `animation-delay:${delay}` });
        g.append(
          svgEl("line", { x1, y1, x2: x2 - 6 * Math.cos(ang), y2: y2 - 6 * Math.sin(ang) }),
          svgEl("polygon", { points: `${x2},${y2} ${p(0.45)} ${p(-0.45)}` }),
        );
        svg.append(g);
        if (m.label) this.addLabel(m.label, x1, y1, 0, 0, m.side ?? "above", delay);
      } else {
        const s = shapeEl(m, { class: "tut-hl", style: `animation-delay:${delay}` });
        svg.append(s);
        if (m.label) {
          const [x, y, w, h] = m.kind === "box" ? [m.x, m.y, m.w, m.h] : [m.x - m.r, m.y - m.r, m.r * 2, m.r * 2];
          this.addLabel(m.label, x, y, w, h, m.side ?? "below", delay);
        }
      }
    });
  }

  private addLabel(text: string, x: number, y: number, w: number, h: number, side: string, delay: string): void {
    const { w: W, h: H } = TUTORIAL_IMAGE_SIZE;
    const gap = 8;
    const [ax, ay] = side === "above" ? [x + w / 2, y - gap]
      : side === "below" ? [x + w / 2, y + h + gap]
      : side === "left" ? [x - gap, y + h / 2]
      : [x + w + gap, y + h / 2];
    const chip = document.createElement("span");
    chip.className = `tut-label ${side}`;
    chip.textContent = fillKeys(text, this.deviceOf());
    chip.style.left = `${(ax / W) * 100}%`;
    chip.style.top = `${(ay / H) * 100}%`;
    chip.style.animationDelay = delay;
    this.labels.append(chip);
  }
}

function svgEl(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}

function shapeEl(m: Exclude<TutorialMark, { kind: "arrow" }>, attrs: Record<string, string | number>): SVGElement {
  return m.kind === "box"
    ? svgEl("rect", { x: m.x, y: m.y, width: m.w, height: m.h, rx: 8, ...attrs })
    : svgEl("circle", { cx: m.x, cy: m.y, r: m.r, ...attrs });
}
