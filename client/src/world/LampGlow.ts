import * as THREE from "three";
import { BARN, DAIRY, HOUSE, STABLE, type BoxShape, type MapDefinition, type MapShape } from "@niddynight/shared";
import { wind } from "../render/wind.js";

/** What an instance of the quad is. */
const HALO = 0, BEAM = 1, DOOR_POOL = 2, WINDOW_POOL = 3;

/** Doorways that always stand open: where the light of a building falls out (`out`: the way it falls, `width`: of the opening). */
const DOORWAYS: ReadonlyArray<{ x: number; z: number; out: readonly [number, number]; width: number; reach: number; group: string }> = [
  { x: HOUSE.area.maxX + 0.15, z: 6.5, out: [1, 0], width: 1.2, reach: 3.2, group: "house" },
  { x: BARN.area.minX - 0.15, z: -5.5, out: [-1, 0], width: 5, reach: 5, group: "barn" },
  { x: STABLE.area.minX - 0.15, z: 0, out: [-1, 0], width: 4.4, reach: 5, group: "stable" },
  { x: STABLE.area.maxX + 0.15, z: 4.8, out: [1, 0], width: 2.8, reach: 4, group: "stable" },
  { x: 66, z: DAIRY.barn.maxZ + 0.15, out: [0, 1], width: 4, reach: 4.5, group: "dairy" },
];
const DOOR_LIGHT = 0xffb060;

/**
 * Light in the air: a soft halo round every lamp, a faint cone under the ones that hang in barns and
 * sheds or light the yard, and the light that falls out of lit windows and open doorways.
 *
 * All of it is ONE draw call: a quad per instance that the vertex shader turns towards the camera (halo),
 * stretches along the light (beam) or lays on the ground (pool). It adds light, is hidden by what stands in
 * front of it like anything else, and is the same on every setting, so nobody is veiled on one and
 * not on another. No depth texture: the walls right beside a lamp are looked up once in the map, and a
 * halo or cone stays just in front of them instead of cutting into them. What is dark, far away or right at the camera shrinks to nothing: no pixels.
 */
export class LampGlow {
  readonly mesh: THREE.Mesh;
  private readonly material: THREE.ShaderMaterial;
  private readonly levels: number[];

  constructor(map: MapDefinition, groups: readonly string[]) {
    // The last level is that of lamps nobody can switch.
    this.levels = new Array<number>(groups.length + 1).fill(1);
    const from: number[] = [], to: number[] = [], light: number[] = [], wall: number[] = [], ceiling: number[] = [], kind: number[] = [];
    const color = new THREE.Color();
    const add = (k: number, a: THREE.Vector3, r0: number, b: THREE.Vector3, r1: number, hex: number, strength: number, group: string | undefined, planes: ReadonlyArray<readonly number[]> = []) => {
      color.setHex(hex).multiplyScalar(strength);
      const g = group ? groups.indexOf(group) : -1;
      from.push(a.x, a.y, a.z, r0);
      to.push(b.x, b.y, b.z, r1);
      light.push(color.r, color.g, color.b, g < 0 ? groups.length : g);
      wall.push(...(planes[0] ?? NO_WALL));
      ceiling.push(...(planes[1] ?? NO_WALL));
      kind.push(k);
    };

    const boxes = map.shapes.filter((s): s is BoxShape => s.kind === "box" && !s.rot && !s.emissive && s.visible !== false && Math.min(...s.size) > 0.05 && Math.max(...s.size) > 1);
    const panes: BoxShape[] = [];
    for (const s of map.shapes) {
      if (!s.emissive || s.visible === false) continue;
      if (s.kind === "box" && s.size[1] > 0.7) { panes.push(s); continue; }
      const at = new THREE.Vector3(...s.pos), size = widest(s);
      const planes = nearestWalls(at, boxes), onWall = planes[0]?.[1] === 0;
      const cold = (s.color & 255) > ((s.color >> 16) & 255);
      add(HALO, at, Math.min(0.5 + size * 2, 1.5), at, 0, s.color, 0.2, s.lightGroup, planes);
      // The rooms of the house and the cellar are small and bright enough: only lamps outdoors and in barns have a cone.
      const outdoors = s.pos[2] < HOUSE.area.minZ || s.pos[0] > HOUSE.area.maxX;
      if (!s.lightGroup || !outdoors) continue;
      const floor = s.lightGroup === "house" ? HOUSE.floorY : 0, drop = at.y - floor;
      const base = Math.min(0.3 * drop, 1.9) * (onWall ? 0.7 : 1);
      add(BEAM, at, size * 0.35, new THREE.Vector3(at.x, floor + 0.15, at.z), base, s.color, cold ? 0.09 : 0.08, s.lightGroup, planes);
    }

    // Lit windows shine outwards: away from the middle of the house they are in.
    const middle = new THREE.Vector3();
    for (const p of panes) middle.add(new THREE.Vector3(...p.pos).divideScalar(panes.length));
    for (const p of panes) {
      const alongX = p.size[0] > p.size[2], at = new THREE.Vector3(...p.pos), half = Math.max(p.size[0], p.size[2]) / 2;
      const out = alongX ? new THREE.Vector3(0, 0, Math.sign(at.z - middle.z)) : new THREE.Vector3(Math.sign(at.x - middle.x), 0, 0);
      const start = at.clone().addScaledVector(out, 0.14), land = at.clone().addScaledVector(out, 2.7).setY(0.1);
      // On the outside only: the wall it is on is that of the pane.
      add(HALO, start, half * 1.9, start, 0, p.color, 0.05, p.lightGroup, [[out.x, out.y, out.z, 0.1 - out.dot(start)]]);
      add(BEAM, start, half * 0.95, land, half * 1.35, p.color, 0.045, p.lightGroup);
      add(WINDOW_POOL, at.clone().addScaledVector(out, 0.9).setY(0), half, at.clone().addScaledVector(out, 4.4).setY(0), half * 1.9, p.color, 0.07, p.lightGroup);
    }
    for (const d of DOORWAYS) {
      const a = new THREE.Vector3(d.x, 0, d.z), b = new THREE.Vector3(d.x + d.out[0] * d.reach, 0, d.z + d.out[1] * d.reach);
      add(DOOR_POOL, a, d.width / 2, b, d.width * 0.72, DOOR_LIGHT, 0.034, d.group);
    }

    const g = new THREE.InstancedBufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.setAttribute("from", new THREE.InstancedBufferAttribute(new Float32Array(from), 4));
    g.setAttribute("to", new THREE.InstancedBufferAttribute(new Float32Array(to), 4));
    g.setAttribute("light", new THREE.InstancedBufferAttribute(new Float32Array(light), 4));
    g.setAttribute("wall", new THREE.InstancedBufferAttribute(new Float32Array(wall), 4));
    g.setAttribute("ceiling", new THREE.InstancedBufferAttribute(new Float32Array(ceiling), 4));
    g.setAttribute("kind", new THREE.InstancedBufferAttribute(new Float32Array(kind), 1));
    g.instanceCount = kind.length;

    this.material = new THREE.ShaderMaterial({
      name: "lamp-glow",
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      // Only for the uniforms: light that is added gets thinner with distance, it doesn't turn into fog.
      fog: true,
      defines: { GROUPS: this.levels.length },
      uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), level: { value: this.levels }, windTime: wind },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
    });
    this.mesh = new THREE.Mesh(g, this.material);
    this.mesh.name = "lamp-glow";
    this.mesh.frustumCulled = false;
    this.mesh.matrixAutoUpdate = false;
    // Light is nothing to aim at or bump the camera into.
    this.mesh.raycast = () => {};
  }

  /** How bright a light group is now (0..1). */
  setLevel(group: number, level: number): void {
    this.levels[group] = level;
  }

  /** Low writes finished screen colours, so light has to be added in those (see grade.ts); the others add real light.
   *  Screen colours end at 1: the brighter it is already, the less is added, or a lamp in its own halo would turn yellow. */
  setInline(inline: boolean): void {
    if (inline === "INLINE" in this.material.defines) return;
    if (inline) this.material.defines.INLINE = 1;
    else delete this.material.defines.INLINE;
    Object.assign(this.material, inline
      ? { blending: THREE.CustomBlending, blendSrc: THREE.OneMinusDstColorFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }
      : { blending: THREE.AdditiveBlending, blendSrcAlpha: null, blendDstAlpha: null });
    this.material.needsUpdate = true;
  }

  dispose(): void {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/** Plane (normal, offset) that everything is far in front of. */
const NO_WALL: readonly number[] = [0, 1, 0, 1000];

function widest(s: MapShape): number {
  if (s.kind === "box") return Math.max(...s.size);
  return s.kind === "cylinder" ? Math.max(s.radius * 2, s.height) : 0.3;
}

/** The walls and ceilings right beside a lamp, nearest first: the nearest side of a box in each axis, as a plane facing the lamp. */
function nearestWalls(p: THREE.Vector3, boxes: readonly BoxShape[]): Array<readonly number[]> {
  const best = [1, 1, 1], planes: Array<readonly number[] | null> = [null, null, null], at = [p.x, p.y, p.z];
  for (const b of boxes) {
    const off = [0, 1, 2].map((i) => at[i]! - b.pos[i]!), over = off.map((o, i) => Math.abs(o) - b.size[i]! / 2);
    for (let i = 0; i < 3; i++) {
      const gap = over[i]!, j = (i + 1) % 3, k = (i + 2) % 3;
      // Only what is broad enough to be a wall there, not the post or bracket the lamp hangs on.
      if (gap < 0 || gap >= best[i]! || over[j]! > 0 || over[k]! > 0 || b.size[j]! < 0.6 || b.size[k]! < 0.6) continue;
      best[i] = gap;
      const n = [0, 0, 0];
      n[i] = Math.sign(off[i]!);
      planes[i] = [...n, gap - n[i]! * at[i]!];
    }
  }
  return [0, 1, 2].filter((i) => planes[i]).sort((a, b) => best[a]! - best[b]!).map((i) => planes[i]!);
}

const VERTEX = /* glsl */ `
  attribute vec4 from; attribute vec4 to; attribute vec4 light; attribute vec4 wall; attribute vec4 ceiling; attribute float kind;
  uniform float level[GROUPS]; uniform float windTime; uniform float fogDensity;
  varying vec3 vLight; varying vec3 vAt; varying vec4 vPlace; // across, half width, along, in front of the wall
  varying float vKind;
  // How far (m) a point has to come towards the eye to be a finger's breadth clear of a wall. Nothing if the eye is behind it.
  float lift(vec4 plane, vec3 p, vec3 look) {
    float gap = 0.08 - dot(plane.xyz, p) - plane.w, rate = dot(plane.xyz, look);
    return gap > 0.0 && rate > 0.02 ? gap / rate : 0.0;
  }
  float clear(vec4 plane, vec3 p) { return (dot(plane.xyz, p) + plane.w - 0.02) / 0.06; }
  void main() {
    vec3 a = from.xyz, b = to.xyz, eye = cameraPosition, p;
    float t = position.y * 0.5 + 0.5, half_ = mix(from.w, to.w, t), seen = 1.0;
    // Flames breathe. Whole multiples of 0.05 rad/s, like the wind.
    float glow = level[int(light.w + 0.5)] * (1.0 + 0.05 * sin(windTime * 2.3 + a.x * 1.7) + 0.03 * sin(windTime * 5.1 + a.z));
    if (kind < 0.5) {
      vec3 look = eye - a;
      float d = length(look);
      look /= d;
      // Wider with distance: in the mist a far lamp is a blur, not a point.
      half_ = from.w * (1.0 + min(d, 60.0) * 0.012);
      p = a + (vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]) * position.x + vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]) * position.y) * half_;
      // A hand's breadth towards the eye, clear of its own fitting; less than any wall is thick, so it never shines through one.
      p += look * min(0.2, d * 0.3);
      seen = smoothstep(0.5, 1.6, d);
      vPlace = vec4(position.x, 1.0, position.y, 1.0);
    } else if (kind < 1.5) {
      vec3 axis = b - a, n = normalize(axis), look = eye - (a + b) * 0.5;
      p = mix(a, b, t) + normalize(cross(axis, look) + 1e-5) * position.x * half_;
      // A flat picture of a cone: it goes when seen along its length, and before the camera gets into it.
      float off = length(eye - a - n * clamp(dot(eye - a, n), 0.0, length(axis)));
      seen = (1.0 - smoothstep(0.62, 0.93, abs(dot(n, normalize(look))))) * smoothstep(to.w * 1.1, to.w * 2.2 + 1.0, off);
      vPlace = vec4(position.x * half_, half_, t, 1.0);
    } else {
      vec3 axis = b - a;
      p = mix(a, b, t) + normalize(vec3(axis.z, 0.0, -axis.x)) * position.x * half_ + vec3(0.0, 0.02, 0.0);
      vPlace = vec4(position.x * half_, half_, t, 1.0);
    }
    // Beside a wall the quad would cut into it. It keeps its place on screen, but is as near as the air in front of the
    // wall there. Not too near, or it would lie over whoever stands under the lamp: what is left over fades out.
    vec3 ray = normalize(eye - p), q = p;
    if (kind < 1.5) {
      q += ray * min(max(lift(wall, p, ray), lift(ceiling, p, ray)), 0.7);
      vPlace.w = min(clear(wall, q), clear(ceiling, q));
    }
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float haze = fogDensity * length(mv.xyz);
    seen *= exp(-haze * haze);
    vLight = light.rgb * glow * seen;
    vAt = p;
    vKind = kind;
    gl_Position = projectionMatrix * mv;
    vec4 near_ = projectionMatrix * viewMatrix * vec4(q, 1.0);
    gl_Position.z = near_.z / near_.w * gl_Position.w;
    // Pools lie on the ground: clear of it at any distance.
    if (kind > 1.5) gl_Position.z -= 0.0004 * gl_Position.w;
    if (glow * seen < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  }`;

const FRAGMENT = /* glsl */ `
  uniform float windTime;
  varying vec3 vLight; varying vec3 vAt; varying vec4 vPlace; varying float vKind;
  void main() {
    float u = vPlace.x / vPlace.y, t = vPlace.z, k;
    if (vKind < 0.5) {
      float d = dot(vPlace.xz, vPlace.xz), e = max(0.0, 1.0 - d);
      k = e * e / (1.0 + 9.0 * d) * smoothstep(0.0, 1.0, vPlace.w);
    } else if (vKind < 1.5) {
      float e = max(0.0, 1.0 - u * u);
      float dust = 0.0;
      #ifndef INLINE
      // Slow swirls of dust in it.
      dust = sin(vAt.x * 2.1 + vAt.y * 1.3 + windTime * 0.15) * sin(vAt.z * 2.4 - vAt.y * 1.9 + windTime * 0.2) + 0.5 * sin(vAt.y * 4.3 + (vAt.x + vAt.z) * 1.7 + windTime * 0.25);
      #endif
      k = e * e * smoothstep(0.0, 0.05, t) * (1.0 - t) * (1.0 - t * 0.5) / (1.0 + 1.5 * t) * (1.0 + 0.16 * dust) * smoothstep(0.0, 1.0, vPlace.w);
    } else {
      // Sharp at the sill, softer further out.
      float edge = 1.0 - smoothstep(1.0 - mix(0.3, 0.9, t), 1.0, abs(u));
      k = edge * (1.0 - t) * (1.0 - t) * smoothstep(0.0, vKind > 2.5 ? 0.4 : 0.06, t);
    }
    vec3 c = vLight * k;
    #ifdef INLINE
    // Halos do the work of the bloom as well, which only High has.
    if (vKind < 0.5) c *= 1.6;
    // What the light adds on screen to something about as dark as the night is: 1.055 * (pow(c + 0.012, 1 / 2.4) - pow(0.012, 1 / 2.4)), to a fifth of a level.
    c = 1.17027 * (sqrt(c + 0.009) - 0.0948683) - 0.19004 * c;
    // Eight bits, and nothing after this to hide the steps.
    c += (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;
    #endif
    gl_FragColor = vec4(c, 1.0);
  }`;
