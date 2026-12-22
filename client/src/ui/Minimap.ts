import { FARM_MAP, PLAYER_COLORS, type MapDefinition, type Rect } from "@niddynight/shared";
import { minimapGround, undergroundPicture, type MapPicture, type MinimapGround } from "./minimapGround.js";

/**
 * The match minimap (bottom left): the ground around you from above, in a
 * circle that turns with you, so up is always the way you face. Shows the machines
 * (white until repaired, then amber), the two escape gates (locked / powered /
 * open), which way north is, and yourself in the middle. Machines still to do,
 * gates and teammates further away wait on the rim, in their direction. For a
 * survivor, while the room's "Teammates on map" switch is on, the other
 * survivors are smaller arrows in their player colour (the server already
 * sends a survivor every teammate's body, so this reveals nothing new). It
 * never shows the hunter, and the hunter never sees survivors on it.
 *
 * The ground is one picture painted once (minimapGround.ts); per frame it is
 * only moved and turned, and the marks above it only when something changed.
 *
 * Under the ground (the cellar) the picture is another one: its rooms and
 * stairs, closer up. Everyone stays on both maps where they are; whoever (or
 * whichever machine) is on the other level is fainter.
 *
 * With `picture` "old" (Settings › Interface › Map) it is the map the game had
 * before: the whole farm in the circle as plain blocks, north up and still,
 * with your arrow moving on it.
 *
 * With `picture` "whole" the same marks are drawn over the whole farm instead:
 * north up and still, with place names, and your arrow moving on it (the big
 * map on the map key).
 */

/** Areas the old map draws as buildings and as fields. */
const BUILDINGS = new Set(["Farmhouse", "Barn", "Stable", "Machine shed"]);
const FIELDS = new Set(["Cornfield", "North cornfield", "Orchard", "Pasture"]);

const SVG_NS = "http://www.w3.org/2000/svg";
/** How far you see from the middle to the rim, in metres, and how far inside it the marks wait. */
const RANGE = 40;
const RIM = RANGE - 4;
/** The same underground, in metres: closer, the rooms are small. (Marks are drawn in units of RANGE.) */
const UNDER_RANGE = 18;
/** Names on the whole farm (by map area). */
const PLACES: Record<string, string> = { Farmhouse: "Farmhouse", Barn: "Barn", Cornfield: "Corn", Orchard: "Orchard", Stable: "Stable", "Machine shed": "Shed", "Dairy barn": "Dairy", "Silo yard": "Silos" };

export type GateLook = "locked" | "powered" | "open";

/** A teammate's marker: position, look yaw, player colour index, and down / carried / caged. */
export interface MinimapMate {
  x: number;
  y: number;
  z: number;
  yaw: number;
  color: number;
  hurt: boolean;
}

export interface MinimapView {
  /** Show the minimap at all (in a round, the local player taking part). */
  visible: boolean;
  /** Machine `done` flags in map order (server state). */
  machinesDone: ArrayLike<boolean>;
  gates: ArrayLike<GateLook>;
  /** The middle of the map and the way up: ourselves, or the teammate being watched. */
  centre: { x: number; y: number; z: number; yaw: number };
  /** The middle is us (false hides our arrow, e.g. while spectating). */
  self: boolean;
  /** Teammates to draw: the first `mateCount` entries (reused objects; 0 hides them all). */
  mates: readonly MinimapMate[];
  mateCount: number;
}

/** A mark on the map: where it stands and what it last drew. */
interface Marker {
  g: SVGGElement;
  move: SVGTransform;
  turn: SVGTransform;
  shown: boolean;
  /** Waiting on the rim (drawn smaller). */
  far: boolean;
  /** On the other level (drawn fainter). */
  other: boolean;
}

interface MateMarker extends Marker {
  under: boolean;
  x: number;
  z: number;
  deg: number;
  color: number;
  hurt: boolean;
}

export class Minimap {
  private readonly root: HTMLElement;
  private readonly svg: SVGSVGElement;
  /** The painted ground (the old map has none). */
  private ground: MinimapGround | null;
  private readonly disc = document.createElement("div");
  /** We are under the ground, and so is the picture. */
  private under = false;
  /** How much closer than the surface the picture is. */
  private zoom = 1;
  /** The old map's circle: its middle, and how far from it the marks may stand. */
  private readonly circle = { x: 0, z: 0, rim: 0 };
  private readonly machines: Marker[] = [];
  private readonly machineUnder: boolean[];
  private readonly gates: Marker[] = [];
  private readonly north: Marker;
  private readonly player: Marker;
  /** Teammate arrows sit under the player's own arrow. */
  private readonly matesLayer: SVGGElement;
  private readonly mates: MateMarker[] = [];
  private mateCount = 0;
  private readonly machineState: Array<boolean | null> = [];
  private readonly gateState: Array<GateLook | null> = [];
  private shown = false;
  private cx = NaN;
  private cz = NaN;
  private yaw = NaN;
  /** The map's own turn (radians, clockwise): our yaw; 0 on the whole farm. */
  private angle = 0;
  private cos = 1;
  private sin = 0;

  constructor(root: HTMLElement, private readonly picture: MapPicture | "old" = "around", private readonly map: MapDefinition = FARM_MAP) {
    this.root = root;
    this.ground = picture === "old" ? null : minimapGround(map, picture);
    const rect = this.ground?.rect ?? this.oldCircle(), w = rect.maxX - rect.minX, h = rect.maxZ - rect.minZ, whole = picture === "whole";
    this.machineUnder = map.round.objectives.map((o) => picture !== "old" && this.isUnder({ x: o.stand[0], y: o.stand[1], z: o.stand[2] }, false));
    const viewBox = picture !== "around" ? `${rect.minX} ${rect.minZ} ${w} ${h}` : `${-RANGE} ${-RANGE} ${2 * RANGE} ${2 * RANGE}`;
    this.svg = el("svg", { viewBox, class: "mm-svg", "aria-hidden": "true" });
    if (picture === "old") this.drawBlocks();
    if (whole) for (const a of map.areas) {
      if (!PLACES[a.name]) continue;
      const x = (a.rect.minX + a.rect.maxX) / 2, z = (a.rect.minZ + a.rect.maxZ) / 2, reach = PLACES[a.name]!.length * 1.1 + 2.5;
      // In the middle, or the nearest line above or below that no machine's dot covers.
      const y = [0, 5, -5, 10, -10].map((d) => z + d).find((at) => !map.round.objectives.some((o) => Math.abs(o.stand[0] - x) < reach && Math.abs(o.stand[2] - at) < 4)) ?? z;
      const t = el("text", { x, y, class: "mm-place", "text-anchor": "middle", "dominant-baseline": "central" });
      t.textContent = PLACES[a.name]!;
      this.svg.append(t);
    }
    if (whole && map.underground) {
      // Beside the rooms, underground only.
      const u = map.underground.spaces, t = el("text", { x: Math.max(...u.map((r) => r.maxX)) + 2, y: Math.min(...u.map((r) => r.minZ)) + 3, class: "mm-place mm-below", "dominant-baseline": "central" });
      t.textContent = "Cellar";
      this.svg.append(t);
    }
    // Escape gates: two posts, with a bar across until it is open.
    for (const _ of map.round.escapes) {
      this.gates.push(this.marker("mm-gate", el("path", { d: "M -4 2.8 V -2.8 M 4 2.8 V -2.8" }), el("path", { d: "M -4 0 H 4", class: "mm-gate-shut" })));
      this.gateState.push(null);
    }
    for (const _ of map.round.objectives) {
      this.machines.push(this.marker("mm-machine", el("circle", { r: 2.5, class: "mm-dot" })));
      this.machineState.push(null);
    }
    const n = el("text", { class: "mm-north", "text-anchor": "middle", "dominant-baseline": "central" });
    n.textContent = "N";
    this.north = this.marker("", n);
    // Teammates (pooled, created on first need), below the local player's arrow.
    this.matesLayer = el("g", { class: "mm-mates" });
    this.svg.append(this.matesLayer);
    // The local player: an arrow pointing up.
    this.player = this.marker("mm-player", el("path", { d: "M 0 -5.2 L 3.8 4 L 0 2 L -3.8 4 Z" }));
    const disc = this.disc;
    disc.className = picture === "old" ? "mm-disc mm-old" : "mm-disc";
    this.showGround();
    if (whole) {
      const plate = document.createElement("div");
      plate.className = "mm-plate";
      plate.style.setProperty("--ratio", String(w / h));
      plate.append(disc, this.svg);
      root.replaceChildren(plate);
    } else root.replaceChildren(disc, this.svg);
    root.hidden = true;
  }

  /** The old map: a circle round the middle of the farm that holds every machine and gate. */
  private oldCircle(): Rect {
    const b = this.map.bounds, x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
    const sites = [...this.map.round.objectives.map((o) => [o.stand[0], o.stand[2]] as const), ...this.map.round.escapes.map((e) => [(e.zone.minX + e.zone.maxX) / 2, (e.zone.minZ + e.zone.maxZ) / 2] as const)];
    const r = Math.max(...sites.map(([sx, sz]) => Math.hypot(sx - x, sz - z))) + 10;
    Object.assign(this.circle, { x, z, rim: r - 6 });
    return { minX: x - r, maxX: x + r, minZ: z - r, maxZ: z + r };
  }

  /** The old map's ground: the fence, the buildings and the fields as plain blocks, clipped to the circle. */
  private drawBlocks(): void {
    const { x, z, rim } = this.circle, clip = el("clipPath", { id: "mm-clip" });
    clip.append(el("circle", { cx: x, cy: z, r: rim + 6 }));
    const block = (r: Rect, cls: string, rx = 0) => el("rect", { x: r.minX, y: r.minZ, width: r.maxX - r.minX, height: r.maxZ - r.minZ, class: cls, rx, "clip-path": "url(#mm-clip)" });
    this.svg.append(clip, block(this.map.bounds, "mm-bounds"));
    for (const a of this.map.areas) {
      if (BUILDINGS.has(a.name)) this.svg.append(block(a.rect, "mm-building", 0.8));
      else if (FIELDS.has(a.name)) this.svg.append(block(a.rect, "mm-field", 2));
    }
  }

  update(v: MinimapView, visible = v.visible): void {
    if (visible !== this.shown) {
      this.shown = visible;
      this.root.hidden = !visible;
    }
    if (!visible) return;

    const under = this.picture !== "old" && this.isUnder(v.centre, this.under);
    if (under !== this.under) {
      this.under = under;
      this.cx = NaN; // everything moves
      this.showGround();
    }
    let redraw = this.turnTo(v.centre);
    for (let i = 0; i < this.machines.length; i++) {
      const done = !!v.machinesDone[i];
      if (this.machineState[i] === done) continue;
      this.machineState[i] = done;
      this.machines[i]!.g.classList.toggle("done", done);
      redraw = true;
    }
    for (let i = 0; i < this.gates.length; i++) {
      const look = v.gates[i] ?? "locked";
      if (this.gateState[i] === look) continue;
      this.gateState[i] = look;
      const g = this.gates[i]!.g;
      g.classList.toggle("powered", look === "powered");
      g.classList.toggle("open", look === "open");
    }
    if (redraw) this.placeSites();
    this.show(this.player, v.self);
    this.updateMates(v.mates, v.mateCount, redraw);
  }

  /** Is this place under the ground? On the stairs it changes half way, a little later on the way back so it can't flicker. */
  private isUnder(p: { x: number; y: number; z: number }, was: boolean): boolean {
    const u = this.map.underground;
    if (!u || p.y > -0.4) return false;
    const inside = (r: Rect) => p.x > r.minX - 0.5 && p.x < r.maxX + 0.5 && p.z > r.minZ - 0.5 && p.z < r.maxZ + 0.5;
    if (u.stairs.some(inside)) return p.y < u.floorY / 2 + (was ? 0.3 : -0.3);
    return u.spaces.some(inside);
  }

  /** Puts the picture of our level into the circle. */
  private showGround(): void {
    if (this.picture === "old") return;
    this.ground = (this.under ? undergroundPicture : minimapGround)(this.map, this.picture);
    const { canvas, rect } = this.ground, range = this.under ? UNDER_RANGE : RANGE;
    canvas.className = "mm-ground";
    if (this.picture === "around") {
      this.zoom = RANGE / range;
      canvas.style.width = `${((rect.maxX - rect.minX) / (2 * range)) * 100}%`;
      canvas.style.height = `${((rect.maxZ - rect.minZ) / (2 * range)) * 100}%`;
    }
    this.disc.replaceChildren(canvas);
    this.svg.classList.toggle("under", this.under);
  }

  /** Moves and turns the ground under the middle. True if anything moved. */
  private turnTo(c: { x: number; z: number; yaw: number }): boolean {
    // (Written as "not within" so the first frame, with NaN saved, always draws.)
    if (Math.abs(c.x - this.cx) <= 0.02 && Math.abs(c.z - this.cz) <= 0.02 && Math.abs(c.yaw - this.yaw) <= 0.002) return false;
    this.cx = c.x;
    this.cz = c.z;
    this.yaw = c.yaw;
    if (this.picture !== "around") {
      this.place(this.player, c.x, c.z);
      this.player.turn.setRotate((-c.yaw * 180) / Math.PI, 0, 0);
      return true;
    }
    const angle = (this.angle = c.yaw);
    this.cos = Math.cos(angle);
    this.sin = Math.sin(angle);
    const r = this.ground!.rect;
    const u = ((c.x - r.minX) / (r.maxX - r.minX)) * 100, w = ((c.z - r.minZ) / (r.maxZ - r.minZ)) * 100;
    this.ground!.canvas.style.transform = `rotate(${angle.toFixed(4)}rad) translate(${-u.toFixed(3)}%, ${-w.toFixed(3)}%)`;
    return true;
  }

  /** Machines, gates and north. */
  private placeSites(): void {
    this.map.round.objectives.forEach((o, i) => {
      const near = this.place(this.machines[i]!, o.stand[0], o.stand[2]);
      // Nothing left to do there: no need to point at it from afar.
      this.show(this.machines[i]!, near || !this.machineState[i]);
      this.setLevel(this.machines[i]!, this.machineUnder[i]!);
    });
    const deg = (this.angle * 180) / Math.PI;
    this.map.round.escapes.forEach((e, i) => {
      this.place(this.gates[i]!, (e.zone.minX + e.zone.maxX) / 2, (e.zone.minZ + e.zone.maxZ) / 2);
      this.setLevel(this.gates[i]!, false);
      this.gates[i]!.turn.setRotate(deg + (e.axis === "z" ? 90 : 0), 0, 0);
    });
    const b = this.map.bounds;
    if (this.picture === "whole") this.north.move.setTranslate((b.minX + b.maxX) / 2, b.minZ - 7);
    else if (this.picture === "old") this.north.move.setTranslate(this.circle.x, this.circle.z - this.circle.rim + 3);
    else this.north.move.setTranslate(this.sin * RANGE, -this.cos * RANGE);
  }

  /** Puts a mark at a map point, or on the rim in its direction (then false). */
  private place(k: Marker, x: number, z: number): boolean {
    if (this.picture === "whole") {
      k.move.setTranslate(x, z);
      return true;
    }
    if (this.picture === "old") {
      const { x: cx, z: cz, rim } = this.circle, s = Math.min(1, rim / Math.max(0.01, Math.hypot(x - cx, z - cz)));
      k.move.setTranslate(cx + (x - cx) * s, cz + (z - cz) * s);
      return true;
    }
    const dx = x - this.cx, dz = z - this.cz, d = Math.hypot(dx, dz), s = d * this.zoom > RIM ? RIM / d : this.zoom;
    k.move.setTranslate((dx * this.cos - dz * this.sin) * s, (dx * this.sin + dz * this.cos) * s);
    const far = d * this.zoom > RIM;
    if (far !== k.far) {
      k.far = far;
      k.g.classList.toggle("far", far);
    }
    return !far;
  }

  /** A mark that is, or isn't, under the ground: fainter when we are not there with it. */
  private setLevel(k: Marker, under: boolean): void {
    const other = this.picture !== "old" && under !== this.under;
    if (other === k.other) return;
    k.other = other;
    k.g.classList.toggle("other", other);
  }

  private show(k: Marker, on: boolean): void {
    if (on === k.shown) return;
    k.shown = on;
    k.g.style.display = on ? "" : "none";
  }

  /** A mark with its own move and turn (reused objects, no strings per frame). */
  private marker(cls: string, ...parts: SVGElement[]): Marker {
    const g = el("g", { class: cls });
    const move = this.svg.createSVGTransform(), turn = this.svg.createSVGTransform();
    g.transform.baseVal.appendItem(move);
    g.transform.baseVal.appendItem(turn);
    g.append(...parts);
    this.svg.append(g);
    // appendItem may keep a copy: use the list's own items.
    return { g, move: g.transform.baseVal.getItem(0), turn: g.transform.baseVal.getItem(1), shown: true, far: false, other: false };
  }

  private updateMates(list: readonly MinimapMate[], count: number, redraw: boolean): void {
    while (this.mates.length < count) {
      const k = this.marker("mm-mate", el("path", { d: "M 0 -4.2 L 3.1 3.2 L 0 1.6 L -3.1 3.2 Z" }));
      this.matesLayer.append(k.g);
      this.mates.push({ ...k, under: false, x: NaN, z: NaN, deg: NaN, color: -1, hurt: false });
    }
    this.mateCount = count;
    for (let i = 0; i < this.mates.length; i++) {
      const k = this.mates[i]!;
      this.show(k, i < count);
      if (i >= count) { k.x = NaN; continue; }
      const t = list[i]!;
      k.under = this.isUnder(t, k.under);
      this.setLevel(k, k.under);
      if (t.color !== k.color) {
        k.color = t.color;
        k.g.style.setProperty("--mate", `#${(PLAYER_COLORS[t.color % PLAYER_COLORS.length] ?? 0xffffff).toString(16).padStart(6, "0")}`);
      }
      if (t.hurt !== k.hurt) {
        k.hurt = t.hurt;
        k.g.classList.toggle("hurt", t.hurt);
      }
      const deg = (-t.yaw * 180) / Math.PI;
      if (!redraw && Math.abs(t.x - k.x) <= 0.02 && Math.abs(t.z - k.z) <= 0.02 && Math.abs(deg - k.deg) <= 0.1) continue;
      k.x = t.x;
      k.z = t.z;
      k.deg = deg;
      this.place(k, t.x, t.z);
      k.turn.setRotate(deg + (this.angle * 180) / Math.PI, 0, 0);
    }
  }

  /** Tests: what the minimap shows right now (`under`: the underground picture; `other`: a mate on the other level; `deg`: facing, clockwise from north; `turn`: the map's own turn). */
  debug(): { visible: boolean; under: boolean; machines: boolean[]; gates: Array<GateLook | null>; player: { x: number; z: number; deg: number } | null; turn: number; range: number; rim: number; mates: Array<{ x: number; z: number; deg: number; hurt: boolean; other: boolean }> } {
    return {
      visible: this.shown,
      under: this.under,
      machines: this.machineState.map((s) => !!s),
      gates: [...this.gateState],
      player: this.player.shown ? { x: this.cx, z: this.cz, deg: (-this.yaw * 180) / Math.PI } : null,
      turn: this.angle,
      range: RANGE / this.zoom,
      rim: RIM / this.zoom,
      mates: this.mates.slice(0, this.mateCount).map((k) => ({ x: k.x, z: k.z, deg: k.deg, hurt: k.hurt, other: k.other })),
    };
  }
}

function el<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Record<string, string | number> = {}): SVGElementTagNameMap[K] {
  const e = document.createElementNS(SVG_NS, tag);
  for (const k in attrs) e.setAttribute(k, String(attrs[k]));
  return e;
}
