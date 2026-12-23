import * as THREE from "three";
import { COW, CowMode, DogMode, HORSES, HorseMode } from "@niddynight/shared";
import { loadModels } from "../assets/modelLibrary.js";
import { CharacterRig, type RigAction } from "../player/CharacterRig.js";
import { CrawlHands } from "../player/CrawlHands.js";
import { clubInHand } from "../player/clubInHand.js";
import { DazedView } from "../player/dazed.js";
import { RemotePlayer } from "../player/RemotePlayer.js";
import { holdOn, seatRider } from "../player/riding.js";
import type { QualityLevel } from "../core/quality.js";
import { buildDetailTexture, detailUniforms } from "../render/detailTextures.js";
import { setFleshLevel } from "../render/flesh.js";
import { CowView } from "../world/CowView.js";
import { DogView } from "../world/DogView.js";
import { Droppings, HorseView } from "../world/HorseView.js";

/**
 * Development only (http://localhost:5173/preview.html; not in the production build): every person and
 * animal on its own, in every state the game puts it in, under neutral or night light.
 * `npm run preview:characters` takes contact sheets of it.
 */
export type Who = "survivor" | "hunter" | "dog" | "cow" | "horse" | "horse1" | "rider" | "carry" | "pov";
export interface Shot {
  who: Who;
  /** A state from STATES[who]. */
  state?: string;
  /** Seconds into the state. */
  t?: number;
  /** Degrees round it: 0 from the front, 90 its left side, 180 from behind. */
  yaw?: number;
  pitch?: number;
  /** Closer than 1 looks at the head. */
  zoom?: number;
  light?: "studio" | "night";
  /** Coat (cow 0-4), player colour index. */
  variant?: number;
}

interface Subject { root: THREE.Object3D; step(dt: number): void; dispose(): void; size: number; height: number; face: THREE.Vector3; /** Seen through this instead of from outside. */ eye?: THREE.Object3D }

const seenBody = {
  id: "x", name: "", role: "survivor", colorIndex: 0, connected: true, alive: true, status: "active", downed: true, x: 0, y: 0, z: 0, yaw: 0, pitch: 0,
  sprinting: false, prop: -1, heading: 0, tiltX: 0, tiltZ: 0, skillTicks: 0, riding: 0,
} as unknown as Parameters<RemotePlayer["pushSnapshot"]>[1];
const SPEEDS = { idle: 0, walk: 1.8, run: 4.5, sprint: 6.8 };
const human = ["idle", "walk", "run", "sprint", "air", "seated", "drive", "caged", "downed", "crawl", "swing", "slam", "scan", "flinch", "thrown", "milk", "stunned"];
const names = (o: Record<string, number>) => Object.keys(o).map((k) => k.toLowerCase());
export const STATES: Record<Who, string[]> = {
  survivor: human, hunter: human, dog: names(DogMode), cow: [...names(CowMode), "milk"], horse: names(HorseMode), horse1: names(HorseMode), rider: ["mount", "buck", "rear", "thrown"], carry: ["idle", "walk"], pov: ["stunned"],
};
const valueOf = (o: Record<string, number>, state: string) => Object.entries(o).find(([k]) => k.toLowerCase() === state)?.[1] ?? 0;
const COLORS = [0x3f6fae, 0xb04a3a, 0x4d8a4e, 0xc08a2e, 0x7a5aa0];

/** An animal on a straight path at `speed`, fed snapshots as the server would send them. */
function track<T>(view: { push(t: number, v: T): void; update(t: number, dt: number): void }, make: (z: number) => T, speed: number): (dt: number) => void {
  let now = 0, z = 0;
  for (let i = 0; i < 3; i++) { view.push(now, make(z)); now += 33; }
  now = 0;
  return (dt) => { now += dt * 1000; z -= speed * dt; view.push(now + 33, make(z)); view.update(now, dt); };
}

function subject(scene: THREE.Scene, shot: Shot): Subject {
  const state = shot.state ?? "idle", v = shot.variant ?? 0;
  if (shot.who === "survivor" || shot.who === "hunter") {
    const rig = new CharacterRig(shot.who, COLORS[v % COLORS.length]!);
    scene.add(rig.root);
    let t = 0;
    return {
      root: rig.root, size: 2.1, height: 0.95, face: new THREE.Vector3(0, 1.6, 0),
      step: (dt) => {
        if (t === 0 && ["swing", "slam", "scan", "flinch", "thrown"].includes(state)) rig.play(state as RigAction);
        t += dt;
        rig.dazed = state === "stunned";
        rig.drive = state === "drive";
        rig.milk = state === "milk" ? { t, drinkT: Math.max(0, t - 4) } : null;
        rig.update(dt, state === "crawl" ? (t > 1.3 ? 0.6 : 0) : SPEEDS[state as keyof typeof SPEEDS] ?? 0, state === "air", state === "caged", state === "seated" || state === "drive", state === "downed" || state === "crawl");
      },
      dispose: () => rig.dispose(),
    };
  }
  if (shot.who === "pov" && state === "crawl") {
    // A downed survivor's own hands.
    const hands = new CrawlHands(scene), eye = new THREE.PerspectiveCamera();
    eye.position.set(0, 0.45, 0);
    eye.rotation.x = -0.12;
    return { root: new THREE.Object3D(), size: 1, height: 0.45, face: new THREE.Vector3(), eye, step: (dt) => hands.update(dt, eye, true, 0.6, 0.6), dispose: () => hands.dispose() };
  }
  if (shot.who === "pov") {
    // The hunter's own view of a stun, looking at a cow.
    const cow = new CowView(scene, 0), eye = new THREE.Group(), club = clubInHand(), dazed = new DazedView();
    cow.root.position.set(0.4, 0, -4);
    cow.root.rotation.y = 1.2;
    club.rotation.set(-0.5, 0, -0.35);
    eye.add(dazed.group, club);
    eye.position.y = 1.6;
    eye.rotation.order = "YXZ";
    scene.add(eye);
    let left = 3;
    return {
      root: new THREE.Object3D(), size: 1, height: 1.6, face: new THREE.Vector3(), eye,
      step: (dt) => {
        left = Math.max(0, left - dt);
        dazed.update(dt, left, 3, false);
        const { nod, turn, roll } = dazed.view, sag = dazed.sag;
        eye.rotation.set(nod, turn, roll);
        club.position.set(0.32, -0.42 - 0.1 * sag, -0.55);
        club.rotation.set(-0.5 - 0.45 * sag, 0, -0.35 - 0.3 * sag);
        cow.update(dt);
      },
      dispose: () => { eye.removeFromParent(); cow.root.removeFromParent(); },
    };
  }
  if (shot.who === "carry") {
    const hunter = new CharacterRig("hunter", 0), body = new RemotePlayer("x", v, "");
    scene.add(hunter.root, body.root);
    let now = 0;
    const speed = SPEEDS[state as keyof typeof SPEEDS] ?? 0;
    return {
      root: hunter.root, size: 2.4, height: 1.1, face: new THREE.Vector3(0, 1.6, 0),
      step: (dt) => {
        now += dt * 1000;
        hunter.laden = true;
        hunter.update(dt, speed, false, false);
        body.pushSnapshot(now, { ...seenBody, y: 2.35 });
        body.carrier = { x: 0, feet: 0, z: 0, heading: 0 };
        body.update(now, dt);
        body.ride();
      },
      dispose: () => { hunter.dispose(); body.dispose(); },
    };
  }
  if (shot.who === "dog") {
    const dog = new DogView(scene), mode = valueOf(DogMode, state);
    const speed = ({ walk: 1.1, chase: 5.4, return: 2.2 } as Record<string, number>)[state] ?? 0;
    return { root: dog.root, size: 1.25, height: 0.45, face: new THREE.Vector3(0, 0.75, -0.5), step: track(dog, (z) => ({ x: 0, y: 0, z, heading: 0, mode, barks: 0, bites: 0 }), speed), dispose: () => dog.dispose() };
  }
  if (shot.who === "cow") {
    const cow = new CowView(scene, v % 5);
    cow.root.position.set(0, 0, 0);
    cow.root.rotation.y = 0;
    // Being milked, by a survivor on the stool.
    const milker = state === "milk" ? new CharacterRig("survivor", COLORS[0]!) : null;
    let t = 0;
    if (milker) {
      milker.root.position.set(COW.stool, 0, COW.udder);
      milker.root.rotation.y = Math.PI / 2;
      scene.add(milker.root);
    }
    return { root: cow.root, size: 2.5, height: 0.85, face: new THREE.Vector3(0, 1.25, -1.0), step: (dt) => {
      cow.set({ mode: valueOf(CowMode, state), moos: 0 } as never);
      cow.update(dt);
      if (!milker) return;
      t += dt;
      milker.milk = { t, drinkT: Math.max(0, t - 4) };
      milker.update(dt, 0, false, false);
    }, dispose: () => { cow.root.removeFromParent(); milker?.dispose(); } };
  }
  const droppings = new Droppings(scene);
  const horse = new HorseView(scene, shot.who === "horse1" ? 1 : v % 2, droppings);
  const ride = shot.who === "rider";
  const mode = ride ? (state === "rear" ? HorseMode.Rear : HorseMode.Buck) : valueOf(HorseMode, state);
  const speed = ({ walk: 1.1, trot: 3, bolt: 7 } as Record<string, number>)[state] ?? 0;
  const go = track(horse, (z) => ({ x: 0, y: 0, z, heading: 0, mode, neighs: 0 }), speed);
  const rig = ride ? new CharacterRig("survivor", COLORS[v % COLORS.length]!) : null;
  if (rig) scene.add(rig.root);
  let k = state === "mount" ? 0 : 1;
  return {
    root: horse.root, size: ride ? 3.1 : 2.7, height: ride ? 1.35 : 1.05, face: new THREE.Vector3(0, 1.75, -1.2),
    step: (dt) => {
      go(dt);
      droppings.update(dt);
      if (!rig) return;
      k = Math.min(1, k + dt / 0.5);
      rig.riding = true;
      rig.mountSide = 1;
      rig.mountPitch = horse.pitch;
      rig.update(dt, 0, false, false);
      seatRider(rig.root, horse, k, { x: 0.9, y: 0, z: HORSES.seat }, 0, 0);
      holdOn(rig, horse, k, 1);
    },
    dispose: () => { rig?.dispose(); horse.root.removeFromParent(); droppings.mesh.removeFromParent(); },
  };
}

const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.shadowMap.enabled = true;
document.body.append(renderer.domElement);
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 60);
const hemi = new THREE.HemisphereLight(0xffffff, 0x8d8478, 1.5), key = new THREE.DirectionalLight(0xffffff, 2.2), rim = new THREE.DirectionalLight(0xffffff, 0.7), lamp = new THREE.PointLight(0xffb466, 0, 9);
key.castShadow = true;
key.shadow.mapSize.set(2048, 2048);
Object.assign(key.shadow.camera, { left: -3, right: 3, top: 3, bottom: -3, near: 0.5, far: 20 });
key.shadow.normalBias = 0.02;
const floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60, 60, 60).rotateX(-Math.PI / 2), new THREE.MeshLambertMaterial({ color: 0x77736b }));
floor.receiveShadow = true;
const grid = new THREE.GridHelper(60, 120, 0x55524c, 0x625f58);
grid.position.y = 0.001;
scene.add(hemi, key, key.target, rim, rim.target, lamp, floor, grid);

/** Roughly the farm's moonlight, with an amber lamp to one side. */
function light(kind: "studio" | "night"): void {
  const night = kind === "night";
  scene.background = new THREE.Color(night ? 0x0b1020 : 0x9a978f);
  hemi.intensity = night ? 0.55 : 1.5;
  hemi.color.setHex(night ? 0x6d84b8 : 0xffffff);
  key.color.setHex(night ? 0xa9bfff : 0xffffff);
  key.intensity = night ? 1.1 : 2.2;
  rim.intensity = night ? 0.25 : 0.7;
  lamp.intensity = night ? 9 : 0;
}

function aim(s: Subject, shot: Shot, aspect: number): void {
  const yaw = THREE.MathUtils.degToRad(shot.yaw ?? 35), pitch = THREE.MathUtils.degToRad(shot.pitch ?? 8), zoom = shot.zoom ?? 1;
  const target = zoom < 1 ? s.face.clone() : new THREE.Vector3(0, s.height, 0);
  target.x += s.root.position.x; target.z += s.root.position.z; target.y += s.root.position.y;
  const d = ((s.size * zoom) / Math.min(1, aspect) / (2 * Math.tan(THREE.MathUtils.degToRad(15)))) * 1.02;
  camera.aspect = aspect;
  camera.position.set(target.x - Math.sin(yaw) * Math.cos(pitch) * d, target.y + Math.sin(pitch) * d, target.z - Math.cos(yaw) * Math.cos(pitch) * d);
  camera.lookAt(target);
  camera.fov = s.eye ? 75 : 30;
  if (s.eye) { camera.position.copy(s.eye.position); camera.quaternion.copy(s.eye.quaternion); }
  camera.updateProjectionMatrix();
  const c = s.root.position;
  key.position.set(c.x - 3, 6, c.z - 4); key.target.position.copy(c);
  rim.position.set(c.x + 4, 3, c.z + 5); rim.target.position.copy(c);
  lamp.position.set(c.x + 2, 2.2, c.z - 1.6);
}

/** Renders shots side by side, `w` x `h` each; the same shots always give the same picture. */
function sheet(shots: Shot[], cols: number, w: number, h: number): string {
  const rows = Math.ceil(shots.length / cols), random = Math.random;
  renderer.setPixelRatio(1);
  renderer.setSize(cols * w, rows * h);
  renderer.setScissorTest(true);
  let seed = 1;
  Math.random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  shots.forEach((shot, i) => {
    const s = subject(scene, shot);
    for (let t = 0; t < (shot.t ?? 1); t += 1 / 60) s.step(1 / 60);
    light(shot.light ?? "studio");
    aim(s, shot, w / h);
    const x = (i % cols) * w, y = (rows - 1 - Math.floor(i / cols)) * h;
    renderer.setViewport(x, y, w, h);
    renderer.setScissor(x, y, w, h);
    renderer.render(scene, camera);
    s.dispose();
  });
  Math.random = random;
  return renderer.domElement.toDataURL("image/png");
}

/** A live look: pick who and what, drag to turn. */
function live(): void {
  const ui = document.getElementById("ui")!, shot: Shot = { who: "horse", state: "walk", yaw: 60 };
  const pick = (options: string[], value: string, on: (v: string) => void) => {
    const s = document.createElement("select");
    for (const o of options) s.add(new Option(o, o, false, o === value));
    s.onchange = () => on(s.value);
    ui.append(s);
    return s;
  };
  let current: Subject | null = null;
  const again = () => { current?.dispose(); current = subject(scene, shot); };
  const fill = () => { while (states.options.length) states.remove(0); for (const o of STATES[shot.who]) states.add(new Option(o, o)); shot.state = states.value; };
  pick(Object.keys(STATES), shot.who, (v) => { shot.who = v as Who; fill(); again(); });
  const states = pick(STATES[shot.who], shot.state!, (v) => { shot.state = v; again(); });
  pick(["studio", "night"], "studio", (v) => { shot.light = v as "studio"; });
  pick(["0", "1", "2", "3", "4"], "0", (v) => { shot.variant = Number(v); again(); });
  addEventListener("pointermove", (e) => { if (e.buttons && e.target === renderer.domElement) { shot.yaw! -= e.movementX * 0.4; shot.pitch = Math.max(-5, Math.min(85, (shot.pitch ?? 8) + e.movementY * 0.3)); } });
  addEventListener("wheel", (e) => { shot.zoom = Math.max(0.2, Math.min(3, (shot.zoom ?? 1) * (1 + e.deltaY * 0.001))); });
  again();
  let last = performance.now();
  const frame = (now: number) => {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    current!.step(dt);
    renderer.setScissorTest(false);
    renderer.setSize(innerWidth, innerHeight);
    renderer.setViewport(0, 0, innerWidth, innerHeight);
    light(shot.light ?? "studio");
    aim(current!, shot, innerWidth / innerHeight);
    renderer.render(scene, camera);
  };
  requestAnimationFrame(frame);
}

await loadModels();
detailUniforms.detailMap.value = buildDetailTexture(256, 8);
const tier = (new URLSearchParams(location.search).get("quality") ?? "high") as QualityLevel;
setFleshLevel(tier);
Object.assign(window, { sheet, STATES, ready: true });
if (!new URLSearchParams(location.search).has("still")) live();
