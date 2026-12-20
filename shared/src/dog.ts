import { animalBody, type PushBody } from "./physics/separation.js";

/** What the farm dog is doing (synced as a number; DogSystem decides, DogView draws). */
export const DogMode = {
  Walk: 0,
  Sniff: 1,
  Pee: 2,
  Sit: 3,
  Lie: 4,
  Stretch: 5,
  Scratch: 6,
  /** Standing its ground and growling or barking at someone: before it runs, or at someone out of reach. */
  Alert: 7,
  Chase: 8,
  Return: 9,
} as const;
export type DogMode = (typeof DogMode)[keyof typeof DogMode];

/** Where the farm dog lives. Headings as for the vehicles: 0 faces -z. Its numbers are BALANCE.dog. */
export const DOG = {
  /** Key of the one entry in the room state's `dogs` map. */
  key: "dog",
  /** Middle of the yard it wanders and guards. */
  yard: { x: -1, z: -1 },
  /** Its kennel (map/farm/yard.ts), opening toward the yard (-z), and the spot in front where it rests. */
  kennel: { x: 5.5, z: 11.5 },
  bed: { x: 5.5, z: 9.9, heading: 0 },
  /** Body radius on the ground (m). */
  radius: 0.35,
  /** The body people bump into: how wide (radius) and how far before and behind its middle that reaches. */
  body: { radius: 0.2, reach: 0.3, height: 0.75 },
} as const;

/** The solid body of the dog standing there (see separation.ts). */
export function dogBody(d: { x: number; y: number; z: number; heading: number }, out: PushBody): PushBody {
  return animalBody(d, DOG.body, out);
}
