import * as THREE from "three";
import { COWS, HORSES, type MapDefinition } from "@niddynight/shared";
import { applyVegetation, buildDecor, buildTurf } from "./decor.js";
import { Clutter } from "./clutter.js";
import { updateWind } from "../render/wind.js";
import { PropView } from "./PropView.js";
import { RoundView } from "./RoundView.js";
import { buildMapView, buildShapesGeometry } from "./staticGeometry.js";
import { buildSky } from "./sky.js";
import type { MapDetail } from "./bake.js";
import { TractorView } from "./TractorView.js";
import { TruckView } from "./TruckView.js";
import { DogView } from "./DogView.js";
import { CowView } from "./CowView.js";
import { MilkingSet } from "./MilkingSet.js";
import { Droppings, HorseView } from "./HorseView.js";
import { DeviceView } from "./DeviceView.js";
import { DoorView } from "./DoorView.js";
import { LAMP_GAIN, LightView } from "./LightView.js";
import { BlobShadows } from "./BlobShadows.js";
import { ShadowRig } from "./ShadowRig.js";
import { applyDetail, buildDetailTexture, detailUniforms } from "../render/detailTextures.js";
import { setFleshLevel } from "../render/flesh.js";
import { recompile, setAir } from "../render/heightFog.js";
import { showMist, updateWeather, weather } from "../render/weather.js";
import { setShadowFilter } from "../render/shadowFilter.js";
import { loadQuality, type QualitySettings } from "../core/quality.js";
import { modelGeometry } from "../assets/modelLibrary.js";
import { AssetLoader } from "../assets/AssetLoader.js";
import { KITS } from "../assets/kits.js";
import { buildAirMap } from "./Mist.js";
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
  /** Off: plants and flames hold still (tests that compare pictures). */
  windy: boolean;
  /** Per-frame animation of environment details (the wind pump's rotor, plants in the wind). */
  update(dt: number): void;
  /** Tests: the weather of this server tick instead of the current one. */
  weatherTick: number | null;
  /** Weather: clouds, rain, wet ground and mist follow the server tick. */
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
 *    static), and a small one per frame for what moves (ShadowRig.ts);
 *  - hemisphere + ambient fill so unlit areas stay readable;
 *  - a handful of point lights for warm interiors and spill, the nearest with shadows on High;
 *  - glowing windows/lamps are unlit (emissive) geometry, not lights.
 */
export function buildEnvironment(scene: THREE.Scene, renderer: THREE.WebGLRenderer, map: MapDefinition): EnvironmentViews {
  // Night sky (sky.ts): from the zenith to a lighter, hazier horizon.
  // Fog uses the horizon colour, so distant silhouettes dissolve into the sky instead of a flat band.
  const ZENITH = new THREE.Color(0x0b1430), HORIZON = new THREE.Color(0x222c48);
  scene.background = ZENITH;
  scene.fog = new THREE.FogExp2(HORIZON, 0.021);
  // A deep blue fill under a cold, clear moon (ShadowRig): dark, but every space stays readable.
  const hemi = new THREE.HemisphereLight(0x5c78c8, 0x1e2a1e, 1.18);
  scene.add(hemi);
  scene.add(new THREE.AmbientLight(0x35456f, 0.9));

  const shadows = new ShadowRig(scene, renderer, map);
  weather.moon.value.copy(shadows.direction);
  scene.add(buildSky(renderer, ZENITH, HORIZON, shadows.direction));

  // One material description for the whole static map AND every prop (originals, copies, decoys): identical look by construction.
  const material = new THREE.MeshLambertMaterial({ vertexColors: true });
  applyDetail(material);
  // The map alone gets wet in the rain (props, copies and decoys never do: they must stay alike).
  const mapMaterial = material.clone();
  applyDetail(mapMaterial, true);
  const world = new MapMesh(mapMaterial);
  scene.add(world);
  const geo = world.build(map, loadQuality().mapDetail);
  shadows.addFarm(world);
  // Before the first shader: they take the texture and its extent as they are built.
  weather.airMap.value = buildAirMap(map.bounds, world.children.map((c) => (c as THREE.Mesh).geometry));
  const glow = new THREE.Mesh(geo.emissive, new THREE.MeshBasicMaterial({ vertexColors: true }));
  glow.material.color.setScalar(LAMP_GAIN);
  glow.matrixAutoUpdate = false;
  glow.name = "map-emissive";
  scene.add(glow);

  const decorMeshes: THREE.InstancedMesh[] = [];
  const addDecor = (obj: THREE.InstancedMesh) => {
    obj.matrixAutoUpdate = false;
    obj.userData.decor = true;
    obj.userData.fullCount = obj.count;
    scene.add(obj);
    decorMeshes.push(obj);
  };
  for (const obj of buildDecor(map)) {
    addDecor(obj);
    shadows.addFarm(obj);
  }
  let turfPlanted = false;

  // Stones, leaves, twigs and straw on the ground, once a setting asks for them.
  let clutter: Clutter | null = null;

  // Props: one batched draw call with an identical copy of the map material. (A separate material
  // object only because BatchedMesh compiles its own shader variant: sharing one material made
  // three.js switch programs back and forth every frame.) Originals, copies and decoys all live
  // in this one batch, so they share one material.
  const propMaterial = material.clone();
  applyDetail(propMaterial);
  const props = new PropView(map, propMaterial);
  scene.add(props.mesh);
  shadows.addSolid(props.mesh, true);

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
  scene.add(rain.mesh, rain.splashes);
  let weatherTime = 0;

  const baseFog = (scene.fog as THREE.FogExp2).density;
  let textureSize = 0;
  // Decorative GLB assets, loaded after the scene is up (progressive), each with an in-code fallback.
  const assets = new AssetLoader();
  const decor = new THREE.Group();
  decor.name = "decor-assets";
  scene.add(decor);
  shadows.addFarm(decor);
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
      // On the barn's ventilator (architecture.ts), or on the ridge if that model is missing.
      object.position.set(16, modelGeometry("cupola") ? 11.9 : 9.05, -6);
      object.rotation.y = 0.9;
      decor.add(object);
    }),
  ]).then(() => shadows.addFarm(decor));

  // The drivable barn tractor (moves, so not part of the static map).
  const tractor = new TractorView(material);
  scene.add(tractor.root);
  // The broken pickup by the backyard (the same, with smoke).
  const truck = new TruckView(scene, material);
  shadows.addSolid(tractor.root, true);
  shadows.addSolid(truck.root, true);
  const dog = new DogView(scene);
  const droppings = new Droppings(scene);
  const horses = HORSES.home.map((_, i) => new HorseView(scene, i, droppings));

  const cows = COWS.map((_, i) => new CowView(scene, i));
  const milking = COWS.map((_, i) => new MilkingSet(scene, i));

  // Right before every picture: which lamps are lit, and which shadow maps are out of date.
  scene.onBeforeRender = (_r, _s, camera) => {
    const now = performance.now() / 1000;
    shadows.update(camera, now, lights.assign(camera, now));
    showMist(true);
  };
  scene.onAfterRender = () => showMist(false);
  const calm = hemi.intensity;

  const views = {
    props, round, lights, doors, devices, blobs, assets, assetsReady, rain, tractor, truck, dog, horses, cows, milking, droppings,
    updateWeather: (serverTick: number, dt: number, camera: THREE.Vector3, underRoof: boolean) => {
      weatherTime += dt;
      const tick = views.weatherTick ?? serverTick;
      rain.update(tick, weatherTime, camera, underRoof);
      // Lightning lights the rain as it does the farm (LightView raises the sky light). Rain off: a still, clear night.
      updateWeather(tick, hemi.intensity / calm - 1, !rain.enabled);
    },
    quality: null as unknown as QualitySettings,
    applyQuality: (q: QualitySettings) => applyQuality(q),
    windy: true,
    weatherTick: null as number | null,
    update: (dt: number) => {
      if (rotor) rotor.rotation.z += dt * 0.7;
      if (!views.windy) return;
      updateWind(dt);
      lights.flicker(dt);
    },
  };
  const applyQuality = (q: QualitySettings) => {
    views.quality = q;
    if (q.textureSize !== textureSize) {
      textureSize = q.textureSize;
      detailUniforms.detailMap.value?.dispose();
      detailUniforms.detailMap.value = buildDetailTexture(q.textureSize, Math.min(q.anisotropy, renderer.capabilities.getMaxAnisotropy()));
    }
    if (q.mapDetail !== world.detail) {
      world.build(map, q.mapDetail);
      shadows.addFarm(world);
    }
    setAir(q.heightFog, q.post === "none", q.wetGround, scene);
    setShadowFilter(q.shadowFilter);
    setFleshLevel(q.level, scene);
    (scene.fog as THREE.FogExp2).density = baseFog / q.viewDistance;
    if (q.turf > 0 && !turfPlanted) {
      turfPlanted = true;
      buildTurf(map).forEach(addDecor);
    }
    for (const m of decorMeshes) {
      // Corn is gameplay cover: always full. Grass, weeds and trees thin out on lower settings.
      applyVegetation(m, q);
    }
    if (q.clutter > 0 && !clutter) scene.add((clutter = new Clutter(map)).mesh);
    clutter?.applyQuality(q);
    // Props and vehicles cast real shadows only when everything does (originals and copies alike); otherwise blob shadows.
    blobs.enabled = q.dynamicShadows !== "all";
    lights.glow.setInline(q.post === "none");
    rain.setAmount(q.rainDrops, q.rainSplashes);
    lights.setPoolSize(q.pointLights, q.lampShadows);
    shadows.applyQuality(q);
    recompile(scene);
  };
  return views;
}

/**
 * The static map ("map-static"): a few chunks of one lit surface, so what is outside the view isn't
 * drawn (shadows still see all of it). Rays cast at this object test every chunk.
 */
class MapMesh extends THREE.Group {
  detail: MapDetail | null = null;

  constructor(private readonly material: THREE.Material) {
    super();
    this.name = "map-static";
    this.matrixAutoUpdate = false;
  }

  build(map: MapDefinition, detail: MapDetail): ReturnType<typeof buildMapView> {
    this.detail = detail;
    for (const c of this.children) (c as THREE.Mesh).geometry.dispose();
    this.clear();
    const view = buildMapView(map, modelGeometry, detail);
    view.chunks.forEach((g, i) => {
      const m = new THREE.Mesh(g, this.material);
      m.castShadow = true;
      m.receiveShadow = true;
      m.matrixAutoUpdate = false;
      m.name = `map-chunk-${i}`;
      this.add(m);
    });
    return view;
  }

  override raycast(raycaster: THREE.Raycaster, hits: THREE.Intersection[]): void {
    for (const c of this.children) c.raycast(raycaster, hits);
  }
}
