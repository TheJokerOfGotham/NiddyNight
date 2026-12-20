import { animalBody, type PushBody } from "./physics/separation.js";

/** What a horse is doing (synced as a number; HorseSystem decides, HorseView draws). */
export const HorseMode = {
  Stand: 0,
  Graze: 1,
  Walk: 2,
  Trot: 3,
  /** Head up, watching someone. */
  Look: 4,
  /** Up on its hind legs: the last heave, which throws the rider off. */
  Rear: 5,
  Bolt: 6,
  /** Standing with its tail up. What it leaves is drawn by the clients that see it (HorseView). */
  Poop: 7,
  /** Someone is on its back: it bucks and spins under them. */
  Buck: 8,
} as const;
export type HorseMode = (typeof HorseMode)[keyof typeof HorseMode];

/**
 * The two horses in the open field between the cornfield and the silos. Keys in the room
 * state's `horses` map: `horse0`, `horse1`. Numbers: BALANCE.horse.
 */
export const HORSES = {
  /** Where they stay. */
  field: { minX: -3.5, maxX: 15.5, minZ: -48, maxZ: -19 },
  home: [
    { x: 3, z: -37, heading: 2.2, coat: "brown" },
    { x: 9.5, z: -29, heading: -0.8, coat: "white" },
  ],
  /** Room it needs on the ground, and the body people bump into: how wide (radius) and how far before and behind its middle that reaches. */
  radius: 0.8,
  body: { radius: 0.42, reach: 0.55, height: 1.6 },
  /** Where a rider's feet are (m up) and how far their seat is from its middle (behind: negative). */
  saddle: 0.76,
  seat: -0.15,
} as const;

/** The solid body of a horse standing there (see separation.ts). */
export function horseBody(h: { x: number; y: number; z: number; heading: number }, out: PushBody): PushBody {
  return animalBody(h, HORSES.body, out);
}

/** Where something on the horse is: `forward` metres toward its nose (heading 0 faces -z). */
export function horsePoint(h: { x: number; z: number; heading: number }, forward: number): { x: number; z: number } {
  return { x: h.x - Math.sin(h.heading) * forward, z: h.z - Math.cos(h.heading) * forward };
}
