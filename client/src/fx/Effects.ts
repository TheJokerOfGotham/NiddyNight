import * as THREE from "three";
import { heartbeat, type PropMaterial } from "@niddynight/shared";

/** Pre-allocated bursts; the oldest is reused when all are busy. */
const BURSTS = 10;
const PARTICLES = 16;
const BURST_SECONDS = 0.55;
const VOLUME_KEY = "niddynight.volume";
const AUDIO_KEY = "niddynight.audio";
/** Most sounds playing at once; more one-shots are dropped (no pile-ups when everything happens together). */
const MAX_VOICES = 24;

type BurstKind = "dust" | "spark" | "smoke" | "ring" | "birds" | "water" | "straw";
const BURST_COLOR: Record<BurstKind, number> = { dust: 0xc8b48a, spark: 0xffd166, smoke: 0x8a8f96, ring: 0xb9a27a, birds: 0x2b2622, water: 0x7fb2d9, straw: 0xd8bf6a };
/** Pooled wet patches (watering-can trail and spills): one instanced draw, oldest reused. */
const PUDDLES = 32;
const PUDDLE_SECONDS = 6;
/** Prop sound families, counted for tests. */
export type PropSoundKind = "impact" | "roll" | "squeak" | "rattle" | "creak" | "tick" | "birds" | "cupboard" | "spill";

/**
 * Particles and sound, everything allocated up front:
 *  - pooled particle bursts (dust where a swing lands, sparks at a worked
 *    station, smoke from the tractor, a dust ring from the slam, a puff for a
 *    burst), one draw call per active burst;
 *  - synthesised WebAudio sounds (no asset files) through one master gain
 *    (volume slider / mute, remembered per browser): combat, abilities, doors,
 *    switches, devices, a quiet wind bed with crickets, distant thunder and a
 *    low machinery hum near finished generators. Volume falls off with
 *    distance from the camera.
 *
 * A swing that hits a disguised player looks and sounds exactly like one that
 * hits a wall, an ordinary prop or a decoy: the effect itself reveals nothing.
 */
export class Effects {
  private readonly bursts: Array<{ points: THREE.Points; vel: Float32Array; age: number; life: number; gravity: number }> = [];
  private next = 0;
  /** Bursts emitted so far (tests). */
  emitted = 0;
  private audio: AudioContext | null = null;
  private master: GainNode | null = null;
  /** Mix buses under the master: ambience (wind, insects, animals, weather, machinery) and effects (everything else). */
  private ambBus: GainNode | null = null;
  private fxBus: GainNode | null = null;
  private _ambient = 0.8;
  private _effects = 1;
  /** Pan and bus for the next sound (set by `at()` / `ambience()` just before playing). */
  private nextPan = 0;
  private nextBus: "fx" | "amb" = "fx";
  private voices = 0;
  /** Listener's right-hand direction (for stereo panning). */
  private readonly right = new THREE.Vector3(1, 0, 0);
  private animalAt = 20;
  private creakAt = 5;
  private indoors = false;
  private noise: AudioBuffer | null = null;
  private readonly listener = new THREE.Vector3();
  private _volume = 0.8;
  private _muted = false;
  private wind: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private cricketAt = 0;
  private readonly hums: Array<{ osc: OscillatorNode; gain: GainNode } | null> = [null, null];
  private engine: { oscs: OscillatorNode[]; gain: GainNode; chug: OscillatorNode } | null = null;
  private time = 0;
  /** Background music bed (a slow, low pad) and the hunter-proximity heartbeat layer. */
  private music: { gain: GainNode; filter: BiquadFilterNode; oscs: OscillatorNode[] } | null = null;
  private beatBus: GainNode | null = null;
  private dread = 0;
  /** Downed (our survivor): the heartbeat races and a tense, pulsing drone plays over everything. */
  private downed = false;
  private downedLayer: { gain: GainNode; oscs: OscillatorNode[] } | null = null;
  private nextBeat = 0;
  private beatCount = 0;
  private beatSeed = 3;
  /** Audio-clock times of the last few scheduled heartbeats (the visual throb follows them). */
  private readonly beatTimes = [0, 0, 0, 0];
  private beatSlot = 0;
  /** Hunter nearby: a throbbing bass and a high tremolo cluster that build with the dread. */
  private chase: { gain: GainNode; filter: BiquadFilterNode; lfo: OscillatorNode; high: GainNode; oscs: OscillatorNode[] } | null = null;
  /** Wet patches on the ground (watering can): position, age and size per slot. */
  private readonly puddles: THREE.InstancedMesh;
  private readonly puddleAge = new Float32Array(PUDDLES).fill(PUDDLE_SECONDS);
  private readonly puddleSize = new Float32Array(PUDDLES);
  private readonly puddlePos = new Float32Array(PUDDLES * 3);
  private nextPuddle = 0;
  private readonly pm = new THREE.Matrix4();
  private readonly pq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2);
  private readonly pp = new THREE.Vector3();
  private readonly ps = new THREE.Vector3();
  /** Prop sounds requested so far, by kind (tests; counted even while audio is locked). */
  readonly propSounds: Record<PropSoundKind, number> = { impact: 0, roll: 0, squeak: 0, rattle: 0, creak: 0, tick: 0, birds: 0, cupboard: 0, spill: 0 };
  /** Bird flocks released so far (tests). */
  flocks = 0;
  /** Music bed level at rest (gain on the ambience bus): quiet, under everything. */
  private static readonly MUSIC_LEVEL = 0.03;
  private static readonly DOWNED_LEVEL = 0.035;
  private static readonly CHASE_LEVEL = 0.05;

  constructor(scene: THREE.Scene) {
    for (let i = 0; i < BURSTS; i++) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(new Float32Array(PARTICLES * 3), 3));
      const mat = new THREE.PointsMaterial({ color: BURST_COLOR.dust, size: 0.07, transparent: true, opacity: 0, depthWrite: false });
      const points = new THREE.Points(geo, mat);
      points.frustumCulled = false;
      points.visible = false;
      points.name = "impact-burst";
      scene.add(points);
      this.bursts.push({ points, vel: new Float32Array(PARTICLES * 3), age: BURST_SECONDS, life: BURST_SECONDS, gravity: 6 });
    }
    const puddleMat = new THREE.MeshBasicMaterial({ color: 0x1d2a33, transparent: true, opacity: 0.45, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.puddles = new THREE.InstancedMesh(new THREE.CircleGeometry(0.5, 8), puddleMat, PUDDLES);
    this.puddles.name = "water-trail";
    this.puddles.frustumCulled = false;
    this.puddles.visible = false;
    this.ps.set(0, 0, 0);
    for (let i = 0; i < PUDDLES; i++) this.puddles.setMatrixAt(i, this.pm.compose(this.pp.set(0, -100, 0), this.pq, this.ps));
    scene.add(this.puddles);
    const prefs = readAudioPrefs();
    this._volume = prefs.master;
    this._ambient = prefs.ambient;
    this._effects = prefs.effects;
    this._muted = prefs.muted;
  }

  /** Call from a user gesture once (browsers start audio suspended). */
  unlockAudio(): void {
    if (!this.audio) {
      try {
        this.audio = new AudioContext();
        this.master = this.audio.createGain();
        this.master.connect(this.audio.destination);
        this.ambBus = this.audio.createGain();
        this.fxBus = this.audio.createGain();
        this.ambBus.connect(this.master);
        this.fxBus.connect(this.master);
        this.applyVolume();
        const len = this.audio.sampleRate * 2;
        this.noise = this.audio.createBuffer(1, len, this.audio.sampleRate);
        const data = this.noise.getChannelData(0);
        let seed = 7;
        for (let i = 0; i < len; i++) data[i] = ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;
        this.startWind();
        this.startMusic();
      } catch {
        return;
      }
    }
    void this.audio.resume().catch(() => {});
  }

  // ------------------------------------------------------------------ volume

  get volume(): number {
    return this._volume;
  }

  get muted(): boolean {
    return this._muted;
  }

  get ambientVolume(): number {
    return this._ambient;
  }

  get effectsVolume(): number {
    return this._effects;
  }

  setVolume(v: number): void {
    this._volume = Math.min(1, Math.max(0, v));
    this.applyVolume();
    this.save();
  }

  setAmbientVolume(v: number): void {
    this._ambient = Math.min(1, Math.max(0, v));
    this.applyVolume();
    this.save();
  }

  setEffectsVolume(v: number): void {
    this._effects = Math.min(1, Math.max(0, v));
    this.applyVolume();
    this.save();
  }

  /** Under a roof: wind and rain hush, the building creaks now and then. */
  setIndoors(v: boolean): void {
    this.indoors = v;
  }

  toggleMute(): boolean {
    this._muted = !this._muted;
    this.applyVolume();
    this.save();
    return this._muted;
  }

  private applyVolume(): void {
    if (!this.master || !this.audio) return;
    const t = this.audio.currentTime;
    this.master.gain.setTargetAtTime(this._muted ? 0 : this._volume, t, 0.05);
    this.ambBus?.gain.setTargetAtTime(this._ambient, t, 0.05);
    this.fxBus?.gain.setTargetAtTime(this._effects, t, 0.05);
  }

  private save(): void {
    try {
      window.localStorage.setItem(AUDIO_KEY, JSON.stringify({ master: this._volume, ambient: this._ambient, effects: this._effects, muted: this._muted }));
    } catch {
      /* ignore */
    }
  }

  /** Where sounds are heard from (the camera), and which way it faces (yaw) for stereo panning. */
  setListener(p: THREE.Vector3, yaw = 0): void {
    this.listener.copy(p);
    this.right.set(Math.cos(yaw), 0, -Math.sin(yaw));
  }

  // ------------------------------------------------------------------ particles

  private emit(kind: BurstKind, x: number, y: number, z: number, speed: number, up: number, life: number, gravity: number, size = 0.07): void {
    const b = this.bursts[this.next]!;
    this.next = (this.next + 1) % BURSTS;
    const pos = b.points.geometry.attributes.position!.array as Float32Array;
    for (let i = 0; i < PARTICLES; i++) {
      pos[i * 3] = x;
      pos[i * 3 + 1] = y;
      pos[i * 3 + 2] = z;
      const a = (i / PARTICLES) * Math.PI * 2;
      const jitter = 0.7 + ((i * 7) % 5) * 0.15;
      b.vel[i * 3] = Math.cos(a) * speed * jitter;
      b.vel[i * 3 + 1] = up * (0.6 + ((i * 3) % 4) * 0.25);
      b.vel[i * 3 + 2] = Math.sin(a) * speed * jitter;
    }
    b.points.geometry.attributes.position!.needsUpdate = true;
    const mat = b.points.material as THREE.PointsMaterial;
    mat.color.setHex(BURST_COLOR[kind]);
    mat.size = size;
    b.age = 0;
    b.life = life;
    b.gravity = gravity;
    b.points.visible = true;
    this.emitted++;
  }

  /** Dust and splinters at a swing's impact point. */
  impact(x: number, y: number, z: number): void {
    this.emit("dust", x, y, z, 1.6, 1.6, BURST_SECONDS, 6);
    this.thud(x, y, z);
  }

  /**
   * Hunter proximity (0..1, already smoothed by the caller): the music bed
   * fades under a heartbeat that gets faster and louder the closer the hunter
   * is, and comes back as the hunter moves away. All changes glide.
   */
  setDread(intensity: number): void {
    this.dread = Math.min(1, Math.max(0, intensity));
  }

  /** 0..1: how strongly the heartbeat is throbbing right now (1 on a beat, fading within ~0.25 s). */
  beatPulse(): number {
    const ctx = this.audio;
    if (!ctx || ctx.state !== "running") return 0;
    const now = ctx.currentTime;
    let last = -Infinity;
    for (const t of this.beatTimes) if (t <= now && t > last) last = t;
    if (last === -Infinity) return 0;
    const dt = now - last;
    return dt < 0.04 ? dt / 0.04 : Math.exp(-(dt - 0.04) / 0.11);
  }

  /** We're downed (or being carried): intense music until we're up, caged or out. */
  setDowned(on: boolean): void {
    this.downed = on;
  }

  /** Heartbeat / music state (tests and the debug snapshot). */
  dreadState(): { intensity: number; bpm: number; beatGain: number; music: number; beats: number; musicGain: number; chaseGain: number; downed: boolean; downedGain: number } {
    const h = heartbeat(this.downed ? 1 : this.dread);
    return { intensity: this.dread, bpm: h.bpm, beatGain: h.gain, music: h.music, beats: this.beatCount, musicGain: this.music?.gain.gain.value ?? 0, chaseGain: this.chase?.gain.gain.value ?? 0, downed: this.downed, downedGain: this.downedLayer?.gain.gain.value ?? 0 };
  }

  update(dt: number): void {
    this.time += dt;
    this.updateDread();
    for (const b of this.bursts) {
      if (b.age >= b.life) continue;
      b.age += dt;
      const pos = b.points.geometry.attributes.position!.array as Float32Array;
      for (let i = 0; i < PARTICLES; i++) {
        b.vel[i * 3 + 1]! -= b.gravity * dt;
        pos[i * 3]! += b.vel[i * 3]! * dt;
        pos[i * 3 + 1]! += b.vel[i * 3 + 1]! * dt;
        pos[i * 3 + 2]! += b.vel[i * 3 + 2]! * dt;
      }
      b.points.geometry.attributes.position!.needsUpdate = true;
      (b.points.material as THREE.PointsMaterial).opacity = Math.max(0, 1 - b.age / b.life);
      if (b.age >= b.life) b.points.visible = false;
    }
    this.updatePuddles(dt);
    if (!this.running) return;
    const rnd = () => ((Math.sin(this.time * 12.9898 + this.emitted) * 43758.5453) % 1 + 1) % 1;
    // Ambience: insects, wind in gusts (hushed indoors), a distant animal now and then, creaks indoors.
    if (this.time > this.cricketAt) {
      this.cricketAt = this.time + 2.5 + rnd() * 5;
      this.cricket();
    }
    if (this.wind && this.audio) {
      const gust = 0.5 + 0.5 * Math.sin(this.time * 0.37) * Math.sin(this.time * 0.11 + 1.7);
      this.wind.gain.gain.setTargetAtTime((this.indoors ? 0.012 : 0.03) + gust * (this.indoors ? 0.01 : 0.04), this.audio.currentTime, 0.4);
    }
    if (this.time > this.animalAt) {
      this.animalAt = this.time + 18 + rnd() * 35;
      const a = rnd() * Math.PI * 2, d = 70 + rnd() * 50;
      const x = this.listener.x + Math.cos(a) * d, z = this.listener.z + Math.sin(a) * d;
      const pick = rnd();
      if (pick < 0.45) this.owl(x, z);
      else if (pick < 0.75) this.dog(x, z);
      else this.cow(x, z);
    }
    if (this.indoors && this.time > this.creakAt) {
      this.creakAt = this.time + 6 + rnd() * 12;
      this.ambience();
      this.playTone(0.03, 180 + rnd() * 120, 150, 0.6, "sawtooth");
    }
  }

  // ------------------------------------------------------------------ props

  /** Wet patches shrink away over PUDDLE_SECONDS. No allocations. */
  private updatePuddles(dt: number): void {
    let live = 0;
    let dirty = false;
    for (let i = 0; i < PUDDLES; i++) {
      if (this.puddleAge[i]! >= PUDDLE_SECONDS) continue;
      this.puddleAge[i]! += dt;
      const k = Math.max(0, 1 - this.puddleAge[i]! / PUDDLE_SECONDS);
      const r = this.puddleSize[i]! * (0.4 + 0.6 * k);
      this.ps.set(k > 0 ? r : 0, k > 0 ? r : 0, 1);
      this.puddles.setMatrixAt(i, this.pm.compose(this.pp.set(this.puddlePos[i * 3]!, this.puddlePos[i * 3 + 1]! + 0.015, this.puddlePos[i * 3 + 2]!), this.pq, this.ps));
      dirty = true;
      if (k > 0) live++;
    }
    if (dirty) this.puddles.instanceMatrix.needsUpdate = true;
    this.puddles.visible = live > 0;
  }

  /** A wet patch on the ground at (x, y, z), `size` metres across. */
  wetPatch(x: number, y: number, z: number, size: number): void {
    const i = this.nextPuddle;
    this.nextPuddle = (i + 1) % PUDDLES;
    this.puddlePos[i * 3] = x;
    this.puddlePos[i * 3 + 1] = y;
    this.puddlePos[i * 3 + 2] = z;
    this.puddleSize[i] = size;
    this.puddleAge[i] = 0;
  }

  /** Wet patches currently on the ground (tests). */
  get wetPatches(): number {
    let n = 0;
    for (let i = 0; i < PUDDLES; i++) if (this.puddleAge[i]! < PUDDLE_SECONDS) n++;
    return n;
  }

  /** A watering can tipping over: a splash and a spreading puddle. */
  spill(x: number, y: number, z: number): void {
    this.propSounds.spill++;
    this.emit("water", x, y + 0.15, z, 1.4, 1.3, 0.6, 7, 0.06);
    this.wetPatch(x, y, z, 1.1);
    this.wetPatch(x + 0.35, y, z - 0.2, 0.7);
    const v = this.at(x, y, z, 0.2);
    this.playNoise(v * 0.3, 2200, 500, 0.45);
  }

  /** A prop hitting the ground or being struck: the sound of what it is made of. `strength` 0..1. */
  propImpact(x: number, y: number, z: number, material: PropMaterial, strength = 1): void {
    this.propSounds.impact++;
    const v = this.at(x, y, z, 0.18) * Math.min(1, Math.max(0.2, strength));
    switch (material) {
      case "metal":
        // Clang: a few inharmonic partials ringing out.
        this.playNoise(v * 0.3, 3000, 1200, 0.06);
        for (const [f, g] of [[310, 0.22], [845, 0.12], [1390, 0.07]] as const) this.playTone(v * g, f, f * 0.99, 0.55, "sine");
        break;
      case "hollow":
        // Empty can: a ringing, boomy bonk.
        this.playNoise(v * 0.25, 1400, 500, 0.08);
        for (const [f, g] of [[220, 0.26], [530, 0.14], [1010, 0.05]] as const) this.playTone(v * g, f, f * 0.97, 0.9, "sine");
        break;
      case "hay":
        this.emit("straw", x, y + 0.2, z, 1.2, 1.1, 0.6, 4, 0.06);
        this.playNoise(v * 0.4, 900, 250, 0.3);
        break;
      case "cloth":
        this.playNoise(v * 0.3, 500, 150, 0.2);
        break;
      case "ceramic":
        this.playNoise(v * 0.25, 2400, 1600, 0.05);
        this.playTone(v * 0.12, 1850, 1800, 0.25, "sine");
        break;
      case "rubber":
        this.playNoise(v * 0.35, 300, 90, 0.2);
        this.playTone(v * 0.4, 75, 45, 0.25, "sine");
        break;
      default:
        // Wood: a hollow knock.
        this.emit("dust", x, y + 0.1, z, 1.0, 0.9, 0.45, 5, 0.05);
        this.playNoise(v * 0.45, 700, 220, 0.16);
        this.playTone(v * 0.35, 150, 85, 0.16, "triangle");
    }
  }

  /** One grain of rolling noise (called a few times a second while something rolls). `speed` in m/s. */
  propRoll(x: number, y: number, z: number, material: PropMaterial, speed: number): void {
    this.propSounds.roll++;
    const v = this.at(x, y, z, 0.25) * Math.min(1, speed / 4);
    if (material === "metal" || material === "hollow") {
      this.playNoise(v * 0.12, 900, 600, 0.22);
      this.playTone(v * 0.05, 260, 250, 0.22, "sine");
    } else if (material === "hay") this.playNoise(v * 0.12, 700, 400, 0.25);
    else this.playNoise(v * 0.14, 260, 180, 0.24);
  }

  /** A wheelbarrow's dry wheel. */
  squeak(x: number, y: number, z: number): void {
    this.propSounds.squeak++;
    const v = this.at(x, y, z, 0.2);
    this.playTone(v * 0.06, 1150, 1450, 0.12, "square");
    this.playNoise(v * 0.05, 300, 200, 0.12);
  }

  /** A toolbox lid and its contents rattling. */
  rattle(x: number, y: number, z: number, strength = 1): void {
    this.propSounds.rattle++;
    const v = this.at(x, y, z, 0.25) * Math.min(1, strength);
    for (let k = 0; k < 3; k++) this.playNoise(v * 0.14, 3600 - k * 400, 2600, 0.035, k * 0.045);
  }

  /** A rocker settling: one creak of old wood. */
  creak(x: number, y: number, z: number, strength = 1): void {
    this.propSounds.creak++;
    const v = this.at(x, y, z, 0.3) * Math.min(1, strength);
    this.playTone(v * 0.035, 210, 260, 0.3, "sawtooth");
  }

  /** A clock tick (or tock). */
  tick(x: number, y: number, z: number, tock: boolean): void {
    this.propSounds.tick++;
    const v = this.at(x, y, z, 0.5);
    this.nextBus = "amb";
    this.playNoise(v * 0.12, tock ? 1800 : 2600, tock ? 1500 : 2200, 0.025);
  }

  /** Birds bursting out of a birdhouse: a dark flutter rising away, chirps and wingbeats. */
  birds(x: number, y: number, z: number): void {
    this.propSounds.birds++;
    this.flocks++;
    this.emit("birds", x, y + 0.2, z, 2.4, 2.8, 1.8, -1.5, 0.16);
    const v = this.at(x, y, z, 0.08);
    for (let k = 0; k < 5; k++) this.playTone(v * 0.08, 2600 + k * 230, 3700 - k * 120, 0.09, "sine", k * 0.11);
    for (let k = 0; k < 4; k++) this.playNoise(v * 0.18, 500, 350, 0.08, k * 0.07);
  }

  /** A small cupboard's doors swinging open or banging shut. */
  cupboard(x: number, y: number, z: number, open: boolean): void {
    this.propSounds.cupboard++;
    const v = this.at(x, y, z, 0.2);
    this.playNoise(v * 0.12, open ? 700 : 1100, open ? 1600 : 400, 0.25);
    if (!open) this.playTone(v * 0.25, 160, 90, 0.1, "triangle", 0.18);
  }

  // ------------------------------------------------------------------ ambience and gameplay sounds

  private owl(x: number, z: number): void {
    const v = this.at(x, 2, z, 0.012) * 0.12;
    this.ambience();
    this.playTone(v, 420, 380, 0.35, "sine");
    this.at(x, 2, z, 0.012);
    this.ambience();
    this.playTone(v * 0.8, 400, 360, 0.5, "sine", 0.45);
  }

  private dog(x: number, z: number): void {
    for (let k = 0; k < 3; k++) {
      const v = this.at(x, 1, z, 0.012) * 0.16;
      this.ambience();
      this.playNoise(v, 900, 500, 0.12, k * 0.32);
    }
  }

  private cow(x: number, z: number): void {
    const v = this.at(x, 1, z, 0.012) * 0.14;
    this.ambience();
    this.playTone(v, 150, 120, 1.4, "sawtooth");
  }

  /** A footstep (grass, dirt, wooden floor, stone). `loud` for a sprint or the hunter's heavy boots. */
  footstep(x: number, y: number, z: number, surface: "grass" | "wood" | "stone", loud = false): void {
    // A soft, low "dub": a body thump that drops in pitch, with a muffled scuff of the surface
    // under it. Slightly different every step (pitch, level), so walking never sounds looped.
    const v = this.at(x, y, z, 0.35) * (loud ? 0.42 : 0.3);
    const vary = 0.92 + 0.16 * this.rand();
    const pitch = (surface === "wood" ? 1.15 : surface === "stone" ? 1.05 : 0.95) * (loud ? 0.9 : 1) * vary;
    this.thump(v * (0.9 + 0.2 * this.rand()), 125 * pitch, 62 * pitch, loud ? 0.2 : 0.16);
    const [cut, scuff, len] = surface === "wood" ? [900, 0.18, 0.09] : surface === "stone" ? [1400, 0.16, 0.07] : [650, 0.22, 0.11];
    this.at(x, y, z, 0.35);
    this.muffled(v * scuff, cut * vary, len);
  }

  private footSeed = 7;
  /** 0..1, a cheap deterministic generator for small per-step variations. */
  private rand(): number {
    this.footSeed = (this.footSeed * 16807) % 2147483647;
    return this.footSeed / 2147483647;
  }

  /** A rounded low thump (triangle: its harmonics keep it audible on laptop speakers). */
  private thump(gain: number, f0: number, f1: number, seconds: number): void {
    const ctx = this.audio;
    if (!ctx || !this.master || ctx.state !== "running" || gain < 0.003) { this.nextBus = "fx"; return; }
    const t0 = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(f1, t0 + seconds * 0.6);
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 420;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.008); // soft attack: no click
    g.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
    osc.connect(lp).connect(g);
    if (!this.route(osc, g)) return;
    osc.start(t0);
    osc.stop(t0 + seconds + 0.02);
  }

  /** Low-passed noise with a soft attack (a muffled scuff). */
  private muffled(gain: number, cutoff: number, seconds: number): void {
    const ctx = this.audio;
    if (!ctx || !this.noise || !this.master || ctx.state !== "running" || gain < 0.003) { this.nextBus = "fx"; return; }
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
    src.connect(lp).connect(g);
    if (!this.route(src, g)) return;
    src.start(t0);
    src.stop(t0 + seconds + 0.02);
  }

  /** Becoming a prop, or returning to normal: a soft whoosh and pop. */
  transformPop(x: number, y: number, z: number): void {
    this.emit("dust", x, y + 0.3, z, 0.9, 1.0, 0.4, 3, 0.06);
    const v = this.at(x, y, z, 0.2);
    this.playNoise(v * 0.2, 1500, 400, 0.2);
    this.at(x, y, z, 0.2);
    this.playTone(v * 0.15, 300, 600, 0.1, "sine", 0.12);
  }

  /** The cage shutting on a captured survivor. */
  captureClank(x: number, y: number, z: number): void {
    for (let k = 0; k < 2; k++) {
      const v = this.at(x, y, z, 0.06);
      this.playTone(v * 0.35, 900 - k * 200, 700, 0.35, "square", k * 0.12);
    }
  }

  /** The cage lock opening (a rescue). */
  rescueUnlock(x: number, y: number, z: number): void {
    const v = this.at(x, y, z, 0.06);
    this.playNoise(v * 0.4, 3000, 2000, 0.05);
    this.at(x, y, z, 0.06);
    this.playTone(v * 0.25, 600, 900, 0.25, "triangle", 0.08);
  }

  /** The escape gate swinging open (heard across the farm). */
  gateCreak(x: number, y: number, z: number): void {
    const v = this.at(x, y, z, 0.03);
    this.playTone(v * 0.25, 240, 130, 1.6, "sawtooth");
    this.at(x, y, z, 0.03);
    this.playNoise(v * 0.2, 400, 200, 1.2);
  }

  /** Milestone 8: a skill check starts (only the survivor doing it hears this): a sharp double tick. */
  skillCheckStart(): void {
    this.nextPan = 0;
    this.playTone(0.22, 1400, 1400, 0.05, "square");
    this.nextPan = 0;
    this.playTone(0.22, 1800, 1800, 0.05, "square", 0.09);
  }

  /** Skill check result for the survivor doing it: a bright click, or a dull buzz. */
  skillCheckResult(ok: boolean): void {
    this.nextPan = 0;
    if (ok) this.playTone(0.2, 880, 1320, 0.12, "triangle");
    else this.playTone(0.25, 180, 120, 0.3, "sawtooth");
  }

  /** A machine bangs after a failed skill check: a loud backfire and a metal clatter, heard far (it's meant to be). */
  machineBang(x: number, y: number, z: number): void {
    this.emit("dust", x, y + 0.6, z, 1.6, 2.2, 0.9, 4, 0.09);
    this.emit("spark", x, y + 0.5, z, 2.4, 2.8, 0.6, 8);
    const v = this.at(x, y, z, 0.025);
    this.playNoise(v * 0.9, 900, 120, 0.45);
    this.at(x, y, z, 0.025);
    this.playTone(v * 0.35, 220, 70, 0.4, "square");
    this.at(x, y, z, 0.025);
    this.playNoise(v * 0.35, 4200, 2500, 0.25, 0.12);
  }

  /** A prop landing on the hunter's head: a hollow bonk, then a ringing (the stun). */
  headBonk(x: number, y: number, z: number, stun = true): void {
    this.emit("dust", x, y, z, 1.2, 1.4, 0.6, stun ? 3 : 1, 0.07);
    const v = this.at(x, y, z, 0.05);
    this.playTone(v * 0.6, 420, 160, 0.22, "triangle");
    this.at(x, y, z, 0.05);
    this.playNoise(v * 0.5, 700, 250, 0.15);
    if (!stun) return;
    // Stunned: a ring of "seeing stars" chimes.
    for (let k = 0; k < 3; k++) {
      this.at(x, y, z, 0.05);
      this.playTone(v * 0.12, 2600 + k * 300, 2500 + k * 300, 0.5, "sine", 0.2 + k * 0.18);
    }
  }

  /** Someone escaped through a door: a whoosh past the gate. */
  escapeWhoosh(x: number, y: number, z: number): void {
    const v = this.at(x, y, z, 0.04);
    this.playNoise(v * 0.35, 500, 2200, 0.5);
  }

  /** Sounds playing right now (tests). */
  get voiceCount(): number {
    return this.voices;
  }

  /** Small sparks and a quiet rattle at an objective someone is working on (everyone sees and hears it). */
  work(x: number, y: number, z: number): void {
    this.emit("spark", x, y, z, 0.8, 1.6, BURST_SECONDS, 6);
    this.playNoise(this.volumeAt(x, y, z) * 0.18, 2500, 1200, 0.12);
  }

  /** A short chime for round events (objective done, gate open, rescue). */
  chime(up = true): void {
    this.nextPan = 0;
    this.playTone(0.25, up ? 520 : 330, up ? 880 : 220, 0.35);
  }

  /** Whoosh of a club swing at a world position. */
  swing(x: number, y: number, z: number): void {
    this.playNoise(this.volumeAt(x, y, z) * 0.35, 900, 2400, 0.22);
  }

  /** Dull thump of a blow landing. */
  private thud(x: number, y: number, z: number): void {
    const v = this.volumeAt(x, y, z);
    this.playNoise(v * 0.6, 600, 200, 0.18);
    this.playTone(v * 0.5, 110, 55, 0.2);
  }

  /** You were hit (local player only). */
  hurt(): void {
    this.nextPan = 0;
    this.playTone(0.35, 300, 120, 0.25);
  }

  // ------------------------------------------------------------------ abilities

  /** Prop Scan: a sonar ping from the hunter. */
  scanPing(x: number, y: number, z: number): void {
    const v = this.volumeAt(x, y, z);
    this.playTone(v * 0.22, 1300, 700, 0.5, "sine");
    this.playTone(v * 0.08, 1300, 700, 0.5, "sine", 0.28);
  }

  /** Ground Slam wind-up: a rising groan. */
  slamWindup(x: number, y: number, z: number): void {
    const v = this.volumeAt(x, y, z);
    this.playTone(v * 0.25, 60, 140, 0.6, "sawtooth");
  }

  /** Ground Slam impact: a heavy thump and a ring of dust. */
  slamImpact(x: number, y: number, z: number): void {
    this.emit("ring", x, y + 0.1, z, 5.5, 1.2, 0.7, 4, 0.11);
    this.emit("dust", x, y + 0.1, z, 2.5, 2.8, 0.8, 5, 0.09);
    const v = this.volumeAt(x, y, z);
    this.playNoise(v * 0.9, 400, 60, 0.5);
    this.playTone(v * 0.8, 70, 30, 0.5);
  }

  /** Burst: a puff at the prop's base and a short whoosh. */
  burst(x: number, y: number, z: number): void {
    this.emit("dust", x, y + 0.05, z, 1.4, 0.6, 0.45, 3, 0.06);
    this.playNoise(this.volumeAt(x, y, z) * 0.25, 600, 3000, 0.18);
  }

  /** You placed a decoy (heard by you only). */
  decoyPlaced(): void {
    this.nextPan = 0;
    this.playTone(0.2, 240, 160, 0.12, "triangle");
    this.playNoise(0.12, 800, 400, 0.08);
  }

  /** A decoy crumbles (the hunter found it). */
  /** A few sparks circling a stunned hunter's head. */
  stars(x: number, y: number, z: number): void {
    this.emit("spark", x, y, z, 0.9, 0.3, 0.45, 0, 0.06);
  }

  decoyCrumble(x: number, y: number, z: number): void {
    this.emit("dust", x, y + 0.3, z, 1.2, 1.4, 0.6, 5, 0.09);
  }

  // ------------------------------------------------------------------ environment

  door(x: number, y: number, z: number, open: boolean): void {
    const v = this.volumeAt(x, y, z);
    this.playNoise(v * 0.18, open ? 500 : 900, open ? 1400 : 300, 0.35);
    if (!open) this.playTone(v * 0.35, 120, 70, 0.12, "triangle", 0.25);
  }

  switchClick(x: number, y: number, z: number): void {
    const v = this.volumeAt(x, y, z);
    this.playNoise(v * 0.3, 3500, 2500, 0.03);
    this.playTone(v * 0.15, 90, 50, 0.15, "square", 0.02);
  }

  /** The farm bell: three strikes of a few inharmonic partials. */
  bell(x: number, y: number, z: number): void {
    const v = this.volumeAt(x, y, z, 0.05);
    for (let k = 0; k < 3; k++) {
      for (const [f, g] of [[520, 0.3], [1240, 0.12], [1870, 0.06]] as const) this.playTone(v * g, f, f * 0.995, 1.6, "sine", k * 0.9);
    }
  }

  /** Tractor engine sputter (called repeatedly while it runs). */
  tractorChug(x: number, y: number, z: number): void {
    this.emit("smoke", x, y, z, 0.25, 1.2, 1.2, -0.3, 0.12);
    const v = this.volumeAt(x, y, z, 0.08);
    this.playTone(v * 0.35, 46, 38, 0.28, "sawtooth");
    this.playNoise(v * 0.25, 300, 120, 0.25);
  }

  /** A crate stack toppling. */
  crash(x: number, y: number, z: number): void {
    const v = this.volumeAt(x, y, z, 0.08);
    this.emit("dust", x, y, z, 1.8, 1.4, 0.7, 5, 0.09);
    for (let k = 0; k < 4; k++) {
      this.playNoise(v * (0.6 - k * 0.1), 700, 180, 0.15, k * 0.13);
      this.playTone(v * 0.3, 140 - k * 15, 60, 0.12, "triangle", k * 0.13);
    }
  }

  /** Distant thunder: a long low rumble, 0.6–1.8 s after the flash. */
  thunder(seed: number): void {
    const delay = 0.6 + (seed % 1000) / 1000 * 1.2;
    // From the direction of the flash (same angle LightView uses), far away.
    const a = ((seed % 360) * Math.PI) / 180;
    this.at(this.listener.x + Math.cos(a) * 60, 40, this.listener.z + Math.sin(a) * 60, 0);
    this.ambience();
    this.playNoise(0.35, 140, 40, 3.2, delay);
    this.at(this.listener.x + Math.cos(a) * 60, 40, this.listener.z + Math.sin(a) * 60, 0);
    this.ambience();
    this.playNoise(0.2, 300, 60, 1.2, delay + 0.1);
  }

  /**
   * Low machinery hum at up to two points (finished generator / auger),
   * attenuated with distance; pass null to silence a slot.
   */
  setHum(slot: number, at: { x: number; y: number; z: number } | null): void {
    const ctx = this.audio;
    if (!ctx || !this.master || ctx.state !== "running") return;
    let h = this.hums[slot];
    if (!at) {
      if (h) h.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.2);
      return;
    }
    if (!h) {
      const osc = ctx.createOscillator();
      osc.type = "sawtooth";
      osc.frequency.value = 55 + slot * 7;
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 180;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(filter).connect(gain).connect(this.ambBus ?? this.master);
      osc.start();
      this.hums[slot] = h = { osc, gain };
    }
    const d = Math.hypot(at.x - this.listener.x, at.y - this.listener.y, at.z - this.listener.z);
    h.gain.gain.setTargetAtTime(d > 25 ? 0 : 0.05 * (1 - d / 25), ctx.currentTime, 0.2);
  }

  /**
   * The tractor's diesel while someone drives it: a low sawtooth chug whose pitch and
   * putter rate rise with speed, heard across much of the farm (null: engine off).
   */
  setEngine(at: { x: number; y: number; z: number } | null, speed: number): void {
    const ctx = this.audio;
    if (!ctx || !this.master || ctx.state !== "running") return;
    let e = this.engine;
    if (!at) {
      if (e) e.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.25);
      return;
    }
    if (!e) {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 420;
      const putter = ctx.createGain();
      putter.gain.value = 0.55;
      const chug = ctx.createOscillator();
      chug.frequency.value = 9;
      const depth = ctx.createGain();
      depth.gain.value = 0.45;
      chug.connect(depth).connect(putter.gain);
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const oscs = (["sawtooth", "square"] as const).map((type, i) => {
        const o = ctx.createOscillator();
        o.type = type;
        o.frequency.value = i === 0 ? 38 : 76;
        o.detune.value = i * 7;
        o.connect(filter);
        o.start();
        return o;
      });
      filter.connect(putter).connect(gain).connect(this.ambBus ?? this.master);
      chug.start();
      this.engine = e = { oscs, gain, chug };
    }
    const k = Math.min(1, speed / 8.5);
    e.oscs[0]!.frequency.setTargetAtTime(38 + 22 * k, ctx.currentTime, 0.15);
    e.oscs[1]!.frequency.setTargetAtTime(76 + 44 * k, ctx.currentTime, 0.15);
    e.chug.frequency.setTargetAtTime(9 + 13 * k, ctx.currentTime, 0.15);
    const d = Math.hypot(at.x - this.listener.x, at.y - this.listener.y, at.z - this.listener.z);
    e.gain.gain.setTargetAtTime(d > 60 ? 0 : 0.16 * Math.pow(1 - d / 60, 1.6), ctx.currentTime, 0.15);
  }

  private startMusic(): void {
    const ctx = this.audio!;
    // A dark, slowly breathing chord (A minor, low): oscillators through a lowpass whose cutoff drifts.
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 520;
    filter.Q.value = 0.7;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.gain.setTargetAtTime(Effects.MUSIC_LEVEL, ctx.currentTime, 3);
    const oscs = [110, 130.81, 164.81, 220.5].map((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 3 ? "sine" : "triangle";
      o.frequency.value = f;
      o.detune.value = (i - 1.5) * 4;
      o.connect(filter);
      o.start();
      return o;
    });
    filter.connect(gain).connect(this.ambBus ?? this.master!);
    this.music = { gain, filter, oscs };
    // Downed layer: a dissonant low cluster (A, B flat, E flat) and a high shrill note, all
    // pulsing at a racing tremolo. Silent until we're downed.
    const dGain = ctx.createGain();
    dGain.gain.value = 0;
    const tremolo = ctx.createGain();
    tremolo.gain.value = 0.6;
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 7;
    const lfoDepth = ctx.createGain();
    lfoDepth.gain.value = 0.4;
    lfo.connect(lfoDepth).connect(tremolo.gain);
    const dFilter = ctx.createBiquadFilter();
    dFilter.type = "lowpass";
    dFilter.frequency.value = 1400;
    const dOscs = [55, 58.27, 77.78, 116.54, 932.33].map((f, i) => {
      const o = ctx.createOscillator();
      o.type = i === 4 ? "sine" : "sawtooth";
      o.frequency.value = f;
      o.detune.value = (i % 2 ? 1 : -1) * 6;
      if (i === 4) {
        const g = ctx.createGain();
        g.gain.value = 0.25;
        o.connect(g).connect(dFilter);
      } else {
        o.connect(dFilter);
      }
      o.start();
      return o;
    });
    lfo.start();
    dFilter.connect(tremolo).connect(dGain).connect(this.ambBus ?? this.master!);
    this.downedLayer = { gain: dGain, oscs: [...dOscs, lfo] };
    // Chase layer: a low sawtooth pair throbbing at twice the heartbeat (the filter opens as the
    // hunter closes in), and over it, close up, a shrill tremolo minor second. Silent at rest.
    const cGain = ctx.createGain();
    cGain.gain.value = 0;
    const cFilter = ctx.createBiquadFilter();
    cFilter.type = "lowpass";
    cFilter.frequency.value = 200;
    cFilter.Q.value = 4;
    const throb = ctx.createGain();
    throb.gain.value = 0.5;
    const cLfo = ctx.createOscillator();
    cLfo.frequency.value = 2;
    const cDepth = ctx.createGain();
    cDepth.gain.value = 0.5;
    cLfo.connect(cDepth).connect(throb.gain);
    const bass = [41.2, 43.65, 82.4].map((f) => {
      const o = ctx.createOscillator();
      o.type = "sawtooth";
      o.frequency.value = f;
      o.connect(cFilter);
      o.start();
      return o;
    });
    const high = ctx.createGain();
    high.gain.value = 0;
    const hTrem = ctx.createGain();
    hTrem.gain.value = 0.5;
    const hLfo = ctx.createOscillator();
    hLfo.frequency.value = 11;
    const hDepth = ctx.createGain();
    hDepth.gain.value = 0.5;
    hLfo.connect(hDepth).connect(hTrem.gain);
    const strings = [587.33, 622.25].map((f) => {
      const o = ctx.createOscillator();
      o.type = "triangle";
      o.frequency.value = f;
      o.connect(hTrem);
      o.start();
      return o;
    });
    cLfo.start();
    hLfo.start();
    cFilter.connect(throb).connect(cGain);
    hTrem.connect(high).connect(cGain);
    cGain.connect(this.ambBus ?? this.master!);
    this.chase = { gain: cGain, filter: cFilter, lfo: cLfo, high, oscs: [...bass, ...strings, cLfo, hLfo] };
    this.beatBus = ctx.createGain();
    this.beatBus.gain.value = 1;
    this.beatBus.connect(this.ambBus ?? this.master!);
  }

  /** Music level, filter drift and heartbeat scheduling (look-ahead on the audio clock). */
  private updateDread(): void {
    const ctx = this.audio;
    if (!ctx || !this.music || ctx.state !== "running") return;
    const h = heartbeat(this.downed ? 1 : this.dread);
    const now = ctx.currentTime;
    this.music.gain.gain.setTargetAtTime(Effects.MUSIC_LEVEL * h.music, now, 0.8);
    this.updateDownedLayer(now);
    this.updateChase(now, h.bpm);
    // The pad darkens as the dread grows (and drifts gently on its own).
    const drift = 60 * Math.sin(this.time * 0.13);
    this.music.filter.frequency.setTargetAtTime(520 - 260 * this.dread + drift, now, 1.2);
    if (h.bpm <= 0) { this.nextBeat = 0; return; }
    const period = 60 / h.bpm;
    if (this.nextBeat < now) this.nextBeat = now + 0.05;
    while (this.nextBeat < now + 0.15) {
      // "Lub-dub": a deep thump and a softer one, slightly varied so it never sounds looped.
      const r = () => ((this.beatSeed = (this.beatSeed * 16807) % 2147483647) / 2147483647);
      const g = h.gain * (0.9 + 0.2 * r());
      this.beat(this.nextBeat, g, 52 * (0.97 + 0.06 * r()));
      this.beat(this.nextBeat + Math.min(0.2, period * 0.32), g * 0.6, 46 * (0.97 + 0.06 * r()));
      this.beatCount++;
      this.beatTimes[this.beatSlot] = this.nextBeat;
      this.beatSlot = (this.beatSlot + 1) % this.beatTimes.length;
      this.nextBeat += period;
    }
  }

  /** The chase layer follows the dread (silent while downed: the downed drone takes over). */
  private updateChase(now: number, bpm: number): void {
    const c = this.chase;
    if (!c) return;
    const i = this.downed ? 0 : this.dread;
    c.gain.gain.setTargetAtTime(Effects.CHASE_LEVEL * Math.pow(i, 1.3), now, 0.5);
    c.filter.frequency.setTargetAtTime(180 + 1100 * i, now, 0.6);
    c.high.gain.setTargetAtTime(i > 0.5 ? 0.35 * ((i - 0.5) / 0.5) : 0, now, 0.6);
    if (bpm > 0) c.lfo.frequency.setTargetAtTime((bpm / 60) * 2, now, 0.3);
  }

  /** Fades the downed drone in quickly and out slowly. */
  private updateDownedLayer(now: number): void {
    if (!this.downedLayer) return;
    this.downedLayer.gain.gain.setTargetAtTime(this.downed ? Effects.DOWNED_LEVEL : 0, now, this.downed ? 0.4 : 1.2);
  }

  private beat(t0: number, gain: number, freq: number): void {
    const ctx = this.audio!;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(freq * 1.6, t0);
    osc.frequency.exponentialRampToValueAtTime(freq, t0 + 0.06);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
    osc.connect(g).connect(this.beatBus!);
    osc.start(t0);
    osc.stop(t0 + 0.22);
  }

  private startWind(): void {
    const ctx = this.audio!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 380;
    const gain = ctx.createGain();
    gain.gain.value = 0.035;
    src.connect(filter).connect(gain).connect(this.ambBus ?? this.master!);
    src.start();
    this.wind = { src, gain };
  }

  private cricket(): void {
    const pan = Math.sin(this.time * 3.1) * 0.7;
    for (let k = 0; k < 3; k++) {
      this.nextPan = pan;
      this.ambience();
      this.playTone(this.indoors ? 0.006 : 0.015, 4200, 4100, 0.05, "sine", k * 0.09);
    }
  }

  /** The next sound goes to the ambience bus. */
  private ambience(): void {
    this.nextBus = "amb";
  }

  private get running(): boolean {
    return !!this.audio && this.audio.state === "running";
  }

  /**
   * Distance attenuation from the listener (`falloff` per metre), and sets the
   * stereo pan of the next sound from where it is relative to the camera.
   */
  private volumeAt(x: number, y: number, z: number, falloff = 0.15): number {
    return this.at(x, y, z, falloff);
  }

  private at(x: number, y: number, z: number, falloff: number): number {
    const dx = x - this.listener.x, dz = z - this.listener.z;
    const d = Math.hypot(dx, y - this.listener.y, dz);
    const h = Math.hypot(dx, dz);
    this.nextPan = h > 0.5 ? Math.max(-1, Math.min(1, (dx * this.right.x + dz * this.right.z) / h)) * 0.75 : 0;
    return 1 / (1 + d * falloff);
  }

  /** Where a new sound goes: through a stereo panner (if off-centre) into its bus. Null when too many are playing. */
  private route(source: AudioScheduledSourceNode, last: AudioNode): boolean {
    const ctx = this.audio!;
    const bus = this.nextBus === "amb" ? this.ambBus : this.fxBus;
    const pan = this.nextPan;
    this.nextBus = "fx";
    if (this.voices >= MAX_VOICES) return false;
    let out: AudioNode = last;
    if (pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      out = out.connect(p);
    }
    out.connect(bus ?? this.master!);
    this.voices++;
    source.onended = () => { this.voices--; };
    return true;
  }

  private playNoise(gain: number, f0: number, f1: number, seconds: number, delay = 0): void {
    const ctx = this.audio;
    if (!ctx || !this.noise || !this.master || ctx.state !== "running" || gain < 0.003) { this.nextBus = "fx"; return; }
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.setValueAtTime(f0, t0);
    filter.frequency.exponentialRampToValueAtTime(f1, t0 + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
    src.connect(filter).connect(g);
    if (!this.route(src, g)) return;
    src.start(t0);
    src.stop(t0 + seconds);
  }

  private playTone(gain: number, f0: number, f1: number, seconds: number, type: OscillatorType = "sine", delay = 0): void {
    const ctx = this.audio;
    if (!ctx || !this.master || ctx.state !== "running" || gain < 0.003) { this.nextBus = "fx"; return; }
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(f0, t0);
    osc.frequency.exponentialRampToValueAtTime(f1, t0 + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + seconds);
    osc.connect(g);
    if (!this.route(osc, g)) return;
    osc.start(t0);
    osc.stop(t0 + seconds);
  }

  /** Number of bursts currently playing (tests). */
  get active(): number {
    return this.bursts.filter((b) => b.age < b.life).length;
  }

  dispose(): void {
    this.puddles.removeFromParent();
    this.puddles.geometry.dispose();
    (this.puddles.material as THREE.Material).dispose();
    for (const b of this.bursts) {
      b.points.removeFromParent();
      b.points.geometry.dispose();
      (b.points.material as THREE.Material).dispose();
    }
    try {
      this.wind?.src.stop();
      this.music?.oscs.forEach((o) => o.stop());
      this.downedLayer?.oscs.forEach((o) => o.stop());
      this.chase?.oscs.forEach((o) => o.stop());
      this.engine?.oscs.forEach((o) => o.stop());
      this.engine?.chug.stop();
    } catch {
      /* already stopped */
    }
    void this.audio?.close().catch(() => {});
  }
}

/** Saved audio settings (master, ambience, effects, mute), with the defaults for anything unset. */
export interface AudioPrefs {
  master: number;
  ambient: number;
  effects: number;
  muted: boolean;
}

export function readAudioPrefs(): AudioPrefs {
  const out: AudioPrefs = { master: 0.8, ambient: 0.8, effects: 1, muted: false };
  try {
    const a = window.localStorage.getItem(AUDIO_KEY);
    if (a !== null) {
      const v = JSON.parse(a) as { master?: number; ambient?: number; effects?: number; muted?: boolean };
      const ok = (n: unknown, d: number) => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : d);
      out.master = ok(v.master, out.master);
      out.ambient = ok(v.ambient, out.ambient);
      out.effects = ok(v.effects, out.effects);
      out.muted = v.muted === true;
    } else {
      // Milestone 6 setting: "volume:muted".
      const v = window.localStorage.getItem(VOLUME_KEY);
      if (v !== null) {
        const [vol, muted] = v.split(":");
        const n = Number(vol);
        if (Number.isFinite(n)) out.master = Math.min(1, Math.max(0, n));
        out.muted = muted === "1";
      }
    }
  } catch {
    /* storage unavailable or corrupt: defaults */
  }
  return out;
}

/** Change saved audio settings while no game is running (the title screen); a session's Effects reads them when it starts. */
export function writeAudioPrefs(patch: Partial<AudioPrefs>): AudioPrefs {
  const next = { ...readAudioPrefs(), ...patch };
  try {
    window.localStorage.setItem(AUDIO_KEY, JSON.stringify(next));
  } catch {
    /* ignore */
  }
  return next;
}
