/**
 * How to Play: slide content, one list per role. Pure data, rendered by
 * Tutorial.ts. Every number here is taken from shared/src/constants/balance.ts
 * (and the key bindings in KeyboardInput / GameSession); keep them in step if
 * the balance changes.
 *
 * Images are real in-game screenshots (960×540 WebP) in client/public/tutorial/.
 * Marks are drawn over them in the screenshot's own pixel space (960×540):
 *  - box:   a highlighted rectangle,
 *  - ring:  a highlighted circle,
 *  - arrow: a pointer from `from` to `to`,
 * each with an optional label chip placed on one side (`at` for arrows: the tail).
 *
 * Key names are written as tokens ({interact}, {primary}, ...) and filled in
 * when shown: keyboard / mouse names, or controller buttons for a player on a
 * controller (see keyNames), following the player's own bindings.
 */

import { BALANCE } from "@niddynight/shared";
import { PAD_BUTTON, bindings, type KeyAction, type PadAction, type PadStyle } from "../input/bindings.js";
import { inputDevice } from "../input/device.js";
import { keyTok, mouseTok, padTok, plainText } from "./glyphs.js";

/** Timings in the text come from BALANCE (testing branch: the normal values; the Short timers room switch is not reflected here). */
const secs = (ticks: number) => Math.round(ticks / 60);

export type KeyToken = "interact" | "primary" | "revert" | "ability1" | "ability2" | "roll" | "ready" | "mic" | "global" | "spectate" | "pick" | "enter" | "menu";

/** Key names for a device, from the player's current bindings (defaults: E, Left click, R, Q, F, ...). */
export function keyNames(device: "kbm" | "pad", style: PadStyle = inputDevice.padStyle): Record<KeyToken, string> {
  return Object.fromEntries(Object.entries(richNames(device)).map(([t, v]) => [t, plainText(v, style)])) as Record<KeyToken, string>;
}

/** The same as glyph tokens (drawn as keycaps / controller buttons). */
function richNames(device: "kbm" | "pad"): Record<KeyToken, string> {
  const k = (a: KeyAction) => keyTok(bindings.keyLabel(a));
  const p = (a: PadAction) => padTok(bindings.padOf(a));
  const lr = `${padTok(PAD_BUTTON.Left)} / ${padTok(PAD_BUTTON.Right)}`;
  if (device === "pad") {
    return {
      interact: p("interact"), primary: p("primary"), revert: p("revert"), ability1: p("ability1"), ability2: p("ability2"), roll: p("sprint"),
      ready: p("ready"), mic: p("mic"), global: p("global"), spectate: lr, pick: lr, enter: padTok(PAD_BUTTON.A), menu: padTok(PAD_BUTTON.Start),
    };
  }
  return {
    interact: k("interact"), primary: mouseTok("Left click"), revert: k("revert"), ability1: k("ability1"), ability2: k("ability2"), roll: k("roll"),
    ready: k("ready"), mic: k("mic"), global: k("global"), spectate: `${keyTok("1")}–${keyTok("9")}`, pick: `${keyTok("1")} / ${keyTok("2")}`,
    enter: k("ready"), menu: keyTok("Esc"),
  };
}

/** Replace {token}s with the key names for a device (plain text). */
export function fillKeys(text: string, device: "kbm" | "pad"): string {
  const names = keyNames(device);
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (names as Record<string, string>)[k] ?? m);
}

/** Replace {token}s with glyph tokens (drawn by glyphs.ts renderRich). */
export function fillKeysRich(text: string, device: "kbm" | "pad"): string {
  const names = richNames(device);
  return text.replace(/\{(\w+)\}/g, (m, k: string) => (names as Record<string, string>)[k] ?? m);
}

export type TutorialRole = "survivor" | "hunter";

export type LabelSide = "above" | "below" | "left" | "right";

export type TutorialMark =
  | { kind: "box"; x: number; y: number; w: number; h: number; label?: string; side?: LabelSide }
  | { kind: "ring"; x: number; y: number; r: number; label?: string; side?: LabelSide }
  | { kind: "arrow"; from: [number, number]; to: [number, number]; label?: string; side?: LabelSide };

export interface TutorialSlide {
  /** File name in /tutorial/ (WebP, 960×540). */
  image: string;
  /** Short description of the screenshot for screen readers. */
  alt: string;
  heading: string;
  /** 2–3 short lines. */
  lines: string[];
  marks: TutorialMark[];
}

export const TUTORIAL_IMAGE_SIZE = { w: 960, h: 540 } as const;

const B = BALANCE;
const prep = secs(B.match.preparationTicks);
const roundMin = Math.round(B.match.roundTicks / 3600);
const lineup = "The character lineup: everyone in the room side by side with name tags, and the role cards below.";

export const TUTORIALS: Record<TutorialRole, { title: string; blurb: string; slides: TutorialSlide[] }> = {
  survivor: {
    title: "Survivor",
    blurb: "Hide as props, repair machines, escape.",
    slides: [
      {
        image: "lineup.webp",
        alt: lineup,
        heading: "Pick your side",
        lines: [
          "Press {pick} to pick Survivor and {enter} to go onto the farm. Press {ready} when ready.",
        ],
        marks: [
          { kind: "box", x: 246, y: 338, w: 230, h: 50, label: "Survivor", side: "left" },
          { kind: "box", x: 246, y: 431, w: 268, h: 41, label: "Onto the farm", side: "left" },
        ],
      },
      {
        image: "s-goal.webp",
        alt: "A survivor in the barn during the head start, with the countdown and machine counter at the top.",
        heading: "Get off the farm",
        lines: [
          `Repair ${B.objectives.required} of the 7 machines, then open a gate. One survivor escaping wins it for the team.`,
          `You get a ${prep}-second head start while the Hunter is blindfolded.`,
        ],
        marks: [
          { kind: "box", x: 321, y: 40, w: 319, h: 36, label: "Head start · machines fixed", side: "below" },
        ],
      },
      {
        image: "s-disguise.webp",
        alt: "The crosshair opens into an amber ring over a blue oil drum in the farmyard.",
        heading: "Become a prop",
        lines: [
          "An amber ring on the crosshair means you can copy that object: press {primary}.",
          "A red, slashed ring means it's already taken. {revert} turns you back.",
        ],
        marks: [
          { kind: "ring", x: 480, y: 270, r: 26, label: "Ring = copy it", side: "right" },
        ],
      },
      {
        image: "s-repair.webp",
        alt: "A survivor repairing the cider press, with a skill-check gauge below the progress bar.",
        heading: "Fix the machines",
        lines: [
          "In human form, hold {interact} at a machine. The yellow guide shows the next one.",
          "Tap {interact} when the needle is in the zone. A miss is loud and shows the Hunter the machine.",
        ],
        marks: [
          { kind: "box", x: 332, y: 82, w: 296, h: 23, label: "Next machine", side: "right" },
          { kind: "box", x: 383, y: 313, w: 195, h: 131, label: "Skill check", side: "right" },
        ],
      },
      {
        image: "s-danger.webp",
        alt: "The hunter standing a few metres away from a survivor disguised as a barrel, with the screen edges darkened.",
        heading: "When the Hunter is near",
        lines: [
          `Dark edges and a heartbeat mean the Hunter is close. {ability1} drops a decoy (${B.abilities.decoy.maxPerSurvivorPerRound} a round), {ability2} dashes.`,
          `Three hits down you. Uncaught, you get back up after ${secs(B.downed.recoverTicks)} s.`,
        ],
        marks: [
          { kind: "box", x: 430, y: 165, w: 100, h: 205, label: "The Hunter", side: "left" },
          { kind: "box", x: 729, y: 484, w: 218, h: 43, label: "{ability1} decoy · {ability2} dash", side: "above" },
        ],
      },
      {
        image: "s-rescue.webp",
        alt: "A survivor holding the lock of the pasture pen, with the rescue progress bar half full.",
        heading: "Rescue",
        lines: [
          `Hold {interact} at a prison lock for ${secs(B.rescue.channelTicks)} s to free who's inside.`,
          "Landing on the Hunter's head as a prop stuns them and drops anyone they carry.",
          `Caged ${secs(B.capture.cageTimeoutTicks)} s, or caught twice, and you're out.`,
        ],
        marks: [
          { kind: "box", x: 370, y: 306, w: 221, h: 15, label: "Rescuing", side: "below" },
          { kind: "box", x: 20, y: 110, w: 110, h: 17, label: "Captured", side: "right" },
        ],
      },
      {
        image: "s-escape.webp",
        alt: "An open escape gate with a glowing green exit zone on the ground, and the gate-open notice at the top.",
        heading: "Escape",
        lines: [
          `Once ${B.objectives.required} machines are done, hold {interact} at a gate switch (${secs(B.gate.workTicks)} s of work).`,
          `Stand in the green exit for ${secs(B.escape.holdTicks)} s to escape.`,
        ],
        marks: [
          { kind: "box", x: 331, y: 40, w: 298, h: 36, label: "Gate open", side: "right" },
          { kind: "ring", x: 518, y: 312, r: 40, label: "Exit", side: "right" },
        ],
      },
      {
        image: "s-milk.webp",
        alt: "First-person view milking a cow in the dairy barn, with the milking progress bar.",
        heading: "Extras",
        lines: [
          `Milking a cow ({interact}) gives +${B.milk.health} health for the round.`,
          "Bells, light switches, the tractor, and {roll} to roll round props. Out of the round? {spectate} to watch.",
        ],
        marks: [
          { kind: "box", x: 370, y: 306, w: 221, h: 15, label: "Milking", side: "below" },
        ],
      },
    ],
  },
  hunter: {
    title: "Hunter",
    blurb: "Find the fakes, capture, guard the prisons.",
    slides: [
      {
        image: "lineup.webp",
        alt: lineup,
        heading: "Pick the Hunter",
        lines: [
          "Only one player can be Hunter. Press {pick} to take it, {enter} to go onto the farm, {ready} when ready.",
        ],
        marks: [
          { kind: "box", x: 484, y: 338, w: 230, h: 50, label: "One Hunter", side: "right" },
        ],
      },
      {
        image: "h-blind.webp",
        alt: "The hunter's blacked-out view during the survivors' head start.",
        heading: "Your goal",
        lines: [
          `Catch every survivor, or stop them escaping for ${roundMin} minutes.`,
          `You're blindfolded for the first ${prep} s.`,
        ],
        marks: [
          { kind: "box", x: 300, y: 225, w: 360, h: 85, label: "Released when this hits 0", side: "below" },
        ],
      },
      {
        image: "h-spot.webp",
        alt: "Two identical blue oil drums side by side near the barn.",
        heading: "Disguises",
        lines: [
          "Survivors look exactly like real props, and decoys look exactly like survivors.",
          `A missed skill check is loud and marks that machine on your screen for ${B.skillCheck.failRevealSeconds} s.`,
        ],
        marks: [
          { kind: "box", x: 385, y: 240, w: 125, h: 100, label: "Prop or survivor?", side: "left" },
        ],
      },
      {
        image: "h-swing.webp",
        alt: "The hunter's swing hitting a disguised survivor, with a health bar over the drum.",
        heading: "Swing",
        lines: [
          "{primary} swings. A survivor shows a health bar when hit; a real prop doesn't.",
          "Three hits down a survivor.",
        ],
        marks: [
          { kind: "box", x: 420, y: 170, w: 210, h: 160, label: "A survivor!", side: "right" },
        ],
      },
      {
        image: "h-scan.webp",
        alt: "The hunter's Prop Scan result in the barn: one disguised survivor nearby, ahead.",
        heading: "Scan and slam",
        lines: [
          `{ability1} counts disguised survivors within ${B.abilities.scan.radius} m and lights the side they're on (${secs(B.abilities.scan.cooldownTicks)} s cooldown).`,
          `{ability2} flings everything within ${B.abilities.slam.radius} m (${secs(B.abilities.slam.cooldownTicks)} s cooldown).`,
        ],
        marks: [
          { kind: "ring", x: 480, y: 270, r: 62 },
          { kind: "box", x: 408, y: 335, w: 144, h: 22, label: "Scan result", side: "below" },
          { kind: "box", x: 748, y: 484, w: 199, h: 43, label: "{ability1} · {ability2}", side: "above" },
        ],
      },
      {
        image: "h-carry.webp",
        alt: "The hunter carrying a survivor to the pasture pen, with the prison guide and the lock-up prompt.",
        heading: "Carry and lock",
        lines: [
          "{interact} picks up a downed survivor. Hold {interact} at a prison lock to lock them in.",
          `They break free after ${secs(B.carry.maxTicks)} s, or if a prop lands on your head.`,
        ],
        marks: [
          { kind: "box", x: 371, y: 82, w: 219, h: 23, label: "Nearest prison", side: "right" },
          { kind: "box", x: 221, y: 373, w: 518, h: 32, label: "Lock them in", side: "above" },
        ],
      },
      {
        image: "h-machine.webp",
        alt: "A survivor in human form working on the barn generator, its lamp sparking.",
        heading: "Machines and prisons",
        lines: [
          "A machine being repaired sparks and flickers.",
          `A survivor caught twice, or caged ${secs(B.capture.cageTimeoutTicks)} s, is out.`,
        ],
        marks: [
          { kind: "box", x: 405, y: 170, w: 130, h: 195, label: "Caught working", side: "right" },
        ],
      },
    ],
  },
};
