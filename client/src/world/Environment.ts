import * as THREE from "three";
import { COWS, HORSES, type MapDefinition } from "@niddynight/shared";
import { buildDecor } from "./decor.js";
import { PropView } from "./PropView.js";
import { RoundView } from "./RoundView.js";
import { buildShapesGeometry, buildStaticGeometry } from "./staticGeometry.js";
import { TractorView } from "./TractorView.js";
import { TruckView } from "./TruckView.js";
import { DogView } from "./DogView.js";
import { CowView } from "./CowView.js";
import { MilkingSet } from "./MilkingSet.js";
import { Droppings, HorseView } from "./HorseView.js";
import { DeviceView } from "./DeviceView.js";
import { DoorView } from "./DoorView.js";
import { LightView } from "./LightView.js";
import { BlobShadows } from "./BlobShadows.js";
import { applyDetail, buildDetailTexture, detailUniforms } from "../render/detailTextures.js";
import { setHeightFog } from "../render/heightFog.js";
import type { QualitySettings } from "../core/quality.js";
import { modelGeometry } from "../assets/modelLibrary.js";
import { AssetLoader } from "../assets/AssetLoader.js";
import { KITS } from "../assets/kits.js";
import { Rain } from "./Rain.js";

export interface EnvironmentViews {
  props: PropView;
  round: RoundView;
  lights: LightView;
  doors: DoorView;
  devices: DeviceView;
  blobs: BlobShadows;
  tractor: TractorView;
  truck: TruckView;
  dog: DogView;
  horses: HorseView[];
  cows: CowView[];
  /** Stool and bucket beside each cow, while somebody milks it. */
  milking: MilkingSet[];
  droppings: Droppings;
  /** The preset currently applied. */
  readonly quality: QualitySettings;
  /** Applies a quality preset to everything the environment owns (live). */
  applyQuality(q: QualitySettings): void;
  /** Lazily loaded decorative assets (GLB, with procedural fallbacks). */
  readonly assets: AssetLoader;
  /** Resolves once the decorative assets are in the scene (loaded or fallen back). */
  readonly assetsReady: Promise<void>;
  /** Per-frame animation of environment details (the wind pump's rotor). */
  update(dt: number): void;
  /** Weather: rain (Medium/High) follows the server tick; `underRoof` fades it out indoors. */
  updateWeather(serverTick: number, dt: number, camera: THREE.Vector3, underRoof: boolean): void;
  readonly rain: Rain;
}

/**
 * Builds the scene for a map: merged static geometry, instanced vegetation,
 * lights, sky and fog. Everything comes from the shared map definition (the
 * same data the server builds colliders from).
 *
 * Lighting budget (cheap by design):
 *  - one directional moonlight whose shadow map is rendered ONCE (the level is
 *    static), so shadows cost nothing per frame;
 *  - hemisphere + ambient fill so unlit areas stay readable;
 *  - a handful of unshadowed point lights for warm interiors and spill;
 *  - glowing windows/lamps are unlit (emissive) geometry, not lights.
 */
export function buildEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, map: MapDefinition): EnvironmentViews {
  // Night sky: a gradient dome (zenith to a lighter, hazier horizon) with a soft glow around the moon.
  // Fog uses the horizon colour, so distant silhouettes dissolve into the sky instead of a flat band.
  const ZENITH = new THREE.Color(0x0b1430), HORIZON = new THREE.Color(0x222c48);
  scene.background = ZENITH;
  scene.fog = new THREE.FogExp2(HORIZON, 0.021);
  // Cold moonlight and a dim blue fill: dark, but every space stays readable.
  const hemi = new THREE.HemisphereLight(0x6a80bf, 0x1e2a1c, 1.3);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0x384468, 0.95));

  const moon = new THREE.DirectionalLight(0xbccdff, 1.45);
  const b = map.bounds;
  const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
  moon.position.set(cx - 40, 60, cz + 25);
  moon.target.position.set(cx, 0, cz);
  moon.castShadow = true;
  moon.shadow.mapSize.set(2048, 2048);
  const half = Math.max(b.maxX - b.minX, b.maxZ - b.minZ) / 2 + 6;
  Object.assign(moon.shadow.camera, { left: -half, right: half, top: half, bottom: -half, near: 10, far: 160 });
  moon.shadow.bias = -0.0006;
  moon.shadow.normalBias = 0.03;
  scene.add(moon, moon.target);

  // Static shadows: the map never changes, so render the shadow map once.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;

  const moonDir = moon.position.clone().sub(moon.target.position).normalize();
  const skyDome = new THREE.Mesh(
    new THREE.SphereGeometry(300, 24, 12),
    new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: { zenith: { value: ZENITH }, horizon: { value: HORIZON }, moonDir: { value: moonDir }, glow: { value: new THREE.Color(0x56628c) } },
      vertexShader: "varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
      fragmentShader: `uniform vec3 zenith; uniform vec3 horizon; uniform vec3 moonDir; uniform vec3 glow; varying vec3 vDir;
        void main() {
          float h = clamp(vDir.y, 0.0, 1.0);
          vec3 c = mix(horizon, zenith, pow(h, 0.45));
          float m = max(dot(normalize(vDir), moonDir), 0.0);
          c += glow * (pow(m, 40.0) * 0.9 + pow(m, 6.0) * 0.18);
          gl_FragColor = vec4(c, 1.0);
          #include <colorspace_fragment>
        }`,
    }),
  );
  skyDome.name = "sky";
  skyDome.renderOrder = -10;
  skyDome.frustumCulled = false;
  skyDome.onBeforeRender = (_r, _s, cam) => { skyDome.position.copy(cam.position); };
  scene.add(skyDome);
  const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(7, 24), new THREE.MeshBasicMaterial({ color: 0xe9eeff, fog: false }));
  moonDisc.position.copy(moon.position).sub(moon.target.position).normalize().multiplyScalar(260);
  moonDisc.lookAt(0, 0, 0);
  scene.add(moonDisc);
  scene.add(createStars(1400, 320));

  // Static map geometry: one lit mesh + one emissive mesh.
  const geo = buildStaticGeometry(map, undefined, modelGeometry);
  // One material description for the whole static map AND every prop (originals, copies, decoys): identical look by construction.
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  applyDetail(material);
  const world = new THREE.Mesh(geo.opaque, material);
  world.castShadow = true;
  world.receiveShadow = true;
  world.matrixAutoUpdate = false;
  world.name = "map-static";
  scene.add(world);
  const glow = new THREE.Mesh(geo.emissive, new THREE.MeshBasicMaterial({ vertexColors: true }));
  glow.matrixAutoUpdate = false;
  glow.name = "map-emissive";
  scene.add(glow);

  for (const obj of buildDecor(map)) {
    obj.matrixAutoUpdate = false;
    obj.userData.decor = true;
    obj.userData.fullCount = (obj as THREE.InstancedMesh).count;
    scene.add(obj);
  }

  // Props: one batched draw call with an identical copy of the map material. (A separate material
  // object only because BatchedMesh compiles its own shader variant: sharing one material made
  // three.js switch programs back and forth every frame.) Originals, copies and decoys all live
  // in this one batch, so they share one material.
  const propMaterial = material.clone();
  applyDetail(propMaterial);
  const props = new PropView(map, propMaterial);
  scene.add(props.mesh);

  // Point lights (switchable groups dim together with their lamps and lit windows).
  const lights = new LightView(scene, map, geo.groups, hemi);
  // Round sites: station/cage/gate lamps, the gate leaves and the escape zone marker.
  const round = new RoundView(map);
  scene.add(round.group);
  // Milestone 6: door leaves and distraction devices.
  const doors = new DoorView(map.interactives.doors);
  scene.add(doors.mesh);
  const devices = new DeviceView(map.interactives.devices);
  scene.add(devices.group);
  const blobs = new BlobShadows();
  scene.add(blobs.mesh);
  const rain = new Rain();
  scene.add(rain.mesh);
  let weatherTime = 0;

  const decorMeshes = scene.children.filter((o): o is THREE.InstancedMesh => (o as THREE.InstancedMesh).isInstancedMesh && o.userData.decor === true);
  const baseFog = (scene.fog as THREE.FogExp2).density;
  let textureSize = 0;
  // Decorative GLB assets, loaded after the scene is up (progressive), each with an in-code fallback.
  const assets = new AssetLoader();
  const decor = new THREE.Group();
  decor.name = "decor-assets";
  scene.add(decor);
  let rotor: THREE.Object3D | null = null;
  const fromKit = (parts: Record<string, () => import("@niddynight/shared").MapShape[]>) => {
    const g = new THREE.Group();
    for (const [name, kit] of Object.entries(parts)) {
      const m = new THREE.Mesh(buildShapesGeometry(kit()), material);
      m.name = name;
      g.add(m);
    }
    return g;
  };
  const prepare = (o: THREE.Object3D) => {
    o.traverse((c) => {
      const mesh = c as THREE.Mesh;
      if (!mesh.isMesh) return;
      const g = mesh.geometry;
      // glTF application attributes arrive lower-cased: back to the names the shader uses.
      if (g.attributes._detailuv) { g.setAttribute("detailUv", g.attributes._detailuv); g.deleteAttribute("_detailuv"); }
      if (g.attributes._detaillayer) { g.setAttribute("detailLayer", g.attributes._detaillayer); g.deleteAttribute("_detaillayer"); }
      mesh.material = material;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
    });
    return o;
  };
  const assetsReady = Promise.all([
    assets.load("environment/windpump.glb", () => fromKit(KITS["environment/windpump.glb"])).then(({ object }) => {
      prepare(object);
      object.position.set(48.5, 0, 13);
      object.rotation.y = -0.6;
      rotor = object.getObjectByName("rotor") ?? null;
      rotor?.position.set(0, 9.55, -0.35);
      decor.add(object);
    }),
    assets.load("environment/weathervane.glb", () => fromKit(KITS["environment/weathervane.glb"])).then(({ object }) => {
      prepare(object);
      object.position.set(16, 9.05, -6);
      object.rotation.y = 0.9;
      decor.add(object);
    }),
  ]).then(() => { renderer.shadowMap.needsUpdate = true; });

  // The drivable barn tractor (moves, so not part of the static map).
  const tractor = new TractorView(material);
  scene.add(tractor.root);
  // The broken pickup by the backyard (the same, with smoke).
  const truck = new TruckView(scene, material);
  const dog = new DogView(scene);
  const droppings = new Droppings(scene);
  const horses = HORSES.home.map((_, i) => new HorseView(scene, i, droppings));

  const cows = COWS.map((_, i) => new CowView(scene, i));
  const milking = COWS.map((_, i) => new MilkingSet(scene, i));

  const views = {
    props, round, lights, doors, devices, blobs, assets, assetsReady, rain, tractor, truck, dog, horses, cows, milking, droppings,
    updateWeather: (serverTick: number, dt: number, camera: THREE.Vector3, underRoof: boolean) => {
      weatherTime += dt;
      rain.update(serverTick, weatherTime, dt, camera, underRoof);
    },
    quality: null as unknown as QualitySettings,
    applyQuality: (q: QualitySettings) => applyQuality(q),
    update: (dt: number) => { if (rotor) rotor.rotation.z += dt * 0.7; },
  };
  const applyQuality = (q: QualitySettings) => {
    views.quality = q;
    if (q.textureSize !== textureSize) {
      textureSize = q.textureSize;
      detailUniforms.detailMap.value?.dispose();
      detailUniforms.detailMap.value = buildDetailTexture(q.textureSize, Math.min(q.anisotropy, renderer.capabilities.getMaxAnisotropy()));
    }
    setHeightFog(q.heightFog, scene);
    (scene.fog as THREE.FogExp2).density = baseFog / q.viewDistance;
    for (const m of decorMeshes) {
      const full = m.userData.fullCount as number;
      // Corn is gameplay cover: always full. Grass, weeds and trees thin out on lower settings.
      m.count = m.name.startsWith("corn") ? full : Math.max(1, Math.round(full * q.vegetation));
    }
    if (moon.shadow.mapSize.x !== q.shadowMapSize) {
      moon.shadow.mapSize.set(q.shadowMapSize, q.shadowMapSize);
      moon.shadow.map?.dispose();
      moon.shadow.map = null;
    }
    // Props cast real shadows only when everything does (originals and copies alike); otherwise blob shadows.
    props.mesh.castShadow = q.dynamicShadows === "all";
    rain.enabled = q.level !== "low";
    lights.setPoolSize(q.pointLights);
    renderer.shadowMap.needsUpdate = true;
  };
  return views;
}

function createStars(count: number, radius: number): THREE.Points {
  const positions = new Float32Array(count * 3);
  let seed = 42;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < count; i++) {
    const theta = rand() * Math.PI * 2;
    const y = 0.08 + rand() * 0.92;
    const r = Math.sqrt(1 - y * y);
    positions.set([Math.cos(theta) * r * radius, y * radius, Math.sin(theta) * r * radius], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  return new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 1.2, sizeAttenuation: false, fog: false }));
}
