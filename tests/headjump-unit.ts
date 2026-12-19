/**
 * Head-jump stun, offline: real Rapier bodies and the shared movement step,
 * the server's HeadJumpSystem and RoundSystem, wired the way NiddyRoom wires
 * them (every body moves, bodies are pushed apart, then head-jumps, then the round).
 *
 * Covers: a jump from beside the hunter for every prop size, a fall from
 * above, the exact 7 s stun (frozen: no walking, jumping or slam), the
 * survivor being carried dropped and freed, prisoners never freed, a stun with
 * nobody carried, misses, one landing = one trigger, immunity (no stun-lock),
 * the per-survivor cooldown, simultaneous jumpers, humans and decoys never
 * trigger, nothing outside the active phase.
 */
import {
  BALANCE, Button, DEFAULT_TIMING, FARM_MAP, FIXED_DT, HUNTER_FORM, HUMAN_FORM, NO_PROP, copyMoveState, createMoveState, formSpec, initPhysics, propType,
  type MoveInput, type RoundEventMessage, type Vec3,
} from "@niddynight/shared";
import { PlayerBodies } from "../server/src/physics/PlayerBodies.js";
import { HeadJumpSystem, type HeadJumpOutcome } from "../server/src/systems/HeadJumpSystem.js";
import { RoundSystem, type RoundEffects, type RoundPlayer } from "../server/src/systems/RoundSystem.js";

await initPhysics();
let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);
const HJ = BALANCE.headJump;
/** Open yard: clear ground around here. */
const YARD: Vec3 = [-1, 0, -6];
const bySize = (size: "small" | "medium" | "large") => FARM_MAP.props.find((p) => propType(p.type).size === size)!.id;
const SMALL = bySize("small"), MEDIUM = bySize("medium"), LARGE = bySize("large");

type P = RoundPlayer & { decoy?: boolean };

function world() {
  const bodies = new PlayerBodies();
  const hj = new HeadJumpSystem(bodies);
  const round = new RoundSystem(bodies, FARM_MAP.round, DEFAULT_TIMING);
  round.skillChecksEnabled = false;
  const players = new Map<string, P>();
  const inputs = new Map<string, MoveInput>();
  const events: RoundEventMessage[] = [];
  const outcomes: HeadJumpOutcome[] = [];
  let tick = 2000;
  const place = (id: string, feet: Vec3) => {
    bodies.placeAt(id, feet, 0);
    for (let i = 0; i < 10; i++) bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
  };
  const fx: RoundEffects = {
    capture: (id, slot) => { bodies.setForm(id, HUMAN_FORM, createMoveState(), 0); place(id, slot); },
    release: (id, near) => place(id, [near[0], near[1], near[2]]),
    remove: () => {}, event: (e) => events.push(e), private: () => {}, skillCheck: () => {}, decoyFound: () => {}, pickUp: () => {},
  };
  const add = (id: string, role: "hunter" | "survivor", feet: Vec3, prop = NO_PROP) => {
    bodies.spawn(id, 0);
    if (role === "hunter") bodies.setForm(id, HUNTER_FORM, createMoveState(), 0);
    place(id, feet);
    if (prop !== NO_PROP) {
      const f = formSpec(FARM_MAP.props, prop);
      bodies.setForm(id, f, createMoveState(feet[0], feet[1] - f.centerToBase + 0.02, feet[2]), 0);
      for (let i = 0; i < 10; i++) bodies.step(id, { buttons: 0, yaw: 0, pitch: 0 }, FIXED_DT);
    }
    players.set(id, { role, status: role === "survivor" ? "active" : "none", alive: true, connected: true, health: 100, captures: 0, action: "", actionProgress: 0, protectedUntil: 0 });
    return players.get(id)!;
  };
  const internals = round as unknown as {
    pickUp(hunter: string, id: string, p: RoundPlayer, tick: number, fx: RoundEffects): void;
    imprison(hunter: string, prison: number, tick: number, players: ReadonlyMap<string, RoundPlayer>, fx: RoundEffects): void;
  };
  /** Puts a survivor straight into the barn cage (through the real pick-up and imprison paths, by an absent hunter). */
  const imprison = (id: string) => {
    const v = add(id, "survivor", [YARD[0] + 6, 0, YARD[2] + 6]);
    round.down(id, v, tick, fx);
    internals.pickUp("jailer", id, v, tick, fx);
    internals.imprison("jailer", 0, tick, players, fx);
    return v;
  };
  /** The hunter "H" picks a downed survivor up (they ride on the hunter; the body isn't simulated). */
  const carry = (id: string) => {
    const v = add(id, "survivor", [YARD[0] + 6, 0, YARD[2] - 6]);
    round.down(id, v, tick, fx);
    internals.pickUp("H", id, v, tick, fx);
    return v;
  };
  /** One server tick: bodies move, then head-jumps (applied like NiddyRoom does), then the round. */
  const step = (active = true) => {
    for (const id of players.keys()) {
      const p = players.get(id)!;
      if (!p.alive || p.status === "captured" || p.status === "carried") continue;
      let inp = inputs.get(id) ?? { buttons: 0, yaw: 0, pitch: 0 };
      if ((bodies.get(id)?.state.stun ?? 0) > 0) inp = { ...inp, buttons: inp.buttons & ~(Button.Attack | Button.Ability1 | Button.Ability2 | Button.Interact) };
      bodies.step(id, inp, FIXED_DT);
    }
    // Soft separation, as NiddyRoom.separateBodies runs it (head-jumps must still land with it on).
    bodies.separate([...players.keys()].filter((id) => { const p = players.get(id)!; return p.alive && p.status !== "downed" && p.status !== "carried" && p.status !== "captured"; }));
    for (const o of hj.update(tick, players, active)) {
      outcomes.push(o);
      if (o.kind === "stun") {
        round.interrupt(o.hunter, players.get(o.hunter)!);
        events.push({ kind: "stunned", who: o.hunter, until: tick + HJ.stunTicks });
        round.dropCarried(o.hunter, tick, players, fx, "jump_rescue");
      }
    }
    round.update(tick, players, () => ({ holding: false, pressedSeq: null, seq: 0 }), active, fx);
    tick++;
  };
  const run = (n: number, active = true) => { for (let i = 0; i < n; i++) step(active); };
  /** A jump: one frame with Jump held, then nothing. */
  const jump = (id: string, extra = 0) => {
    inputs.set(id, { buttons: Button.Jump | extra, yaw: 0, pitch: 0 });
    step();
    inputs.set(id, { buttons: extra, yaw: 0, pitch: 0 });
  };
  return { bodies, hj, round, players, inputs, events, outcomes, add, place, imprison, carry, step, run, jump, get tick() { return tick; } };
}
const hunterAt = (w: ReturnType<typeof world>) => w.bodies.get("H")!.state;

// ------------------------------------------------------------------ jump heights and triggers
section("Landing on the hunter's head");
for (const [label, prop] of [["small", SMALL], ["medium", MEDIUM], ["large", LARGE]] as const) {
  const w = world();
  w.add("H", "hunter", YARD);
  const p = w.imprison("P");
  const c = w.carry("C");
  const r = formSpec(FARM_MAP.props, prop).shape.radius;
  w.add("J", "survivor", [YARD[0] + 0.3 + r * 0.3, 0, YARD[2]], prop);
  w.jump("J");
  w.run(90);
  const stun = w.outcomes.filter((o) => o.kind === "stun");
  check(`a ${label} prop jumping from beside the hunter lands on their head: stun, the carried survivor is dropped, the prisoner stays`, stun.length === 1 && c.status === "active" && w.round.carriedBy("H") === null && p.status === "captured" && w.events.some((e) => e.kind === "jump_rescue" && e.who === "C"),
    `${w.outcomes.map((o) => o.kind).join(",") || "nothing"}`);
}
{
  // Exactly 7 s, frozen, then free; the hunter's capture channel is dropped.
  const w = world();
  w.add("H", "hunter", YARD);
  w.imprison("C");
  w.imprison("D");
  w.carry("K");
  w.add("J", "survivor", [YARD[0], 0, YARD[2]], SMALL);
  // Falling onto the head from above (stepping off a ledge counts too).
  const jb = w.bodies.get("J")!;
  w.bodies.placeAt("J", [YARD[0] + 0.1, 2.6, YARD[2]], 0);
  void jb;
  w.inputs.set("H", { buttons: Button.Forward | Button.Jump | Button.Ability2, yaw: 0, pitch: 0 });
  let stunAt = -1;
  for (let i = 0; i < 60 && stunAt < 0; i++) {
    w.step();
    if (hunterAt(w).stun > 0) stunAt = w.tick;
  }
  const h0 = { ...hunterAt(w) };
  check("a prop dropping onto the hunter's head from above stuns them", stunAt > 0 && h0.stun === HJ.stunTicks - 0 || h0.stun === HJ.stunTicks, `stun ${h0.stun}`);
  const freed = w.events.filter((e) => e.kind === "jump_rescue").map((e) => e.who);
  check("only the survivor being carried is freed; prisoners stay locked up", freed.length === 1 && freed[0] === "K" && w.players.get("K")!.status === "active" && w.players.get("C")!.status === "captured" && w.players.get("D")!.status === "captured");
  // The jumper and the freed survivor land beside the hunter and would push them a little (BALANCE.bodyPush):
  // move them clear, so this measures only what the hunter's own input does.
  w.bodies.placeAt("J", [YARD[0] + 8, 0, YARD[2]], 0);
  w.bodies.placeAt("K", [YARD[0] - 8, 0, YARD[2]], 0);
  const h1 = { ...hunterAt(w) };
  let frames = 0, moved = 0, rose = 0, slam = 0;
  while (hunterAt(w).stun > 0 && frames < 1000) {
    w.step();
    frames++;
    const s = hunterAt(w);
    moved = Math.max(moved, Math.hypot(s.x - h1.x, s.z - h1.z));
    rose = Math.max(rose, s.y - h1.y);
    slam = Math.max(slam, s.skillTicks);
  }
  check(`the stun lasts exactly ${HJ.stunTicks / 60} s (${HJ.stunTicks} ticks)`, frames === HJ.stunTicks, `${frames} ticks`);
  check("while stunned the hunter can't walk, jump or slam", moved < 0.02 && rose < 0.02 && slam === 0, `moved ${moved.toFixed(3)} m, rose ${rose.toFixed(3)} m`);
  // A slam held through the stun fires when it ends if its cooldown ran out meanwhile (short testing-branch
  // cooldown): let its wind-up and recovery pass too.
  w.run(30 + BALANCE.abilities.slam.windupTicks + BALANCE.abilities.slam.recoveryTicks);
  check("after the stun the hunter moves again", Math.hypot(hunterAt(w).x - h0.x, hunterAt(w).z - h0.z) > 0.5);
  check("the copy of the state used by prediction carries the stun", copyMoveState({ ...createMoveState(), stun: 37 }, createMoveState()).stun === 37);
}

section("Misses, repeats, nobody carried");
{
  const w = world();
  w.add("H", "hunter", YARD);
  w.imprison("C");
  w.add("J", "survivor", [YARD[0] + 1.3, 0, YARD[2]], SMALL);
  w.jump("J");
  w.run(90);
  check("a jump next to (not onto) the hunter does nothing", w.outcomes.length === 0 && hunterAt(w).stun === 0);
}
{
  const w = world();
  w.add("H", "hunter", YARD);
  w.imprison("C");
  w.add("J", "survivor", [YARD[0] + 0.2, 0, YARD[2]], SMALL);
  w.jump("J", Button.Jump); // holding jump: re-jumps on every landing
  w.run(240);
  const n = w.outcomes.length;
  check("one landing triggers once; holding jump on the head doesn't re-trigger a stun", w.outcomes.filter((o) => o.kind === "stun").length === 1 && w.outcomes.slice(1).every((o) => o.kind === "bonk"), `${n} outcomes: ${w.outcomes.map((o) => o.kind === "bonk" ? o.reason : o.kind).join(",")}`);
}
{
  const w = world();
  w.add("H", "hunter", YARD);
  w.add("J", "survivor", [YARD[0] + 0.2, 0, YARD[2]], SMALL);
  w.jump("J");
  w.run(90);
  const o = w.outcomes[0];
  check("with nobody carried the hunter is still stunned (nothing to drop)", w.outcomes.length === 1 && o?.kind === "stun" && hunterAt(w).stun > 0 && w.hj.readyAt("J") > 0 && !w.events.some((e) => e.kind === "jump_rescue"));
}

section("No stun-lock: immunity, cooldowns, simultaneous jumpers");
{
  const w = world();
  w.add("H", "hunter", YARD);
  w.carry("C1");
  w.add("A", "survivor", [YARD[0] + 0.2, 0, YARD[2]], SMALL);
  w.add("B", "survivor", [YARD[0] - 0.2, 0, YARD[2]], SMALL);
  // Both jump on the same tick.
  w.inputs.set("A", { buttons: Button.Jump, yaw: 0, pitch: 0 });
  w.inputs.set("B", { buttons: Button.Jump, yaw: 0, pitch: 0 });
  w.step();
  w.inputs.delete("A");
  w.inputs.delete("B");
  w.run(90);
  const stuns = w.outcomes.filter((o) => o.kind === "stun").length;
  const freed = w.events.filter((e) => e.kind === "jump_rescue").length;
  check("two jumpers landing together: one stun, the carried survivor freed, the other just bonks", stuns === 1 && freed === 1 && w.outcomes.length === 2, w.outcomes.map((o) => o.kind === "bonk" ? o.reason : o.kind).join(","));
  // During the stun, and for the immunity after it: bonks only.
  const left = w.hj.immunityOf("H") - w.tick;
  const stunLeft = hunterAt(w).stun;
  check(`immunity runs ${HJ.immunityTicks / 60} s past the end of the stun`, Math.abs(left - (stunLeft + HJ.immunityTicks)) <= 1, `${left} ticks from now, stun ${stunLeft} left`);
  w.run(HJ.stunTicks); // stun over, immune
  w.add("E", "survivor", [YARD[0] + 0.2, 0, YARD[2] + 0.1], SMALL);
  w.jump("E");
  w.run(90);
  const last = w.outcomes.at(-1)!;
  check("a fresh jumper during the immunity only bonks (no stun-lock)", last.kind === "bonk" && last.reason === "immune" && hunterAt(w).stun === 0);
  // After the immunity, the jumper who already stunned is still on cooldown; a different one isn't.
  while (w.tick < w.hj.immunityOf("H") + 5) w.step();
  const who = w.outcomes.find((o) => o.kind === "stun")!.jumper;
  w.place(who, [YARD[0] + 0.2, 0, YARD[2]]);
  w.run(5);
  w.jump(who);
  w.run(90);
  const cd = w.outcomes.at(-1)!;
  if (HJ.cooldownTicks > HJ.stunTicks + HJ.immunityTicks) {
    check(`the same survivor can't stun again within ${HJ.cooldownTicks / 60} s`, cd.kind === "bonk" && cd.reason === "cooldown", cd.kind === "bonk" ? cd.reason : cd.kind);
    w.place("E", [YARD[0] - 0.2, 0, YARD[2]]);
    w.run(5);
    w.jump("E");
    w.run(90);
    check("after the immunity another survivor can stun again", w.outcomes.at(-1)!.kind === "stun" && hunterAt(w).stun > 0);
  } else {
    // Testing branch: the cooldown (1 s) is shorter than stun + immunity, so only the immunity limits stuns.
    check(`cooldown ${HJ.cooldownTicks / 60} s < stun + immunity: the same survivor stuns again after the immunity`, cd.kind === "stun" && hunterAt(w).stun > 0, cd.kind === "bonk" ? cd.reason : cd.kind);
  }
}

section("Who can trigger it");
{
  const w = world();
  w.add("H", "hunter", YARD);
  w.imprison("C");
  w.add("S", "survivor", YARD);
  w.bodies.placeAt("S", [YARD[0], 2.6, YARD[2]], 0); // an undisguised survivor dropping onto the head
  w.run(60);
  check("an undisguised survivor never triggers it", w.outcomes.length === 0);
  const d = w.add("D", "survivor", YARD, SMALL);
  d.decoy = true;
  w.bodies.placeAt("D", [YARD[0], 2.6, YARD[2]], 0);
  w.run(60);
  check("a decoy never triggers it", w.outcomes.length === 0);
  w.add("J", "survivor", [YARD[0] + 0.2, 0, YARD[2]], SMALL);
  w.inputs.set("J", { buttons: Button.Jump, yaw: 0, pitch: 0 });
  w.step(false);
  w.inputs.delete("J");
  w.run(90, false);
  check("outside the active phase nothing happens", w.outcomes.length === 0);
}

console.log(failures === 0 ? "\nAll head-jump checks passed." : `\n${failures} head-jump check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
