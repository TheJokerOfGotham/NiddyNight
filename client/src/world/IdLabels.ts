import * as THREE from "three";
import type { MapDefinition, Vec3 } from "@niddynight/shared";

interface Entry {
  id: string;
  pos: THREE.Vector3;
}

/** Only the nearest labels in front of the camera are shown, so the screen stays readable. */
const MAX_DISTANCE = 22;
const MAX_LABELS = 60;

/**
 * Testing branch: a floating id above every map object, so a bug can be reported as "fix S123".
 * - `S<n>`: static map shape `n` (index into `map.shapes`) with its kind, e.g. `S123 box`.
 * - `P<n>`: transformable prop `n` with its type, e.g. `P5 chair` (authored position).
 * - doors, switches, devices, machines, prisons and escape gates: their map ids.
 * Shown together with the collision outlines (F4).
 */
export class IdLabels {
  private readonly root = document.createElement("div");
  private readonly pool: HTMLDivElement[] = [];
  private readonly entries: Entry[] = [];
  private readonly v = new THREE.Vector3();
  private readonly ranked: Array<{ e: Entry; d: number; x: number; y: number }> = [];
  private on = false;

  constructor(map: MapDefinition) {
    this.root.style.cssText = "position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:5;display:none";
    document.body.appendChild(this.root);

    const at = (p: Vec3, dy = 0.3) => new THREE.Vector3(p[0], p[1] + dy, p[2]);
    map.shapes.forEach((s, i) => {
      const top = s.kind === "box" ? s.size[1] / 2 : s.kind === "cylinder" ? s.height / 2 : s.kind === "ramp" ? s.heightHigh : s.kind === "hip" ? s.wall : s.height;
      this.entries.push({ id: `S${i} ${s.kind}`, pos: at(s.pos, top) });
    });
    for (const p of map.props) this.entries.push({ id: `P${p.id} ${p.type}`, pos: at(p.pos, 1.2) });
    const { interactives: it, round } = map;
    for (const d of it.doors) this.entries.push({ id: `door ${d.id}`, pos: at(d.hinge, d.height + 0.3) });
    for (const s of it.switches) this.entries.push({ id: `switch ${s.id}`, pos: at(s.point, 0.4) });
    for (const d of it.devices) this.entries.push({ id: `device ${d.id}`, pos: at(d.point, 0.6) });
    for (const o of round.objectives) this.entries.push({ id: `machine ${o.id}`, pos: at(o.point, 0.6) });
    for (const p of round.prisons) this.entries.push({ id: `prison ${p.id}`, pos: at(p.lamp, 0.8) });
    for (const e of round.escapes) this.entries.push({ id: `escape ${e.id}`, pos: at(e.lamp, 0.8) });
  }

  get enabled(): boolean {
    return this.on;
  }

  set enabled(on: boolean) {
    this.on = on;
    this.root.style.display = on ? "block" : "none";
  }

  update(camera: THREE.PerspectiveCamera): void {
    if (!this.on) return;
    camera.updateMatrixWorld();
    const cam = camera.getWorldPosition(new THREE.Vector3());
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.ranked.length = 0;
    for (const e of this.entries) {
      const d = cam.distanceTo(e.pos);
      if (d > MAX_DISTANCE) continue;
      this.v.copy(e.pos).project(camera);
      if (this.v.z > 1 || Math.abs(this.v.x) > 1 || Math.abs(this.v.y) > 1) continue;
      this.ranked.push({ e, d, x: (this.v.x * 0.5 + 0.5) * w, y: (-this.v.y * 0.5 + 0.5) * h });
    }
    this.ranked.sort((a, b) => a.d - b.d);
    const n = Math.min(this.ranked.length, MAX_LABELS);
    for (let i = 0; i < n; i++) {
      const r = this.ranked[i]!;
      let el = this.pool[i];
      if (!el) {
        el = document.createElement("div");
        el.style.cssText =
          "position:absolute;transform:translate(-50%,-100%);font:600 11px/1 monospace;color:#ffe9a8;background:rgba(0,0,0,.65);padding:2px 4px;border-radius:3px;white-space:nowrap";
        this.pool.push(el);
        this.root.appendChild(el);
      }
      if (el.textContent !== r.e.id) el.textContent = r.e.id;
      el.style.left = `${r.x}px`;
      el.style.top = `${r.y}px`;
      el.style.opacity = String(Math.max(0.35, 1 - r.d / MAX_DISTANCE));
      el.style.display = "block";
    }
    for (let i = n; i < this.pool.length; i++) this.pool[i]!.style.display = "none";
  }

  dispose(): void {
    this.root.remove();
  }
}
