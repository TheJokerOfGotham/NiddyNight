import * as THREE from "three";
import { BALANCE, heartbeat, PROXIMITY, type PropMaterial } from "@niddynight/shared";
import { LOOP_SECONDS, SoundBank, type LoopName, type SoundName } from "./SoundBank.js";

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
/** Music lowpass cutoff when no hunter is near (wide open). */
const MUSIC_OPEN_HZ = 16000;
/** A looping recording, its gain, and the gain at which it plays at its level in `mix.ts`. */
interface Loop { src: AudioBufferSourceNode; gain: GainNode; unit: number }
/** Pooled wet patches (watering-can trail and spills): one instanced draw, oldest reused. */
const PUDDLES = 32;
const PUDDLE_SECONDS = 6;
/** Prop sound families, counted for tests. */
export type PropSoundKind = "impact" | "roll" | "squeak" | "rattle" | "creak" | "tick" | "birds" | "cupboard" | "spill";

/** How the round ended for this player. */
export type RoundOutcome = "win" | "lose";

/**
 * Particles and sound, everything allocated up front:
 *  - pooled particle bursts (dust where a swing lands, sparks at a worked
 *    station, smoke from the tractor, a dust ring from the slam, a puff for a
 *    burst), one draw call per active burst;
 *  - recorded sounds (`SoundBank`) through one master gain (volume slider /
 *    mute, remembered per browser): combat, abilities, doors, switches,
 *    devices, the background music, a quiet wind bed with crickets, distant
 *    thunder and a low machinery hum near finished generators. Volume falls
 *    off with distance from the camera. How loud each sound is at its source
 *    is in `mix.ts`; the gains here only say "nearer", "softer", "faster".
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
  private readonly bank = new SoundBank();
  private readonly listener = new THREE.Vector3();
  private _volume = 0.8;
  private _muted = false;
  /** Background loops, each started when its recording has loaded. */
  private readonly beds = new Map<LoopName, Loop>();
  private readonly hums: Array<Loop | null> = [null, null];
  private engine: Loop | null = null;
  private truckEngine: Loop | null = null;
  private time = 0;
  /** The music bed runs through this: it darkens as the hunter closes in. */
  private musicFilter: BiquadFilterNode | null = null;
  /** The hunter-proximity heartbeat layer. */
  private beatBus: GainNode | null = null;
  private dread = 0;
  /** Downed (our survivor): the heartbeat races and a tense drone plays over everything. */
  private downed = false;
  private waiting = true;
  /** The results screen's music: what this player should hear, and what is playing. */
  private result: RoundOutcome | null = null;
  private resultMusic: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private nextBeat = 0;
  private beatCount = 0;
  private beatSeed = 3;
  /** Audio-clock times of the last few scheduled heartbeats (the visual throb follows them). */
  private readonly beatTimes = [0, 0, 0, 0];
  private beatSlot = 0;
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
        // A limiter, so a pile-up of loud recordings doesn't clip. The trim undoes the node's built-in make-up gain.
        const limiter = this.audio.createDynamicsCompressor();
        limiter.threshold.value = -6;
        limiter.knee.value = 0;
        limiter.ratio.value = 20;
        limiter.attack.value = 0.002;
        limiter.release.value = 0.15;
        const trim = this.audio.createGain();
        trim.gain.value = 0.67;
        this.master.connect(limiter).connect(trim).connect(this.audio.destination);
        this.ambBus = this.audio.createGain();
        this.fxBus = this.audio.createGain();
        this.ambBus.connect(this.master);
        this.fxBus.connect(this.master);
        this.applyVolume();
        this.beatBus = this.audio.createGain();
        this.beatBus.connect(this.ambBus);
        this.bank.load(this.audio, (name) => this.startBed(name));
      } catch {
        return;
      }
    }
    void this.audio.resume().catch(() => {});
  }

  // ------------------------------------------------------------------ volume

  /** The volumes as they are now (MenuAudio follows them). */
  get prefs(): AudioPrefs {
    return { master: this._volume, ambient: this._ambient, effects: this._effects, muted: this._muted };
  }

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
      window.localStorage.setItem(AUDIO_KEY, JSON.stringify(this.prefs));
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

  /** Before the round the menu music plays on (MenuAudio): the music bed waits for the round. */
  setWaiting(on: boolean): void {
    this.waiting = on;
  }

  /** We're downed (or being carried): intense music until we're up, caged or out. */
  setDowned(on: boolean): void {
    this.downed = on;
  }

  /**
   * The results screen: the winning or losing music once, in place of the music bed. Null fades it
   * out (back to the lobby) and the bed returns. Called every frame; only a change does anything.
   */
  setResult(outcome: RoundOutcome | null): void {
    if (outcome !== this.result) {
      this.result = outcome;
      const old = this.resultMusic;
      this.resultMusic = null;
      if (old && this.audio) {
        old.gain.gain.setTargetAtTime(0, this.audio.currentTime, 0.25);
        old.src.stop(this.audio.currentTime + 1.5);
      }
    }
    const ctx = this.audio;
    if (!outcome || this.resultMusic || !ctx || !this.ambBus || ctx.state !== "running") return;
    const take = this.bank.pick(outcome, 0);
    if (!take) return; // not loaded yet
    // Not through play(): it must not be dropped when many sounds are playing, and it has to be fadeable.
    const src = ctx.createBufferSource();
    src.buffer = take.buffer;
    const gain = ctx.createGain();
    gain.gain.value = take.gain;
    src.connect(gain).connect(this.ambBus);
    src.start();
    this.resultMusic = { src, gain };
  }

  /** Results music state (tests). */
  resultState(): { outcome: RoundOutcome | null; started: boolean; musicGain: number } {
    return { outcome: this.result, started: this.resultMusic !== null, musicGain: this.bedGain("music") };
  }

  /** Heartbeat / music state (tests and the debug snapshot). */
  dreadState(): { intensity: number; bpm: number; beatGain: number; music: number; beats: number; musicGain: number; chaseGain: number; downed: boolean; downedGain: number } {
    const h = heartbeat(this.downed ? 1 : this.dread);
    return { intensity: this.dread, bpm: h.bpm, beatGain: h.gain, music: h.music, beats: this.beatCount, musicGain: this.bedGain("music"), chaseGain: this.bedGain("chase"), downed: this.downed, downedGain: this.bedGain("downed") };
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
    const gust = 0.5 + 0.5 * Math.sin(this.time * 0.37) * Math.sin(this.time * 0.11 + 1.7);
    this.setBed("wind", (this.indoors ? 0.18 : 0.43) + gust * (this.indoors ? 0.14 : 0.57), 0.4);
    this.setBed("crickets", this.indoors ? 0.35 : 1, 0.6);
    if (this.time > this.animalAt) {
      this.animalAt = this.time + 18 + rnd() * 35;
      const a = rnd() * Math.PI * 2, d = 70 + rnd() * 50;
      const x = this.listener.x + Math.cos(a) * d, z = this.listener.z + Math.sin(a) * d;
      const pick = rnd();
      this.animal(pick < 0.45 ? "owl" : pick < 0.75 ? "dog" : "cow", x, z);
    }
    if (this.indoors && this.time > this.creakAt) {
      this.creakAt = this.time + 6 + rnd() * 12;
      this.ambience();
      this.play("creak", 0.25, { rate: 0.8 + rnd() * 0.3 });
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
    this.play("splash", v);
  }

  /** A prop hitting the ground or being struck: the sound of what it is made of. `strength` 0..1. */
  propImpact(x: number, y: number, z: number, material: PropMaterial, strength = 1): void {
    this.propSounds.impact++;
    const v = this.at(x, y, z, 0.18) * Math.min(1, Math.max(0.2, strength));
    // Straw and dust fly where the material has any.
    if (material === "hay") this.emit("straw", x, y + 0.2, z, 1.2, 1.1, 0.6, 4, 0.06);
    else if (material === "wood") this.emit("dust", x, y + 0.1, z, 1.0, 0.9, 0.45, 5, 0.05);
    this.play(`hit_${material}`, v);
  }

  /** One grain of rolling noise (called a few times a second while something rolls). `speed` in m/s. */
  propRoll(x: number, y: number, z: number, material: PropMaterial, speed: number): void {
    this.propSounds.roll++;
    // Square root: a slow roll is softer but still there.
    const v = this.at(x, y, z, 0.25) * Math.sqrt(Math.min(1, speed / 4));
    // A short random piece of a rolling recording each time, overlapping the one before it.
    const metal = material === "metal" || material === "hollow";
    const soft = material === "hay" || material === "rubber" || material === "cloth";
    this.play(metal ? "roll_metal" : soft ? "roll_soft" : "roll_wood", v, { rate: 0.9 + 0.2 * Math.min(1, speed / 4), slice: 0.42 });
  }

  /** A wheelbarrow's dry wheel. */
  squeak(x: number, y: number, z: number): void {
    this.propSounds.squeak++;
    const v = this.at(x, y, z, 0.2);
    this.play("squeak", v);
  }

  /** A toolbox lid and its contents rattling. */
  rattle(x: number, y: number, z: number, strength = 1): void {
    this.propSounds.rattle++;
    const v = this.at(x, y, z, 0.25) * Math.min(1, strength);
    this.play("rattle", v);
  }

  /** A rocker settling: one creak of old wood. */
  creak(x: number, y: number, z: number, strength = 1): void {
    this.propSounds.creak++;
    const v = this.at(x, y, z, 0.3) * Math.min(1, strength);
    this.play("creak", v);
  }

  /** A clock tick (or tock). */
  tick(x: number, y: number, z: number, tock: boolean): void {
    this.propSounds.tick++;
    const v = this.at(x, y, z, 0.5);
    this.ambience();
    this.play("clock", v, { rate: tock ? 0.88 : 1 });
  }

  /** Birds bursting out of a birdhouse: a dark flutter rising away, chirps and wingbeats. */
  birds(x: number, y: number, z: number): void {
    this.propSounds.birds++;
    this.flocks++;
    this.emit("birds", x, y + 0.2, z, 2.4, 2.8, 1.8, -1.5, 0.16);
    const v = this.at(x, y, z, 0.08);
    this.play("birds", v);
  }

  /** A small cupboard's doors swinging open or banging shut. */
  cupboard(x: number, y: number, z: number, open: boolean): void {
    this.propSounds.cupboard++;
    const v = this.at(x, y, z, 0.2);
    this.play(open ? "cupboard_open" : "cupboard_close", v);
  }

  // ------------------------------------------------------------------ ambience and gameplay sounds

  /** A distant animal. */
  private animal(name: "owl" | "dog" | "cow", x: number, z: number): void {
    const v = this.at(x, 1.5, z, 0.012);
    this.ambience();
    this.play(name, v);
  }

  /** The farm dog. A bark reaches as far as the hunter may hear it (BALANCE.dog.earshot), the rest only across the yard. */
  dog(sound: "bark" | "growl" | "bite" | "sniff" | "whine" | "pant" | "pee", x: number, y: number, z: number): void {
    this.dogSounds[sound]++;
    const far = sound === "bark" ? BALANCE.dog.earshot + 5 : 18;
    const d = Math.hypot(x - this.listener.x, y - this.listener.y, z - this.listener.z);
    if (d >= far) return;
    this.play(`dog_${sound}`, this.at(x, y, z, sound === "bark" ? 0.06 : 0.2) * Math.min(1, (far - d) / 4));
  }
  /** Dog sounds so far, by kind (tests; counted even while audio is locked). */
  readonly dogSounds = { bark: 0, growl: 0, bite: 0, sniff: 0, whine: 0, pant: 0, pee: 0 };

  /** A horse. The neigh reaches as far as the hunter may hear it (BALANCE.horse.earshot). `strength`: how hard a hoof lands. */
  horse(sound: "neigh" | "snort" | "hoof" | "graze" | "plop" | "buck", x: number, y: number, z: number, strength = 1): void {
    this.horseSounds[sound]++;
    const far = sound === "neigh" ? BALANCE.horse.earshot + 5 : sound === "hoof" || sound === "buck" ? 30 : 16;
    const d = Math.hypot(x - this.listener.x, y - this.listener.y, z - this.listener.z);
    if (d >= far) return;
    const v = this.at(x, y, z, sound === "neigh" ? 0.06 : 0.2) * Math.min(1, (far - d) / 4) * strength;
    if (sound === "plop") this.play("hit_hay", v * 0.2, { rate: 0.7 });
    else if (sound === "buck") {
      // Half a ton coming down, and its rider slapping against its back.
      this.play("horse_hoof", v * 1.4, { rate: 0.85 });
      this.play("thud", v * 0.5, { rate: 0.8 });
      this.play("hit_cloth", v * 0.6);
    } else this.play(`horse_${sound}`, v);
  }

  /** Someone thrown by a horse flies off it, then lands on their back. */
  thrownOff(x: number, y: number, z: number): void {
    this.play("whoosh", this.volumeAt(x, y, z) * 0.7);
  }
  fallen(x: number, y: number, z: number): void {
    const v = this.volumeAt(x, y, z);
    this.play("thud", v);
    this.play("hit_cloth", v);
  }
  /** Horse sounds so far, by kind (tests). */
  readonly horseSounds = { neigh: 0, snort: 0, hoof: 0, graze: 0, plop: 0, buck: 0 };

  /** A cow. The moo reaches as far as the server lets anyone know about it (BALANCE.cow.earshot). */
  moo(x: number, y: number, z: number): void {
    this.cowSounds.moo++;
    this.play("cow_moo", this.near(x, y, z, BALANCE.cow.earshot + 3, 0.08), { vary: 0.14 });
  }
  /** Milk hitting the bucket. */
  squirt(x: number, y: number, z: number): void {
    this.cowSounds.squirt++;
    this.play("milk_squirt", this.near(x, y, z, BALANCE.milk.earshot, 0.12), { vary: 0.1 });
  }
  gulp(x: number, y: number, z: number, last: boolean): void {
    this.cowSounds.gulp++;
    this.play(last ? "milk_ahh" : "milk_gulp", this.near(x, y, z, BALANCE.milk.earshot, 0.2));
  }
  /** Hay going into a trough. */
  hay(x: number, y: number, z: number): void {
    this.cowSounds.hay++;
    this.emit("dust", x, y, z, 0.5, 0.5, 0.5, 3, 0.05);
    this.play("hay", this.near(x, y, z, BALANCE.cow.feedHearRadius + 2, 0.12));
  }
  /** The wash station's tap (called every second while it runs; the pieces overlap). */
  tap(x: number, y: number, z: number, hearRadius: number): void {
    this.cowSounds.tap++;
    this.play("tap_run", this.near(x, y, z, hearRadius, 0.08), { slice: 1.45, vary: 0 });
  }
  /** Sounds of the dairy barn so far, by kind (tests). */
  readonly cowSounds = { moo: 0, squirt: 0, gulp: 0, hay: 0, tap: 0 };

  /** Distance falloff that is down to nothing at `far` (m). */
  private near(x: number, y: number, z: number, far: number, falloff: number): number {
    const d = Math.hypot(x - this.listener.x, y - this.listener.y, z - this.listener.z);
    return d >= far ? 0 : this.at(x, y, z, falloff) * Math.min(1, (far - d) / 4);
  }

  /** A dog's paws on the ground: the footstep recordings, light and quick. */
  paws(x: number, y: number, z: number, surface: "grass" | "wood", running: boolean): void {
    this.play(`step_${surface}`, this.at(x, y, z, 0.35) * (running ? 0.7 : 0.35), { rate: 1.5 });
  }

  /** A footstep (grass, dirt, wooden floor, stone). `loud` for a sprint or the hunter's heavy boots. */
  footstep(x: number, y: number, z: number, surface: "grass" | "wood" | "stone", loud = false): void {
    // Several recorded steps per surface, each a little different in pitch and level, so walking never sounds looped.
    const v = this.at(x, y, z, 0.35) * (loud ? 1.3 : 0.9);
    this.play(`step_${surface}`, v * (0.85 + 0.3 * this.rand()), { rate: loud ? 0.92 : 1 });
  }

  private footSeed = 7;
  /** 0..1, a cheap deterministic generator for small per-step variations. */
  private rand(): number {
    this.footSeed = (this.footSeed * 16807) % 2147483647;
    return this.footSeed / 2147483647;
  }

  /** Becoming a prop, or returning to normal: a soft whoosh and pop. */
  transformPop(x: number, y: number, z: number): void {
    this.emit("dust", x, y + 0.3, z, 0.9, 1.0, 0.4, 3, 0.06);
    this.play("poof", this.at(x, y, z, 0.2));
  }

  /** The cage shutting on a captured survivor. */
  captureClank(x: number, y: number, z: number): void {
    this.play("cage", this.at(x, y, z, 0.06));
  }

  /** The cage lock opening (a rescue). */
  rescueUnlock(x: number, y: number, z: number): void {
    this.play("unlock", this.at(x, y, z, 0.06));
  }

  /** The escape gate swinging open (heard across the farm). */
  gateCreak(x: number, y: number, z: number): void {
    this.play("gate", this.at(x, y, z, 0.03));
  }

  /** Milestone 8: a skill check starts (only the survivor doing it hears this): a sharp double tick. */
  skillCheckStart(): void {
    this.nextPan = 0;
    this.play("tick", 1, { vary: 0 });
    this.play("tick", 1, { vary: 0, rate: 1.25, delay: 0.09 });
  }

  /** Skill check result for the survivor doing it: a bright click, or a dull buzz. */
  skillCheckResult(ok: boolean): void {
    this.nextPan = 0;
    this.play(ok ? "success" : "fail", 1, { vary: 0 });
  }

  /** A machine bangs after a failed skill check: a loud backfire and a metal clatter, heard far (it's meant to be). */
  machineBang(x: number, y: number, z: number): void {
    this.emit("dust", x, y + 0.6, z, 1.6, 2.2, 0.9, 4, 0.09);
    this.emit("spark", x, y + 0.5, z, 2.4, 2.8, 0.6, 8);
    this.play("bang", this.at(x, y, z, 0.025));
  }

  /** A prop landing on the hunter's head: a bonk, then the stun's ringing. */
  headBonk(x: number, y: number, z: number, stun = true): void {
    this.emit("dust", x, y, z, 1.2, 1.4, 0.6, stun ? 3 : 1, 0.07);
    const v = this.at(x, y, z, 0.05);
    this.play("bonk", v);
    // Stunned: "seeing stars".
    if (stun) this.play("stun", v, { delay: 0.2 });
  }

  /** Someone escaped through a door: a whoosh past the gate. */
  escapeWhoosh(x: number, y: number, z: number): void {
    this.play("whoosh", this.at(x, y, z, 0.04));
  }

  /** Sounds playing right now (tests). */
  get voiceCount(): number {
    return this.voices;
  }

  /** Small sparks and a quiet rattle at an objective someone is working on (everyone sees and hears it). */
  work(x: number, y: number, z: number): void {
    this.emit("spark", x, y, z, 0.8, 1.6, BURST_SECONDS, 6);
    this.play("work", this.volumeAt(x, y, z));
  }

  /** A short chime for round events (objective done, gate open, rescue). */
  chime(up = true): void {
    this.nextPan = 0;
    this.play(up ? "chime_up" : "chime_down", 1, { vary: 0 });
  }

  /** Whoosh of a club swing at a world position. */
  swing(x: number, y: number, z: number): void {
    this.play("swing", this.volumeAt(x, y, z));
  }

  /** Dull thump of a blow landing. */
  private thud(x: number, y: number, z: number): void {
    this.play("thud", this.volumeAt(x, y, z));
  }

  /** You were hit (local player only). */
  hurt(): void {
    this.nextPan = 0;
    this.play("hurt", 1);
  }

  // ------------------------------------------------------------------ abilities

  /** Prop Scan: a sonar ping from the hunter. */
  scanPing(x: number, y: number, z: number): void {
    this.play("sonar", this.volumeAt(x, y, z), { vary: 0 });
  }

  /** Ground Slam impact: a heavy thump and a ring of dust. */
  slamImpact(x: number, y: number, z: number): void {
    this.emit("ring", x, y + 0.1, z, 11, 1.2, 0.7, 4, 0.11);
    this.emit("dust", x, y + 0.1, z, 2.5, 2.8, 0.8, 5, 0.09);
    this.play("slam", this.volumeAt(x, y, z));
  }

  /** Burst: a puff at the prop's base and a short whoosh. */
  burst(x: number, y: number, z: number): void {
    this.emit("dust", x, y + 0.05, z, 1.4, 0.6, 0.45, 3, 0.06);
    this.play("burst", this.volumeAt(x, y, z));
  }

  /** You placed a decoy (heard by you only). */
  decoyPlaced(): void {
    this.nextPan = 0;
    this.play("decoy", 1);
  }

  /** A few sparks circling a stunned hunter's head. */
  stars(x: number, y: number, z: number): void {
    this.emit("spark", x, y, z, 0.9, 0.3, 0.45, 0, 0.06);
  }

  /** A decoy crumbles where it stood (its centre): the hunter destroyed it. */
  decoyCrumble(x: number, y: number, z: number): void {
    this.emit("dust", x, y, z, 1.2, 1.4, 0.6, 14, 0.09);
  }

  // ------------------------------------------------------------------ environment

  /** How often lights were heard going on and off (tests). */
  readonly lightClicks = { on: 0, off: 0 };

  door(x: number, y: number, z: number, open: boolean): void {
    this.play(open ? "door_open" : "door_close", this.volumeAt(x, y, z));
  }

  /** Farm lights switched on or off, heard at their switch. */
  lightSwitch(x: number, y: number, z: number, on: boolean): void {
    this.lightClicks[on ? "on" : "off"]++;
    this.play(on ? "light_on" : "light_off", this.volumeAt(x, y, z));
  }

  /** The farm bell: three strikes. */
  bell(x: number, y: number, z: number): void {
    const v = this.volumeAt(x, y, z, 0.05);
    for (let k = 0; k < 3; k++) this.play("bell", v, { vary: 0, delay: k * 0.9 });
  }

  /** Tractor engine sputter (called repeatedly while it runs). */
  tractorChug(x: number, y: number, z: number): void {
    this.emit("smoke", x, y, z, 0.25, 1.2, 1.2, -0.3, 0.12);
    this.play("tractor", this.volumeAt(x, y, z, 0.08), { slice: 0.35, rate: 0.85 });
  }

  /** A crate stack toppling. */
  crash(x: number, y: number, z: number): void {
    this.emit("dust", x, y, z, 1.8, 1.4, 0.7, 5, 0.09);
    this.play("crash", this.volumeAt(x, y, z, 0.08));
  }

  /** Distant thunder: a long low rumble, 0.6–1.8 s after the flash. */
  thunder(seed: number): void {
    const delay = 0.6 + (seed % 1000) / 1000 * 1.2;
    // From the direction of the flash (same angle LightView uses), far away.
    const a = ((seed % 360) * Math.PI) / 180;
    this.at(this.listener.x + Math.cos(a) * 60, 40, this.listener.z + Math.sin(a) * 60, 0);
    this.ambience();
    this.play("thunder", 1, { delay });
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
      h = this.hums[slot] = this.startLoop("generator", this.ambBus ?? this.master, slot === 0 ? 1 : 0.88);
      if (!h) return; // not loaded yet
    }
    const d = Math.hypot(at.x - this.listener.x, at.y - this.listener.y, at.z - this.listener.z);
    h.gain.gain.setTargetAtTime(d > 25 ? 0 : h.unit * (1 - d / 25), ctx.currentTime, 0.2);
  }

  /**
   * The tractor's diesel while someone drives it: a recorded engine that runs faster and
   * higher with speed, heard across much of the farm (null: engine off).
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
      e = this.engine = this.startLoop("tractor", this.ambBus ?? this.master);
      if (!e) return; // not loaded yet
    }
    e.src.playbackRate.setTargetAtTime(0.85 + 0.6 * Math.min(1, speed / 8.5), ctx.currentTime, 0.15);
    const d = Math.hypot(at.x - this.listener.x, at.y - this.listener.y, at.z - this.listener.z);
    e.gain.gain.setTargetAtTime(d > 60 ? 0 : e.unit * Math.pow(1 - d / 60, 1.6), ctx.currentTime, 0.15);
  }

  /**
   * The broken pickup's engine: a limping, squeaking rattle that nearly the whole farm hears
   * (BALANCE.truck.earshot; null: engine off).
   */
  setTruckEngine(at: { x: number; y: number; z: number } | null, speed: number): void {
    const ctx = this.audio;
    if (!ctx || !this.master || ctx.state !== "running") return;
    let e = this.truckEngine;
    if (!at) {
      if (e) e.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.06);
      return;
    }
    if (!e) {
      e = this.truckEngine = this.startLoop("truck", this.ambBus ?? this.master);
      if (!e) return; // not loaded yet
    }
    e.src.playbackRate.setTargetAtTime(0.85 + 0.45 * Math.min(1, speed / BALANCE.truck.maxSpeed), ctx.currentTime, 0.25);
    const d = Math.hypot(at.x - this.listener.x, at.y - this.listener.y, at.z - this.listener.z);
    const far = BALANCE.truck.earshot + 10;
    e.gain.gain.setTargetAtTime(d > far ? 0 : e.unit * Math.pow(1 - d / far, 1.3), ctx.currentTime, 0.15);
  }

  /** The pickup's starter grinding, a bang and a honk. It carries as far as the engine, like the two below. */
  truckStart(x: number, y: number, z: number): void {
    this.play("truck_start", this.volumeAt(x, y, z, 0.015), { vary: 0 });
  }

  /** The pickup backfires. */
  truckBackfire(x: number, y: number, z: number): void {
    this.play("bang", this.volumeAt(x, y, z, 0.02) * 0.8, { vary: 0.35 });
  }

  /** The pickup's engine dies: bangs, a wheeze, a falling hubcap and a sorry honk (TruckView keeps time with it). */
  truckDie(x: number, y: number, z: number): void {
    this.play("truck_die", this.volumeAt(x, y, z, 0.015), { vary: 0 });
  }

  /** A recording looping silently into `out`; the caller raises its gain. Null until it has loaded. */
  private startLoop(name: LoopName, out: AudioNode, rate = 1): Loop | null {
    const ctx = this.audio;
    const take = ctx && this.bank.pick(name, 0);
    if (!ctx || !take) return null;
    const src = ctx.createBufferSource();
    src.buffer = take.buffer;
    src.loop = true;
    // Any window of one period is seamless (see LOOP_SECONDS); start past the decoder's padding.
    src.loopStart = 0.1;
    src.loopEnd = 0.1 + LOOP_SECONDS[name];
    src.playbackRate.value = rate;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    src.connect(gain).connect(out);
    src.start(0, 0.1);
    return { src, gain, unit: take.gain };
  }

  /** Starts a background loop as soon as its recording is there (others are started when needed). */
  private startBed(name: SoundName): void {
    const ctx = this.audio;
    if (!ctx || ctx.state === "closed" || !this.ambBus) return;
    if (name !== "music" && name !== "chase" && name !== "downed" && name !== "wind" && name !== "crickets") return;
    let out: AudioNode = this.ambBus;
    if (name === "music") {
      this.musicFilter = ctx.createBiquadFilter();
      this.musicFilter.type = "lowpass";
      this.musicFilter.frequency.value = MUSIC_OPEN_HZ;
      this.musicFilter.connect(out);
      out = this.musicFilter;
    }
    const loop = this.startLoop(name, out);
    if (loop) this.beds.set(name, loop);
  }

  /** Glides a background loop to a fraction of its level in the mix. */
  private setBed(name: LoopName, level: number, seconds: number): void {
    const bed = this.beds.get(name);
    if (this.audio && bed) bed.gain.gain.setTargetAtTime(level * bed.unit, this.audio.currentTime, seconds);
  }

  private bedGain(name: LoopName): number {
    return this.beds.get(name)?.gain.gain.value ?? 0;
  }

  /** Music, chase and downed levels, and heartbeat scheduling (look-ahead on the audio clock). */
  private updateDread(): void {
    const ctx = this.audio;
    if (!ctx || !this.beatBus || ctx.state !== "running") return;
    const h = heartbeat(this.downed ? 1 : this.dread);
    const now = ctx.currentTime;
    // The results music has the stage to itself.
    this.setBed("music", this.result || this.waiting ? 0 : h.music, this.result ? 0.3 : 0.8);
    // The music darkens as the dread grows.
    this.musicFilter?.frequency.setTargetAtTime(MUSIC_OPEN_HZ * Math.pow(0.05, this.dread), now, 0.8);
    // The chase layer follows the dread (silent while downed: the downed drone takes over).
    this.setBed("chase", this.downed ? 0 : Math.pow(this.dread, 1.3), 0.5);
    // The downed drone comes in quickly and leaves slowly.
    this.setBed("downed", this.downed ? 1 : 0, this.downed ? 0.4 : 1.2);
    if (h.bpm <= 0) { this.nextBeat = 0; return; }
    const period = 60 / h.bpm;
    if (this.nextBeat < now) this.nextBeat = now + 0.05;
    while (this.nextBeat < now + 0.15) {
      // "Lub-dub": a deep thump and a softer one, slightly varied so it never sounds looped.
      const r = () => ((this.beatSeed = (this.beatSeed * 16807) % 2147483647) / 2147483647);
      const g = h.gain * (0.9 + 0.2 * r());
      this.beat(this.nextBeat, g, 0.97 + 0.06 * r());
      this.beat(this.nextBeat + Math.min(0.2, period * 0.32), g * 0.6, 0.87 + 0.06 * r());
      this.beatCount++;
      this.beatTimes[this.beatSlot] = this.nextBeat;
      this.beatSlot = (this.beatSlot + 1) % this.beatTimes.length;
      this.nextBeat += period;
    }
  }

  /** One recorded heart thump at an exact time on the audio clock. */
  private beat(t0: number, gain: number, rate: number): void {
    const ctx = this.audio!;
    const take = this.bank.pick("heartbeat", 0);
    if (!take) return;
    const src = ctx.createBufferSource();
    src.buffer = take.buffer;
    src.playbackRate.value = rate;
    const g = ctx.createGain();
    g.gain.value = (gain / PROXIMITY.maxBeatGain) * take.gain; // at its level when the hunter is closest
    src.connect(g).connect(this.beatBus!);
    src.start(t0);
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

  /**
   * Plays a recording once at `gain` times its level in `mix.ts`, panned and routed by the `at()` / `ambience()` before it.
   * `vary`: random pitch spread, so repeats don't sound identical. `slice`: only this many
   * seconds from a random place in the recording, faded at both ends.
   */
  private play(name: SoundName, gain: number, opts: { delay?: number; rate?: number; vary?: number; slice?: number } = {}): void {
    const ctx = this.audio;
    const take = this.bank.pick(name, this.rand());
    if (!ctx || !take || !this.master || ctx.state !== "running" || gain < 0.003) { this.nextBus = "fx"; return; }
    const { buffer } = take;
    const level = gain * take.gain;
    const t0 = ctx.currentTime + (opts.delay ?? 0);
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.playbackRate.value = (opts.rate ?? 1) * (1 + (opts.vary ?? 0.08) * (this.rand() - 0.5));
    const g = ctx.createGain();
    g.gain.value = level;
    src.connect(g);
    if (!this.route(src, g)) return;
    if (opts.slice === undefined) {
      src.start(t0);
      return;
    }
    const fade = opts.slice * 0.3;
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(level, t0 + fade);
    g.gain.setValueAtTime(level, t0 + opts.slice - fade);
    g.gain.linearRampToValueAtTime(0, t0 + opts.slice);
    src.start(t0, this.rand() * Math.max(0, buffer.duration - opts.slice * src.playbackRate.value));
    src.stop(t0 + opts.slice);
  }

  /** Recordings loaded, of all there are (tests). */
  get soundsLoaded(): { ready: number; total: number } {
    return this.bank.loaded;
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
