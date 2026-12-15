import { BALANCE, FARM_MAP, type MapDefinition } from "@niddynight/shared";

/**
 * The match minimap (bottom centre): the whole farm, north up (north = -Z, so
 * map X runs right and map Z runs down, in metres straight into an SVG
 * viewBox), clipped to a circle. Shows the machines (red until repaired, then
 * green), the two escape gates (locked / powered / open) and the local player
 * as an arrow turned to their facing. It never shows anyone else: the
 * hunter's and other survivors' positions stay hidden.
 *
 * Everything static is built once; per frame it only moves the player arrow
 * (reused SVGTransform objects, no strings) and touches machine / gate markers
 * when their synced state actually changes.
 */

const SVG_NS = "http://www.w3.org/2000/svg";

/** Which areas are drawn as buildings (solid) vs ground cover (a faint tint). */
const BUILDINGS = new Set(["Farmhouse", "Barn", "Stable", "Machine shed"]);
const FIELDS = new Set(["Cornfield", "North cornfield", "Orchard", "Pasture"]);

export type GateLook = "locked" | "powered" | "open";

export interface MinimapView {
  /** Show the minimap at all (in a round, the local player taking part). */
  visible: boolean;
  /** Machine `done` flags in map order (server state). */
  machinesDone: ArrayLike<boolean>;
  repaired: number;
  gates: ArrayLike<GateLook>;
  /** The local player's marker: null hides it (e.g. while spectating). */
  player: { x: number; z: number; yaw: number } | null;
}

export class Minimap {
  private readonly root: HTMLElement;
  private readonly machines: SVGGElement[] = [];
  private readonly gates: SVGGElement[] = [];
  private readonly playerG: SVGGElement;
  private readonly move: SVGTransform;
  private readonly turn: SVGTransform;
  private readonly counter: HTMLElement;
  private readonly machineState: Array<boolean | null> = [];
  private readonly gateState: Array<GateLook | null> = [];
  private shown = false;
  private playerShown = false;
  private count = -1;
  private px = NaN;
  private pz = NaN;
  private pdeg = NaN;
  private readonly cx: number;
  private readonly cz: number;
  /** Furthest the player arrow is drawn from the centre (it stays on the rim beyond). */
  private readonly rim: number;

  constructor(root: HTMLElement, map: MapDefinition = FARM_MAP) {
    this.root = root;
    const b = map.bounds;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    // Zoomed so every machine and gate fits with room to spare; only the farm's far corners fall outside
    // the circle (the player arrow is then held on the rim).
    let reach = 0;
    for (const o of map.round.objectives) reach = Math.max(reach, Math.hypot(o.stand[0] - cx, o.stand[2] - cz));
    for (const e of map.round.escapes) reach = Math.max(reach, Math.hypot((e.zone.minX + e.zone.maxX) / 2 - cx, (e.zone.minZ + e.zone.maxZ) / 2 - cz));
    const r = Math.min(Math.hypot(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 3, reach + 10);
    this.cx = cx;
    this.cz = cz;
    this.rim = r - 6;

    const svg = el("svg", { viewBox: `${cx - r} ${cz - r} ${2 * r} ${2 * r}`, class: "mm-svg", "aria-hidden": "true" });
    const defs = el("defs");
    const clip = el("clipPath", { id: "mm-clip" });
    clip.append(el("circle", { cx, cy: cz, r }));
    defs.append(clip);
    svg.append(defs);

    const world = el("g", { "clip-path": "url(#mm-clip)" });
    world.append(el("circle", { cx, cy: cz, r, class: "mm-bg" }));
    world.append(el("rect", { x: b.minX, y: b.minZ, width: b.maxX - b.minX, height: b.maxZ - b.minZ, class: "mm-bounds" }));
    for (const a of map.areas) {
      const cls = BUILDINGS.has(a.name) ? "mm-building" : FIELDS.has(a.name) ? "mm-field" : null;
      if (!cls) continue;
      world.append(el("rect", { x: a.rect.minX, y: a.rect.minZ, width: a.rect.maxX - a.rect.minX, height: a.rect.maxZ - a.rect.minZ, class: cls, rx: cls === "mm-building" ? 0.8 : 2 }));
    }
    // North tick at the top of the circle.
    world.append(el("text", { x: cx, y: cz - r + 9, class: "mm-north" }, "N"));

    // Machines: a ringed dot.
    map.round.objectives.forEach((o) => {
      const g = el("g", { class: "mm-machine", transform: `translate(${o.stand[0]} ${o.stand[2]})` });
      g.append(el("circle", { r: 5.6, class: "mm-halo" }), el("circle", { r: 3.5, class: "mm-dot" }));
      world.append(g);
      this.machines.push(g);
      this.machineState.push(null);
    });

    // Escape gates: a gate (two posts, bars) on a rounded plate, turned to lie along its fence.
    map.round.escapes.forEach((e) => {
      const x = (e.zone.minX + e.zone.maxX) / 2, z = (e.zone.minZ + e.zone.maxZ) / 2;
      const g = el("g", { class: "mm-gate", transform: `translate(${x} ${z})${e.axis === "z" ? " rotate(90)" : ""}` });
      g.append(
        el("rect", { x: -6.2, y: -4.2, width: 12.4, height: 8.4, rx: 2, class: "mm-gate-plate" }),
        el("path", { d: "M -4.2 3 V -2.6 M 4.2 3 V -2.6 M -4.2 -1.6 H 4.2 M -4.2 1.4 H 4.2 M -1.4 -1.6 V 1.4 M 1.4 -1.6 V 1.4", class: "mm-gate-bars" }),
      );
      world.append(g);
      this.gates.push(g);
      this.gateState.push(null);
    });

    // The local player: an arrow pointing up (north) at yaw 0.
    this.playerG = el("g", { class: "mm-player" });
    this.playerG.append(el("path", { d: "M 0 -8 L 5.6 6 L 0 3.2 L -5.6 6 Z" }));
    this.move = svg.createSVGTransform();
    this.turn = svg.createSVGTransform();
    this.playerG.transform.baseVal.appendItem(this.move);
    this.playerG.transform.baseVal.appendItem(this.turn);
    world.append(this.playerG);
    svg.append(world);
    svg.append(el("circle", { cx, cy: cz, r: r - 0.6, class: "mm-ring" }));

    this.counter = document.createElement("div");
    this.counter.className = "mm-count";
    root.replaceChildren(svg, this.counter);
    root.hidden = true;
    document.getElementById("hud")?.classList.remove("has-minimap");
  }

  update(v: MinimapView): void {
    if (v.visible !== this.shown) {
      this.shown = v.visible;
      this.root.hidden = !v.visible;
      document.getElementById("hud")?.classList.toggle("has-minimap", v.visible);
    }
    if (!v.visible) return;

    for (let i = 0; i < this.machines.length; i++) {
      const done = !!v.machinesDone[i];
      if (this.machineState[i] === done) continue;
      this.machineState[i] = done;
      this.machines[i]!.classList.toggle("done", done);
    }
    for (let i = 0; i < this.gates.length; i++) {
      const look = v.gates[i] ?? "locked";
      if (this.gateState[i] === look) continue;
      this.gateState[i] = look;
      const g = this.gates[i]!;
      g.classList.toggle("powered", look === "powered");
      g.classList.toggle("open", look === "open");
    }
    if (v.repaired !== this.count) {
      this.count = v.repaired;
      this.counter.textContent = `⚙ ${v.repaired}/${BALANCE.objectives.required}`;
      this.counter.classList.toggle("done", v.repaired >= BALANCE.objectives.required);
    }

    const p = v.player;
    if (!!p !== this.playerShown) {
      this.playerShown = !!p;
      this.playerG.style.display = p ? "" : "none";
    }
    if (!p) return;
    // North-up: yaw 0 faces -Z (up); turning left (+yaw) turns the arrow anticlockwise.
    const deg = (-p.yaw * 180) / Math.PI;
    // (Written as "not within" so the first frame, with NaN saved, always moves it.)
    if (!(Math.abs(p.x - this.px) <= 0.02 && Math.abs(p.z - this.pz) <= 0.02)) {
      this.px = p.x;
      this.pz = p.z;
      const dx = p.x - this.cx, dz = p.z - this.cz, d = Math.hypot(dx, dz);
      const k = d > this.rim ? this.rim / d : 1;
      this.move.setTranslate(this.cx + dx * k, this.cz + dz * k);
    }
    if (!(Math.abs(deg - this.pdeg) <= 0.1)) {
      this.pdeg = deg;
      this.turn.setRotate(deg, 0, 0);
    }
  }

  /** Tests: what the minimap shows right now. */
  debug(): { visible: boolean; machines: boolean[]; gates: Array<GateLook | null>; count: string; player: { x: number; z: number; deg: number } | null } {
    return {
      visible: this.shown,
      machines: this.machineState.map((s) => !!s),
      gates: [...this.gateState],
      count: this.counter.textContent ?? "",
      player: this.playerShown ? { x: this.px, z: this.pz, deg: this.pdeg } : null,
    };
  }
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}, text?: string): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  if (text !== undefined) e.textContent = text;
  return e;
}
