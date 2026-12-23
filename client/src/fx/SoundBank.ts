import { levelGain } from "./mix.js";

/**
 * The recorded sounds, by name, with the number of variations of each. Files are
 * `client/public/assets/audio/<name>_<n>.mp3`; sources and licences are in `CREDITS.txt` there.
 * How loud each one plays is set in `mix.ts`, from its measured loudness (`npm run audio:levels`).
 */
const SOUNDS = {
  // Loops (see `LOOP_SECONDS`)
  music: 1, chase: 1, downed: 1, wind: 1, crickets: 1, generator: 1, tractor: 1, truck: 1,
  // The results screen: the round won or lost, played once
  win: 1, lose: 1,
  // Ambience
  owl: 2, dog: 1, cow: 1, creak: 3, thunder: 2, heartbeat: 1, clock: 2,
  // People
  step_grass: 5, step_wood: 5, step_stone: 5, hurt: 1, swing: 2, thud: 2, poof: 1,
  // Props (the rolls are played in short random slices)
  roll_metal: 1, roll_wood: 1, roll_soft: 1, hit_metal: 2, hit_hollow: 2, hit_hay: 2, hit_cloth: 1, hit_ceramic: 1, hit_rubber: 1, hit_wood: 2,
  squeak: 2, rattle: 2, birds: 1, splash: 1, cupboard_open: 1, cupboard_close: 1,
  // Round and abilities
  cage: 1, unlock: 1, gate: 1, whoosh: 1, work: 2, bang: 1, bonk: 1, stun: 1,
  tick: 1, success: 1, fail: 1, chime_up: 1, chime_down: 1,
  sonar: 1, slam: 1, burst: 1, decoy: 1,
  // The farm dog
  dog_bark: 4, dog_growl: 3, dog_bite: 2, dog_sniff: 2, dog_whine: 2, dog_pant: 1, dog_pee: 1,
  // The horses
  horse_neigh: 3, horse_snort: 3, horse_hoof: 4, horse_graze: 2,
  // The cows, milking, and what else is in the dairy barn
  cow_moo: 3, milk_squirt: 4, milk_gulp: 2, milk_ahh: 1, hay: 2, tap_run: 1,
  // Farm
  door_open: 1, door_close: 1, light_on: 1, light_off: 1, bell: 1, crash: 1, truck_start: 1, truck_die: 1,
} as const;

/** The menus' own (MenuAudio.ts): not loaded with a room. Their music (`menu_music_<n>.mp3`) is streamed. */
export const MENU_SOUNDS = { ui_move: 1, ui_select: 1, ui_back: 1 } as const;

export type SoundName = keyof typeof SOUNDS | keyof typeof MENU_SOUNDS | "menu_music";

/**
 * Loops are rendered with their tail crossfaded into their head and then a little more than one
 * period written out, so looping any window of exactly one period is seamless whatever padding
 * the MP3 decoder adds. This is that period, in seconds.
 */
export const LOOP_SECONDS = {
  music: 76.57, chase: 10, downed: 18, wind: 24, crickets: 30, generator: 6, tractor: 6, truck: 6,
} as const satisfies Partial<Record<SoundName, number>>;

export type LoopName = keyof typeof LOOP_SECONDS;

/** One recording and the gain that brings it to its sound's level in the mix. */
export interface Take { buffer: AudioBuffer; gain: number }

const BASE = "/assets/audio/";

/** Fetches and decodes the recordings once audio is unlocked. A missing or broken file is just silent. */
export class SoundBank {
  private readonly buffers = new Map<SoundName, Take[]>();
  private readonly last = new Map<SoundName, number>();

  /** `sounds`: how many variations there are of each. */
  constructor(private readonly sounds: Partial<Record<SoundName, number>> = SOUNDS) {}

  /** Starts loading everything; `ready` runs for each sound as its first variation arrives. */
  load(ctx: BaseAudioContext, ready: (name: SoundName) => void): void {
    for (const name of Object.keys(this.sounds) as SoundName[]) {
      for (let i = 1; i <= this.sounds[name]!; i++) {
        void fetch(`${BASE}${name}_${i}.mp3`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
          .then((data) => ctx.decodeAudioData(data))
          .then((buffer) => {
            const take = { buffer, gain: levelGain(name, `${name}_${i}`) };
            const list = this.buffers.get(name);
            if (list) list.push(take);
            else {
              this.buffers.set(name, [take]);
              ready(name);
            }
          })
          .catch((err: unknown) => {
            if (ctx.state !== "closed") console.warn(`Sound ${name}_${i} unavailable`, err);
          });
      }
    }
  }

  /** A variation of `name`, never the same one twice in a row (null: not loaded yet). `r` is 0..1. */
  pick(name: SoundName, r: number): Take | null {
    const list = this.buffers.get(name);
    if (!list) return null;
    let i = Math.min(list.length - 1, Math.floor(r * list.length));
    if (list.length > 1 && i === this.last.get(name)) i = (i + 1) % list.length;
    this.last.set(name, i);
    return list[i]!;
  }

  /** Sounds with at least one variation loaded, of all there are (tests). */
  get loaded(): { ready: number; total: number } {
    return { ready: this.buffers.size, total: Object.keys(this.sounds).length };
  }
}
