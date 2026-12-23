import { el } from "./dom.js";
import { PAD_BUTTON } from "../input/bindings.js";
import { renderRich } from "./glyphs.js";
import { icon } from "./icons.js";
import type { MenuNav } from "./MenuNav.js";
import { TUTORIALS, TUTORIAL_IMAGE_SIZE, fillKeys, fillKeysRich, type TutorialMark, type TutorialRole } from "./tutorialSlides.js";

/**
 * How to play: pick a role, then page through its slides. Opened from the title
 * screen and the pause menu, and closed with the menu. Roles finished before keep a check (localStorage). Images load
 * lazily: only the current slide, plus the neighbours preloaded.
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
  private readonly img = el<HTMLImageElement>("tut-img");
  private readonly marks = el("tut-marks") as unknown as SVGSVGElement;
  private readonly labels = el("tut-labels");
  private readonly stage = el("tut-stage");
  private readonly lines = el("tut-lines");
  private readonly prevBtn = el<HTMLButtonElement>("tut-prev");
  private readonly nextBtn = el<HTMLButtonElement>("tut-next");
  /** The role whose slides are open (null: the list of roles). */
  private role: TutorialRole | null = null;
  private index = 0;
  /** The entry that opened it: Back returns there. */
  private opener: HTMLElement | null = null;
  private readonly progress = loadProgress();
  private readonly preloaded = new Set<string>();

  /** `deviceOf`: which keys to show, keyboard / mouse or controller. */
  constructor(private readonly nav: MenuNav, private readonly deviceOf: () => "kbm" | "pad") {
    this.prevBtn.addEventListener("click", () => this.go(this.index - 1));
    this.nextBtn.addEventListener("click", () => this.next());
    el("tut-back").addEventListener("click", () => this.back());
    this.img.addEventListener("load", () => this.stage.classList.remove("loading"));
    this.img.addEventListener("error", () => this.stage.classList.remove("loading"));
    this.renderRoles();
    for (const id of ["htp-title", "htp-pause"]) el(id).addEventListener("click", () => this.open(el(id)));
    nav.register({
      id: "tutorial", root: this.root, z: 35,
      isOpen: () => !this.root.hidden,
      back: () => this.back(),
      enterSelects: () => true,
      initial: () => (this.role ? (this.nextBtn.hidden ? el("tut-back") : this.nextBtn) : null),
      // On a slide the arrows turn pages whatever is highlighted.
      keyFirst: (e) => {
        if (!this.role) return false;
        if (e.code === "ArrowRight") { this.next(); return true; }
        if (e.code === "ArrowLeft") { this.go(this.index - 1); return true; }
        return false;
      },
      padFirst: (pad) => {
        if (!this.role || pad.pressed(PAD_BUTTON.B) || pad.pressed(PAD_BUTTON.Start)) return false;
        const d = pad.nav();
        if (d === "right" || pad.pressed(PAD_BUTTON.A)) this.next();
        else if (d === "left") this.go(this.index - 1);
        return true;
      },
    });
  }

  /** The menu under it is gone (back in play, or out of the room). */
  close(): void {
    this.root.hidden = true;
  }

  private open(opener: HTMLElement): void {
    this.opener = opener;
    this.root.hidden = false;
    this.showRoles();
  }

  /** From a slide to the roles, from the roles to the menu it was opened from. */
  private back(): void {
    if (this.role) { this.showRoles(this.role); return; }
    this.close();
    this.nav.refocus(this.opener);
  }

  private renderRoles(): void {
    el("tut-roles").querySelector("nav")!.replaceChildren(...ROLES.map((r) => {
      const b = document.createElement("button"), blurb = document.createElement("span");
      b.type = "button";
      b.className = "menu-item";
      b.dataset.role = r;
      blurb.className = "aside";
      blurb.textContent = TUTORIALS[r].blurb;
      b.append(TUTORIALS[r].title, blurb);
      if (this.progress[r] === "done") b.append(icon("check"));
      b.addEventListener("click", () => this.start(r));
      return b;
    }));
  }

  private showRoles(from?: TutorialRole): void {
    this.role = null;
    this.layout();
    this.nav.refocus(from ? this.root.querySelector<HTMLElement>(`[data-role="${from}"]`) : null);
  }

  private start(role: TutorialRole): void {
    this.role = role;
    this.index = -1;
    this.layout();
    this.go(0);
    this.nav.refocus();
  }

  private layout(): void {
    const slides = this.role !== null;
    this.root.classList.toggle("slides", slides);
    el("tut-roles").hidden = slides;
    el("tut-slide").hidden = !slides;
    this.prevBtn.hidden = this.nextBtn.hidden = !slides;
  }

  private go(i: number): void {
    if (!this.role) return;
    const slides = TUTORIALS[this.role].slides;
    const n = Math.max(0, Math.min(slides.length - 1, i));
    if (n === this.index) return;
    this.index = n;
    this.nav.tell("move"); // a page turned, by whatever key
    const slide = slides[n]!;
    const src = imageUrl(slide.image);
    if (!this.img.src.endsWith(src)) {
      this.stage.classList.toggle("loading", !this.preloaded.has(src));
      this.img.src = src;
    }
    this.img.alt = slide.alt;
    this.renderMarks(slide.marks);
    el("tut-heading").textContent = slide.heading;
    this.lines.replaceChildren(...slide.lines.map((t) => {
      const p = document.createElement("p");
      renderRich(p, fillKeysRich(t, this.deviceOf()));
      return p;
    }));
    const dots = el("tut-dots");
    dots.setAttribute("aria-label", `Slide ${n + 1} of ${slides.length}`);
    dots.replaceChildren(...slides.map((_, k) => {
      const s = document.createElement("span");
      s.classList.toggle("active", k === n);
      return s;
    }));
    this.prevBtn.hidden = n === 0;
    this.nextBtn.lastChild!.textContent = n === slides.length - 1 ? "Done" : "Next";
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

  /** The next slide; after the last one the role is done, and the other one is up. */
  private next(): void {
    if (!this.role) return;
    if (this.index < TUTORIALS[this.role].slides.length - 1) { this.go(this.index + 1); return; }
    const done = this.role;
    this.progress[done] = "done";
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(this.progress)); } catch { /* private mode: session only */ }
    this.renderRoles();
    this.showRoles(ROLES.find((r) => r !== done));
  }

  /** Highlights (SVG, in the screenshot's 960×540 space) plus labels (HTML, positioned in %). */
  private renderMarks(marks: TutorialMark[]): void {
    const svg = this.marks;
    svg.replaceChildren();
    this.labels.replaceChildren();
    for (const m of marks) {
      if (m.kind === "arrow") {
        const [x1, y1] = m.from, [x2, y2] = m.to;
        const ang = Math.atan2(y2 - y1, x2 - x1);
        const head = 14;
        const p = (a: number) => `${x2 - head * Math.cos(ang + a)},${y2 - head * Math.sin(ang + a)}`;
        const g = svgEl("g", {});
        g.append(
          svgEl("line", { x1, y1, x2: x2 - 6 * Math.cos(ang), y2: y2 - 6 * Math.sin(ang) }),
          svgEl("polygon", { points: `${x2},${y2} ${p(0.45)} ${p(-0.45)}` }),
        );
        svg.append(g);
        if (m.label) this.addLabel(m.label, x1, y1, 0, 0, m.side ?? "above");
      } else {
        svg.append(shapeEl(m, {}));
        if (m.label) {
          const [x, y, w, h] = m.kind === "box" ? [m.x, m.y, m.w, m.h] : [m.x - m.r, m.y - m.r, m.r * 2, m.r * 2];
          this.addLabel(m.label, x, y, w, h, m.side ?? "below");
        }
      }
    }
  }

  private addLabel(text: string, x: number, y: number, w: number, h: number, side: string): void {
    const { w: W, h: H } = TUTORIAL_IMAGE_SIZE;
    const gap = 8;
    const [ax, ay] = side === "above" ? [x, y - gap]
      : side === "above-end" ? [x + w, y - gap]
      : side === "below" ? [x, y + h + gap]
      : side === "left" ? [x - gap, y + h / 2]
      : [x + w + gap, y + h / 2];
    const chip = document.createElement("span");
    chip.className = `tut-label ${side}`;
    chip.textContent = fillKeys(text, this.deviceOf());
    chip.style.left = `${(ax / W) * 100}%`;
    chip.style.top = `${(ay / H) * 100}%`;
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
