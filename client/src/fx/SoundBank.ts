/**
 * The recorded sounds, by name, with the number of variations of each. Files are
 * `client/public/assets/audio/<name>_<n>.mp3`; sources and licences are in `CREDITS.txt` there.
 * One-shots are peak-normalised to -3 dBTP and loops to -20 LUFS, so loudness is decided by the gain they play at.
 */
const SOUNDS = {
  // Loops (see `LOOP_SECONDS`)
  music: 1, chase: 1, downed: 1, wind: 1, crickets: 1, generator: 1, tractor: 1, truck: 1,
  // Ambience
  owl: 2, dog: 1, cow: 1, creak: 3, thunder: 2, heartbeat: 1, clock: 2,
  // People
  step_grass: 5, step_wood: 5, step_stone: 5, hurt: 1, swing: 2, thud: 2, poof: 1,
  // Props (`roll` is played in short random slices)
  roll: 1, hit_metal: 2, hit_hollow: 2, hit_hay: 2, hit_cloth: 1, hit_ceramic: 1, hit_rubber: 1, hit_wood: 2,
  squeak: 2, rattle: 2, birds: 1, splash: 1, cupboard_open: 1, cupboard_close: 1,
  // Round and abilities
  cage: 1, unlock: 1, gate: 1, whoosh: 1, work: 2, bang: 1, bonk: 1, stun: 1,
  tick: 1, success: 1, fail: 1, chime_up: 1, chime_down: 1,
  sonar: 1, windup: 1, slam: 1, burst: 1, decoy: 1,
  // Farm
  door_open: 1, door_close: 1, switch: 1, bell: 1, crash: 1, truck_start: 1, truck_die: 1,
} as const;

export type SoundName = keyof typeof SOUNDS;

/**
 * Loops are rendered with their tail crossfaded into their head and then a little more than one
 * period written out, so looping any window of exactly one period is seamless whatever padding
 * the MP3 decoder adds. This is that period, in seconds.
 */
export const LOOP_SECONDS = {
  music: 76.57, chase: 10, downed: 18, wind: 24, crickets: 30, generator: 6, tractor: 6, truck: 6,
} as const satisfies Partial<Record<SoundName, number>>;

export type LoopName = keyof typeof LOOP_SECONDS;

const BASE = "/assets/audio/";

/** Fetches and decodes the recordings once audio is unlocked. A missing or broken file is just silent. */
export class SoundBank {
  private readonly buffers = new Map<SoundName, AudioBuffer[]>();
  private readonly last = new Map<SoundName, number>();

  /** Starts loading everything; `ready` runs for each sound as its first variation arrives. */
  load(ctx: BaseAudioContext, ready: (name: SoundName) => void): void {
    for (const name of Object.keys(SOUNDS) as SoundName[]) {
      for (let i = 1; i <= SOUNDS[name]; i++) {
        void fetch(`${BASE}${name}_${i}.mp3`)
          .then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`HTTP ${r.status}`))))
          .then((data) => ctx.decodeAudioData(data))
          .then((buffer) => {
            const list = this.buffers.get(name);
            if (list) list.push(buffer);
            else {
              this.buffers.set(name, [buffer]);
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
  pick(name: SoundName, r: number): AudioBuffer | null {
    const list = this.buffers.get(name);
    if (!list) return null;
    let i = Math.min(list.length - 1, Math.floor(r * list.length));
    if (list.length > 1 && i === this.last.get(name)) i = (i + 1) % list.length;
    this.last.set(name, i);
    return list[i]!;
  }

  /** Sounds with at least one variation loaded, of all there are (tests). */
  get loaded(): { ready: number; total: number } {
    return { ready: this.buffers.size, total: Object.keys(SOUNDS).length };
  }
}
