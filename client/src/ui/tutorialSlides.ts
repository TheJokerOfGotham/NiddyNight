/**
 * How to Play: slide content, one list per role. Pure data, rendered by
 * Tutorial.ts. Every number here is taken from shared/src/constants/balance.ts
 * (and the key bindings in KeyboardInput / GameSession); keep them in step if
 * the balance changes.
 *
 * Images are real in-game screenshots (1440×810 WebP, High) in client/public/tutorial/, taken by
 * `npm run tutorial:shots`. Marks are drawn over them in a 960×540 space, whatever the picture's size:
 *  - box:   a highlighted rectangle,
 *  - ring:  a highlighted circle,
 *  - arrow: a pointer from `from` to `to`,
 * each with an optional label placed on one side (`at` for arrows: the tail).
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

export type KeyToken = "interact" | "primary" | "revert" | "ability1" | "ability2" | "roll" | "ready" | "mic" | "global" | "spectate" | "pick" | "enter" | "menu" | "map";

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
      ready: p("ready"), mic: p("mic"), global: p("global"), spectate: lr, pick: lr, enter: padTok(PAD_BUTTON.A), menu: padTok(PAD_BUTTON.Start), map: p("map"),
    };
  }
  return {
    interact: k("interact"), primary: mouseTok("Left click"), revert: k("revert"), ability1: k("ability1"), ability2: k("ability2"), roll: k("roll"),
    ready: k("ready"), mic: k("mic"), global: k("global"), spectate: `${keyTok("1")}–${keyTok("9")}`, pick: `${keyTok("1")} / ${keyTok("2")}`,
    enter: k("ready"), menu: keyTok("Esc"), map: k("map"),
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

/** "above-end": above, and ending at the mark's right edge. */
export type LabelSide = "above" | "above-end" | "below" | "left" | "right";

export type TutorialMark =
  | { kind: "box"; x: number; y: number; w: number; h: number; label?: string; side?: LabelSide }
  | { kind: "ring"; x: number; y: number; r: number; label?: string; side?: LabelSide }
  | { kind: "arrow"; from: [number, number]; to: [number, number]; label?: string; side?: LabelSide };

export interface TutorialSlide {
  /** File name in /tutorial/ (WebP, 16:9). */
  image: string;
  /** Short description of the screenshot for screen readers. */
  alt: string;
  heading: string;
  /** 2–3 short lines. */
  lines: string[];
  marks: TutorialMark[];
}

/** The space the marks are placed in. */
export const TUTORIAL_IMAGE_SIZE = { w: 960, h: 540 } as const;

const B = BALANCE;
const prep = secs(B.match.preparationTicks);
const roundMin = Math.round(B.match.roundTicks / 3600);
const lineup = "The character lineup: everyone in the room side by side with names above them, and the two roles at the left.";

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
          { kind: "box", x: 32, y: 144, w: 153, h: 46, label: "Survivor", side: "right" },
          { kind: "box", x: 32, y: 462, w: 133, h: 44, label: "Onto the farm", side: "above" },
        ],
      },
      {
        image: "s-goal.webp",
        alt: "A survivor in the barn during the head start, with the countdown and the machine bars at the top left.",
        heading: "Get off the farm",
        lines: [
          `Repair ${B.objectives.required} of the 7 machines, then open a gate. One survivor escaping wins it for the team.`,
          `You get a ${prep}-second head start while the Hunter is blindfolded.`,
        ],
        marks: [
          { kind: "box", x: 20, y: 16, w: 104, h: 76, label: "Head start · machines fixed", side: "right" },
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
        alt: "A survivor repairing the barn generator, with the skill-check ring beside the crosshair.",
        heading: "Fix the machines",
        lines: [
          "In human form, hold {interact} at a machine. The yellow guide shows the next one.",
          "Tap {interact} when the needle is in the zone. A miss is loud and shows the Hunter the machine.",
        ],
        marks: [
          { kind: "ring", x: 480, y: 230, r: 26, label: "Next machine", side: "left" },
          { kind: "box", x: 500, y: 220, w: 100, h: 100, label: "Skill check", side: "right" },
        ],
      },
      {
        image: "s-danger.webp",
        alt: "The hunter standing a few metres away from a survivor disguised as a barrel, with the screen edges darkened.",
        heading: "When the Hunter is near",
        lines: [
          `Dark edges and a heartbeat mean the Hunter is close. {ability1} drops a decoy (${B.abilities.decoy.maxPerSurvivorPerRound} a round), {ability2} dashes.`,
          `Bigger disguises take more hits. Without one, three down you. Uncaught, you get back up after ${secs(B.downed.recoverTicks)} s.`,
        ],
        marks: [
          { kind: "box", x: 424, y: 222, w: 52, h: 104, label: "The Hunter", side: "left" },
          { kind: "box", x: 788, y: 438, w: 152, h: 84, label: "{ability1} decoy · {ability2} dash", side: "above-end" },
        ],
      },
      {
        image: "s-rescue.webp",
        alt: "A survivor holding the lock of the pasture pen, with the ring around the key half full.",
        heading: "Rescue",
        lines: [
          `Hold {interact} at a prison lock for ${secs(B.rescue.channelTicks)} s to free who's inside.`,
          "Props can jump again in the air. Landing on the Hunter's head stuns them and drops anyone they carry.",
          `Caged ${secs(B.capture.cageTimeoutTicks)} s, or caught twice, and you're out.`,
        ],
        marks: [
          { kind: "ring", x: 527, y: 270, r: 34, label: "Rescuing", side: "right" },
          { kind: "box", x: 838, y: 45, w: 104, h: 26, label: "Captured", side: "left" },
        ],
      },
      {
        image: "s-escape.webp",
        alt: "An open escape gate with a glowing green exit zone on the ground, and 'Gate open' under the clock.",
        heading: "Escape",
        lines: [
          `Once ${B.objectives.required} machines are done, hold {interact} at a gate switch (${secs(B.gate.workTicks)} s of work).`,
          `Stand in the green exit for ${secs(B.escape.holdTicks)} s to escape.`,
        ],
        marks: [
          { kind: "box", x: 20, y: 58, w: 90, h: 30, label: "Gate open", side: "right" },
          { kind: "box", x: 420, y: 290, w: 120, h: 38, label: "Exit", side: "right" },
        ],
      },
      {
        image: "s-milk.webp",
        alt: "First-person view milking a cow in the dairy barn, with the milking ring.",
        heading: "Extras",
        lines: [
          `{map} opens the map. Milking a cow ({interact}) gives +${B.milk.health} health for the round.`,
          "Bells, light switches, the tractor, and {roll} to roll round props. Out of the round? {spectate} to watch.",
        ],
        marks: [
          { kind: "ring", x: 527, y: 270, r: 34, label: "Milking", side: "right" },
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
          { kind: "box", x: 32, y: 195, w: 139, h: 46, label: "One Hunter", side: "right" },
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
          { kind: "box", x: 20, y: 419, w: 127, h: 102, label: "Released when this hits 0", side: "right" },
        ],
      },
      {
        image: "h-spot.webp",
        alt: "Two identical blue oil drums side by side by the farmhouse.",
        heading: "Disguises",
        lines: [
          "Survivors look exactly like real props, and decoys look exactly like survivors.",
          `A missed skill check is loud and marks that machine on your screen for ${B.skillCheck.failRevealSeconds} s.`,
        ],
        marks: [
          { kind: "box", x: 332, y: 222, w: 324, h: 114, label: "Prop or survivor?", side: "above" },
        ],
      },
      {
        image: "h-swing.webp",
        alt: "The hunter's swing hitting a disguised survivor, with a health bar over the drum.",
        heading: "Swing",
        lines: [
          "{primary} swings. A survivor shows a health bar when hit; a real prop doesn't.",
          "Hits break the disguise first, then three down the survivor.",
        ],
        marks: [
          { kind: "box", x: 340, y: 144, w: 180, h: 176, label: "A survivor!", side: "right" },
        ],
      },
      {
        image: "h-scan.webp",
        alt: "The hunter's Prop Scan result in the farmyard: one disguised survivor nearby, ahead.",
        heading: "Scan and slam",
        lines: [
          `{ability1} counts disguised survivors within ${B.abilities.scan.radius} m and lights the side they're on (${secs(B.abilities.scan.cooldownTicks)} s cooldown).`,
          `{ability2} flings everything within ${B.abilities.slam.radius} m (${secs(B.abilities.slam.cooldownTicks)} s cooldown).`,
        ],
        marks: [
          { kind: "ring", x: 480, y: 270, r: 60 },
          { kind: "box", x: 444, y: 331, w: 72, h: 26, label: "Scan result", side: "right" },
          { kind: "box", x: 838, y: 444, w: 102, h: 78, label: "{ability1} · {ability2}", side: "above-end" },
        ],
      },
      {
        image: "h-carry.webp",
        alt: "The hunter carrying a survivor to the pasture pen, with the prison mark and the lock-up prompt.",
        heading: "Carry and lock",
        lines: [
          "{interact} picks up a downed survivor. Hold {interact} at a prison lock to lock them in.",
          `They break free after ${secs(B.carry.maxTicks)} s, or if a prop lands on your head.`,
        ],
        marks: [
          { kind: "ring", x: 562, y: 171, r: 28, label: "Nearest prison", side: "left" },
          { kind: "box", x: 508, y: 251, w: 94, h: 38, label: "Lock them in", side: "below" },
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
          { kind: "box", x: 446, y: 144, w: 84, h: 236, label: "Caught working", side: "left" },
        ],
      },
    ],
  },
};
