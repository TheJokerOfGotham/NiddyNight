import { FILE_LOUDNESS } from "./loudness.js";
import type { SoundName } from "./SoundBank.js";

/**
 * The mix: how loud each sound is at its source (no distance attenuation), in LUFS before the volume
 * sliders. This is the one place to make a sound louder or quieter. Recordings differ by 20 dB in
 * loudness even at the same peak, so each file is brought to the level here from its measured
 * loudness (`loudness.ts`, written by `npm run audio:levels`).
 *
 * What a player hears is lower by the distance falloff in `Effects`: the music sits at -30, our own
 * footsteps a few dB over it, and a door or a rolling prop near the camera a few dB over those.
 */
export const LEVELS: Record<SoundName, number> = {
  // Loops (ambience bus). Continuous tension sounds stay under the music they replace: they wear the ear out fastest.
  music: -30, chase: -37, downed: -33, wind: -31, crickets: -38, generator: -30, tractor: -21, truck: -20,
  // The results screen: well over the music bed it replaces, but under the voice chat that opens to everyone then.
  win: -20, lose: -20,
  // The title screen's music has nothing under it but itself. The menu sounds stay well below it: heard a hundred times, noticed once.
  menu_music: -26, ui_move: -36, ui_select: -31, ui_back: -32,
  // Ambience
  owl: -23, dog: -23, cow: -24, creak: -21, thunder: -20, heartbeat: -31, clock: -30,
  // People
  step_grass: -26, step_wood: -25, step_stone: -25, hurt: -19, swing: -20, thud: -15, poof: -21,
  // Props
  roll_metal: -11, roll_wood: -12, roll_soft: -13,
  hit_metal: -16, hit_hollow: -15, hit_hay: -18, hit_cloth: -17, hit_ceramic: -17, hit_rubber: -16, hit_wood: -15,
  squeak: -24, rattle: -20, birds: -18, splash: -19, cupboard_open: -18, cupboard_close: -17,
  // Round and abilities
  cage: -14, unlock: -18, gate: -13, whoosh: -18, work: -25, bang: -11, bonk: -14, stun: -25,
  tick: -26, success: -25, fail: -25, chime_up: -26, chime_down: -28,
  sonar: -24, slam: -11, burst: -20, decoy: -23,
  // The farm dog: a bark carries as far as BALANCE.dog.earshot, so it is loud up close; its idle noises are only for those next to it.
  dog_bark: -14, dog_growl: -19, dog_bite: -15, dog_sniff: -27, dog_whine: -23, dog_pant: -27, dog_pee: -31,
  // The horses: the neigh carries as far as BALANCE.horse.earshot, the rest across the field at most.
  horse_neigh: -15, horse_snort: -23, horse_hoof: -20, horse_graze: -32,
  // The cows: a moo carries as far as BALANCE.cow.earshot, the squirts about BALANCE.milk.earshot.
  cow_moo: -15, milk_squirt: -21, milk_gulp: -21, milk_ahh: -24, hay: -23, tap_run: -19,
  // Farm
  door_open: -17, door_close: -16, light_on: -24, light_off: -24, bell: -15, crash: -13, truck_start: -11, truck_die: -10,
};

/** Gain that plays recording `file` (`<name>_<n>`) at its sound's level. */
export function levelGain(name: SoundName, file: string): number {
  const measured = FILE_LOUDNESS[file];
  // A file added without measuring it plays as if it were at its level already.
  return measured === undefined ? 1 : Math.pow(10, (LEVELS[name] - measured) / 20);
}
