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

export const TUTORIALS: Record<TutorialRole, { title: string; blurb: string; slides: TutorialSlide[] }> = {
  survivor: {
    title: "Survivor",
    blurb: "Hide as props, repair machines, escape.",
    slides: [
      {
        image: "lineup.webp",
        alt: "The character lineup: everyone in the room side by side with name tags, and the role cards below.",
        heading: "Choose your role",
        lines: [
          "Joining a room puts you in the lineup with everyone else. Pick Survivor ({pick}).",
          "Then go to the farm ({enter}) to warm up. Press {ready} there when you're ready.",
          "The match starts when everyone is ready (4–6 players, exactly one Hunter).",
        ],
        marks: [
          { kind: "box", x: 235, y: 353, w: 241, h: 50, label: "Pick a role", side: "left" },
          { kind: "box", x: 235, y: 429, w: 266, h: 58, label: "Go to the farm", side: "left" },
          { kind: "box", x: 395, y: 108, w: 150, h: 42, label: "Who's ready", side: "below" },
        ],
      },
      {
        image: "s-goal.webp",
        alt: "A survivor in the barn during the head start, with the countdown and machine counter at the top.",
        heading: "Hide, repair, escape",
        lines: [
          `You get a ${secs(BALANCE.match.preparationTicks)}-second head start while the hunter is blindfolded.`,
          "Repair 5 of the 7 machines to power the escape gates, then open one.",
          "If even one survivor escapes, the survivors win.",
        ],
        marks: [
          { kind: "box", x: 360, y: 51, w: 240, h: 28, label: "Head start · machines repaired", side: "below" },
          { kind: "box", x: 426, y: 15, w: 108, h: 26, label: "Your role", side: "right" },
        ],
      },
      {
        image: "s-disguise.webp",
        alt: "The crosshair turns yellow over a blue oil drum during the lobby warm-up.",
        heading: "Become a prop",
        lines: [
          "Aim at a prop: a yellow crosshair means you can copy it. Press {primary} to become it.",
          "Red means someone already copied that prop. Press {revert} to turn back.",
          "Practise in the lobby warm-up while you wait for the match.",
        ],
        marks: [
          { kind: "ring", x: 480, y: 270, r: 16, label: "Yellow = copy it", side: "right" },
          { kind: "box", x: 438, y: 202, w: 82, h: 140 },
        ],
      },
      {
        image: "s-abilities.webp",
        alt: "A survivor disguised as an oil drum, with the decoy and burst ability cards and the disguise bar.",
        heading: "Disguise powers",
        lines: [
          "{ability1} drops a decoy copy of your prop beside you (2 per round). {ability2} is a quick burst of speed.",
          "Props can't sprint, but they jump higher, and round props roll with {roll}.",
          "Your disguise has its own health. If it breaks, you're human again.",
        ],
        marks: [
          { kind: "box", x: 774, y: 467, w: 172, h: 59, label: "{ability1} decoy · {ability2} burst", side: "above" },
          { kind: "box", x: 13, y: 486, w: 186, h: 39, label: "Disguise · health", side: "above" },
        ],
      },
      {
        image: "s-repair.webp",
        alt: "A survivor repairing a machine, with a skill-check gauge below the progress bar.",
        heading: "Repair machines",
        lines: [
          "Follow the yellow guide to a machine and hold {interact} to repair it, in normal form (not disguised). Progress is kept.",
          "When a skill check appears, press {interact} while the needle is in the yellow zone.",
          "A miss shows the hunter that machine for 6 s. A machine takes 90 s alone; up to 4 survivors can repair it together, faster.",
        ],
        marks: [
          { kind: "box", x: 322, y: 129, w: 315, h: 28, label: "Next objective", side: "right" },
          { kind: "box", x: 386, y: 316, w: 188, h: 130, label: "Skill check", side: "right" },
        ],
      },
      {
        image: "s-downed.webp",
        alt: "A downed survivor (an oil drum on its side) with the hunter standing close by.",
        heading: "Taking hits",
        lines: [
          "The hunter can hurt you disguised or not. Three hits down you, and a disguise drops when you go down.",
          "Down, you can only crawl, slowly. Your health bar fills with red until you get back up.",
          "A small disguise breaks on the second hit; bigger props last longer.",
          "If the hunter picks you up, you're carried to a prison. Struggle for 25 s and you break free.",
        ],
        marks: [
          { kind: "box", x: 13, y: 505, w: 186, h: 22, label: "Health", side: "above" },
          { kind: "ring", x: 800, y: 290, r: 105, label: "Hunter", side: "left" },
        ],
      },
      {
        image: "s-rescue.webp",
        alt: "A captured teammate in the barn cage, seen by a disguised survivor.",
        heading: "Rescue your team",
        lines: [
          "The hunter carries captives to one of 4 prisons. Hold {interact} at its lock for 5 s to free them.",
          "Land on the hunter's head as a prop to stun them and free anyone they're carrying. It doesn't open prisons.",
          "Caged for 90 s, or captured a second time, and that survivor is out.",
        ],
        marks: [
          { kind: "box", x: 208, y: 182, w: 196, h: 154, label: "Captured teammate", side: "below" },
          { kind: "box", x: 306, y: 129, w: 349, h: 28, label: "Prisoners shown here", side: "right" },
        ],
      },
      {
        image: "s-danger.webp",
        alt: "The hunter winding up a Ground Slam, with a red danger ring on the ground around them.",
        heading: "Read the hunter",
        lines: [
          "A red ring on the ground means a Ground Slam is coming. Get clear of it.",
          "A heartbeat and darkening screen edges mean the hunter is close.",
          "The feed warns you when the hunter's scan picks you up.",
        ],
        marks: [
          { kind: "arrow", from: [150, 300], to: [268, 392], label: "Slam zone", side: "above" },
          { kind: "box", x: 706, y: 62, w: 240, h: 28, label: "Scan alert", side: "below" },
        ],
      },
      {
        image: "s-escape.webp",
        alt: "An open escape gate with a glowing green escape zone on the ground.",
        heading: "Escape",
        lines: [
          "When 5 machines are repaired, the gates get power. Hold {interact} at a gate's red switch: 30 s of work opens it.",
          "Letting go keeps the progress, and two survivors open it faster. Then stand in the green ring for 3 s.",
          "Every survivor who escapes counts. One is enough to win.",
        ],
        marks: [
          { kind: "box", x: 418, y: 290, w: 126, h: 34, label: "Escape zone", side: "below" },
          { kind: "box", x: 342, y: 51, w: 276, h: 28, label: "Gate open", side: "right" },
        ],
      },
      {
        image: "s-spectate.webp",
        alt: "Spectating a teammate, with the list of survivors to watch in the bottom-right corner.",
        heading: "Out of the round?",
        lines: [
          "Once you've escaped or been eliminated, you watch your teammates.",
          "Pick who to watch from the bar in the bottom right, or press {spectate}.",
          "{mic} mutes your mic. {global} switches Global Voice on so everyone can hear.",
        ],
        marks: [
          { kind: "box", x: 602, y: 483, w: 344, h: 42, label: "Pick a survivor", side: "above" },
          { kind: "box", x: 14, y: 400, w: 208, h: 76, label: "Voice", side: "above" },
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
        alt: "The character lineup: everyone in the room side by side with name tags, and the role cards below.",
        heading: "Claim the Hunter slot",
        lines: [
          "Joining a room puts you in the lineup with everyone else. Pick Hunter ({pick}) while it's free.",
          "There's only one Hunter per match: if the card says Taken, someone got there first.",
          "Go to the farm ({enter}) to warm up, and press {ready} there when you're ready.",
        ],
        marks: [
          { kind: "box", x: 484, y: 353, w: 241, h: 50, label: "One Hunter per match", side: "right" },
          { kind: "box", x: 280, y: 92, w: 108, h: 40, label: "The Hunter", side: "below" },
        ],
      },
      {
        image: "h-goal.webp",
        alt: "The hunter's blacked-out view during the survivors' head start.",
        heading: "Hunt them down",
        lines: [
          `You're blindfolded during the survivors' ${secs(BALANCE.match.preparationTicks)}-second head start.`,
          "Find survivors disguised as props and capture them before they open a gate.",
          "If nobody escapes before the 9-minute clock runs out, you win.",
        ],
        marks: [
          { kind: "box", x: 336, y: 240, w: 288, h: 60, label: "Released when this hits 0", side: "below" },
        ],
      },
      {
        image: "h-spot.webp",
        alt: "Two identical blue oil drums side by side near the barn.",
        heading: "Spot the fakes",
        lines: [
          "Survivors look exactly like real props. Watch for props that move, jump or look out of place.",
          "Two identical props side by side? One may be a survivor, the other a decoy.",
          "When a survivor misses a skill check, you see that machine for 6 s.",
        ],
        marks: [
          { kind: "box", x: 442, y: 222, w: 86, h: 122, label: "Survivor? Decoy?", side: "left" },
        ],
      },
      {
        image: "h-swing.webp",
        alt: "The hunter's swing hitting a disguised survivor, with dust flying off the drum.",
        heading: "Swing",
        lines: [
          "{primary} to swing. It has a short reach and a brief cooldown.",
          "Any survivor you hit takes damage, disguised or not. Three hits down them.",
          "Hits knock props back and can break smaller disguises.",
        ],
        marks: [
          { kind: "ring", x: 480, y: 270, r: 20, label: "Aim here", side: "left" },
          { kind: "box", x: 428, y: 148, w: 118, h: 186, label: "Hit!", side: "right" },
        ],
      },
      {
        image: "h-scan.webp",
        alt: "The hunter's Prop Scan result: one disguised survivor nearby.",
        heading: "Prop Scan (Q)",
        lines: [
          "{ability1} sends out a pulse that counts disguised survivors within 10 m, even through walls.",
          `It shows how many, never where. ${secs(BALANCE.abilities.scan.cooldownTicks)} s cooldown.`,
          "Anyone near you sees the pulse, so survivors know you scanned.",
        ],
        marks: [
          { kind: "ring", x: 480, y: 270, r: 66 },
          { kind: "box", x: 408, y: 336, w: 144, h: 22, label: "Scan result", side: "below" },
          { kind: "box", x: 774, y: 467, w: 84, h: 59, label: "{ability1}", side: "above" },
        ],
      },
      {
        image: "h-slam.webp",
        alt: "A Ground Slam shockwave flinging a disguised survivor into the air.",
        heading: "Ground Slam (F)",
        lines: [
          "{ability2} winds up, then blasts props within 4.5 m away from you.",
          "Slammed survivors take a little damage and get thrown. A slam never downs anyone.",
          `You can't move or swing while slamming. ${secs(BALANCE.abilities.slam.cooldownTicks)} s cooldown.`,
        ],
        marks: [
          { kind: "box", x: 452, y: 130, w: 128, h: 120, label: "Flung survivor", side: "right" },
          { kind: "arrow", from: [150, 250], to: [200, 330], label: "Shockwave", side: "above" },
          { kind: "box", x: 862, y: 467, w: 84, h: 59, label: "{ability2}", side: "above" },
        ],
      },
      {
        image: "h-capture.webp",
        alt: "The hunter holding E over a downed survivor, with the progress bar half full.",
        heading: "Pick up and lock up",
        lines: [
          "When a survivor goes down, stand next to them and hold {interact} for 2 s to pick them up.",
          "Carry them to any prison with room and hold {interact} at its lock for 1 s. A second capture eliminates them.",
          `Be quick: a downed survivor gets up after ${secs(BALANCE.downed.recoverTicks)} s, and a carried one breaks free after ${secs(BALANCE.carry.maxTicks)} s.`,
        ],
        marks: [
          { kind: "box", x: 368, y: 308, w: 224, h: 20, label: "Picking up", side: "below" },
          { kind: "box", x: 412, y: 156, w: 138, h: 206, label: "Downed survivor", side: "right" },
        ],
      },
      {
        image: "h-cage.webp",
        alt: "The hunter watching a captured survivor inside the barn cage.",
        heading: "Guard the prisons",
        lines: [
          "There are 4 prisons around the farm. Survivors free a captive by holding {interact} at the lock for 5 s.",
          "A prop landing on your head stuns you for 6 s and drops anyone you're carrying. Look up!",
          "A captive left for 90 s without rescue is out for good.",
        ],
        marks: [
          { kind: "box", x: 284, y: 86, w: 362, h: 372, label: "Prison", side: "above" },
          { kind: "box", x: 22, y: 148, w: 124, h: 20, label: "Captured", side: "right" },
        ],
      },
      {
        image: "h-results.webp",
        alt: "The results screen at the end of a round.",
        heading: "Winning",
        lines: [
          "Survivors win if anyone escapes. You win if time runs out or everyone is caught.",
          "Then everyone returns to the lobby for the next round.",
          "After the results everyone is back on the farm; {menu} → Back to lineup to change role.",
        ],
        marks: [
          { kind: "box", x: 268, y: 116, w: 214, h: 44, label: "Result", side: "right" },
        ],
      },
    ],
  },
};
