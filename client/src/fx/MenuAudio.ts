import { SoundBank, MENU_SOUNDS, type SoundName } from "./SoundBank.js";
import { levelGain } from "./mix.js";
import type { AudioPrefs } from "./Effects.js";
import type { NavFeedback } from "../ui/MenuNav.js";

/** The menu tracks (`menu_music_<n>.mp3`): they take turns. */
const TRACKS = 2;
/** One track goes over into the next in its last seconds. */
const CROSSFADE = 2;
/** The music comes in gently, and leaves when a round starts or the tab is hidden (s). */
const FADE_IN = 1.5, FADE_OUT = 0.8;

/** What each kind of feedback plays: a recording, how loud next to its level in `mix.ts`, how fast. */
const SOUND: Record<NavFeedback, { name: SoundName; gain: number; rate: number }> = {
  move: { name: "ui_move", gain: 1, rate: 1 },
  select: { name: "ui_select", gain: 1, rate: 1 },
  back: { name: "ui_back", gain: 1, rate: 0.9 },
  // A slider's step: the moving sound, lighter.
  change: { name: "ui_move", gain: 0.7, rate: 1.25 },
};

interface Deck { el: HTMLAudioElement; gain: GainNode; unit: number; level: number; target: number; seconds: number }

/**
 * Music on the title screen and in a room until its round starts, and the small sounds of every menu. It belongs to the page, not to a room: `Effects` (the
 * sounds of the farm) comes and goes with the session. Music follows the Ambience slider, like the farm's music
 * bed, and the menu sounds follow Effects; both follow Master and mute.
 *
 * The music is streamed, so nobody waits for it and two minutes of it are never held decoded in memory.
 */
export class MenuAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private ambBus: GainNode | null = null;
  private fxBus: GainNode | null = null;
  private readonly bank = new SoundBank(MENU_SOUNDS);
  private readonly decks: Deck[] = [];
  private current = 0;
  /** Sounds played so far, by kind (tests). */
  readonly played: Record<NavFeedback, number> = { move: 0, select: 0, back: 0, change: 0 };

  /** `prefs`: the volumes as they are now (the room's, or the saved ones). */
  constructor(private readonly prefs: () => AudioPrefs) {
    // Decoded before the first click, which is when a page may first make a sound.
    this.bank.load(new OfflineAudioContext(1, 1, 44100), () => {});
  }

  /** Browsers allow sound only once the player has clicked or pressed something. */
  private unlock(): boolean {
    if (this.ctx) return true;
    if (!navigator.userActivation?.hasBeenActive) return false;
    try {
      const ctx = new AudioContext();
      this.ctx = ctx;
      this.master = ctx.createGain();
      this.master.connect(ctx.destination);
      this.ambBus = ctx.createGain();
      this.fxBus = ctx.createGain();
      this.ambBus.connect(this.master);
      this.fxBus.connect(this.master);
      for (let i = 1; i <= TRACKS; i++) {
        const el = new Audio(`/assets/audio/menu_music_${i}.mp3`);
        el.preload = i === 1 ? "auto" : "none";
        const gain = ctx.createGain();
        gain.gain.value = 0;
        ctx.createMediaElementSource(el).connect(gain).connect(this.ambBus);
        this.decks.push({ el, gain, unit: levelGain("menu_music", `menu_music_${i}`), level: 0, target: 0, seconds: 1 });
      }
      this.refresh(0);
    } catch {
      return false;
    }
    return true;
  }

  /** The volume settings changed. */
  refresh(glide = 0.05): void {
    if (!this.ctx) return;
    const p = this.prefs(), t = this.ctx.currentTime;
    const set = (g: GainNode, v: number) => (glide > 0 ? g.gain.setTargetAtTime(v, t, glide) : g.gain.setValueAtTime(v, t));
    set(this.master!, p.muted ? 0 : p.master);
    set(this.ambBus!, p.ambient);
    set(this.fxBus!, p.effects);
  }

  play(kind: NavFeedback): void {
    if (!this.unlock()) return;
    const { name, gain, rate } = SOUND[kind], take = this.bank.pick(name, 0), ctx = this.ctx!;
    if (!take) return;
    // A room can change the volumes without telling us.
    this.refresh(0.01);
    if (ctx.state === "suspended") void ctx.resume().catch(() => {});
    const src = ctx.createBufferSource(), g = ctx.createGain();
    src.buffer = take.buffer;
    src.playbackRate.value = rate * (0.97 + Math.random() * 0.06);
    g.gain.value = gain * take.gain;
    src.connect(g).connect(this.fxBus!);
    src.start();
    this.played[kind]++;
  }

  /** Every frame. `music`: no round is on, and the page is on screen. */
  update(dt: number, music: boolean): void {
    if (!this.ctx && !(music && this.unlock())) return;
    const deck = this.decks[this.current]!;
    if (music) {
      if (deck.el.paused && deck.target === 0) this.start(deck, FADE_IN);
      const left = deck.el.duration - deck.el.currentTime;
      if (left < CROSSFADE) {
        this.fade(deck, 0, left);
        this.current = (this.current + 1) % TRACKS;
        const next = this.decks[this.current]!;
        next.el.currentTime = 0;
        this.start(next, left);
      } else if (deck.target === 0) this.fade(deck, 1, FADE_IN); // back before it had faded away
    } else for (const d of this.decks) if (d.target > 0) this.fade(d, 0, FADE_OUT);

    for (const d of this.decks) {
      if (d.level === d.target) continue;
      const step = dt / Math.max(0.05, d.seconds);
      d.level = d.target > d.level ? Math.min(d.target, d.level + step) : Math.max(d.target, d.level - step);
      // Equal power: two tracks crossing stay as loud as one.
      d.gain.gain.setTargetAtTime(Math.sin(d.level * Math.PI / 2) * d.unit, this.ctx!.currentTime, 0.02);
      if (d.level === 0) d.el.pause();
    }
  }

  private fade(deck: Deck, target: number, seconds: number): void {
    deck.target = target;
    deck.seconds = seconds;
  }

  private start(deck: Deck, seconds: number): void {
    this.refresh(0); // the room may have changed the volumes
    if (this.ctx!.state === "suspended") void this.ctx!.resume().catch(() => {});
    this.fade(deck, 1, seconds);
    // Not allowed or not there: silence, and no trying again on every frame.
    void deck.el.play().catch(() => {});
  }

  /** What is playing (tests). */
  state(): { unlocked: boolean; track: number; time: number; playing: boolean; level: number; played: Record<NavFeedback, number>; master: number } {
    const d = this.decks[this.current];
    return { unlocked: this.ctx?.state === "running", track: this.current + 1, time: d?.el.currentTime ?? 0, playing: !!d && !d.el.paused, level: d?.level ?? 0, played: { ...this.played }, master: this.master?.gain.value ?? 0 };
  }

  /** Move the playing track to `seconds` before its end (tests of the crossfade). */
  skipToEnd(seconds: number): void {
    const el = this.decks[this.current]?.el;
    if (el) el.currentTime = el.duration - seconds;
  }
}
