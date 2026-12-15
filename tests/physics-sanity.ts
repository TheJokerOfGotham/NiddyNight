/**
 * Movement mechanics on a small synthetic level (tests/fixtures/testLevel.ts):
 *   npm run test:physics
 *
 * Covers what the farm cannot: exact jump height, a sloped ramp, a fence of
 * known height. Walls and staircases are exercised on the real farm geometry
 * by tests/map-validation.ts, so they are not repeated here.
 *
 * Humans and every prop size class run the same shared movement step.
 */
import type RAPIER from "@dimforge/rapier3d-compat";
import {
  initPhysics, createPhysicsWorld, createFormCollider, createPlayerCollider, formSpec, stepMovement, createMoveState,
  PLAYER_CENTER_HEIGHT, FIXED_DT, Button, HUMAN_FORM, HUNTER_FORM, BALANCE, STAMINA, type FormSpec, type MoveInput, type MoveState, type PropInstance,
} from "@niddynight/shared";
import { TEST_LEVEL } from "./fixtures/testLevel.js";

await initPhysics();
const phys = createPhysicsWorld(TEST_LEVEL);
let failures = 0;
const check = (name: string, ok: boolean, detail: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  (${detail})`);
  if (!ok) failures++;
};
function run(s: MoveState, input: MoveInput, ticks: number, onTick?: (s: MoveState) => void, form: FormSpec = HUMAN_FORM) {
  const c: RAPIER.Collider = form === HUMAN_FORM ? createPlayerCollider(phys, s.x, s.y, s.z) : createFormCollider(phys, form, s.x, s.y, s.z);
  for (let i = 0; i < ticks; i++) { stepMovement(phys, c, s, input, FIXED_DT, form.params); onTick?.(s); }
  phys.world.removeCollider(c, false);
  return s;
}
const fmt = (s: MoveState) => `pos=(${s.x.toFixed(2)}, ${s.y.toFixed(2)}, ${s.z.toFixed(2)}) grounded=${s.grounded}`;
const idle = { buttons: 0, yaw: 0, pitch: 0 };

// 1. Drop from 5 m: lands on the ground and stays there for 10 s (does not sink).
let s = run(createMoveState(0, 5, 3), idle, 120);
const landed = s.grounded && Math.abs(s.y - PLAYER_CENTER_HEIGHT) < 0.05;
s = run(s, idle, 600);
check("falls, lands and stays on the ground", landed && Math.abs(s.y - PLAYER_CENTER_HEIGHT) < 0.05, fmt(s));

// 2. Jump: apex ~ jumpSpeed^2/(2g) = 1.06 m, then lands again.
let apex = s.y;
const startY = s.y;
s = run(s, { buttons: Button.Jump, yaw: 0, pitch: 0 }, 1);
s = run(s, idle, 90, (st) => { apex = Math.max(apex, st.y); });
check("jump reaches ~1 m and lands again", apex - startY > 0.9 && apex - startY < 1.2 && s.grounded && Math.abs(s.y - startY) < 0.05, `apex gain=${(apex - startY).toFixed(3)}, ${fmt(s)}`);

// 3. Sprint speed vs walk speed over 1 s on open ground heading south.
const a = run(createMoveState(0, PLAYER_CENTER_HEIGHT, 0), { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 60);
const b = run(createMoveState(0, PLAYER_CENTER_HEIGHT, 0), { buttons: Button.Forward | Button.Sprint, yaw: Math.PI, pitch: 0 }, 60);
check("sprint faster than walk", b.z > a.z * 1.4, `walk=${a.z.toFixed(2)}m sprint=${b.z.toFixed(2)}m in 1s`);

// 4. Walk up the ~17° ramp (north, yaw 0) to the high platform (top y = 2).
s = run(createMoveState(-12, PLAYER_CENTER_HEIGHT, 2), { buttons: Button.Forward, yaw: 0, pitch: 0 }, 170);
check("walks up a ramp to a platform", s.y > 2 + PLAYER_CENTER_HEIGHT - 0.1, fmt(s));

// 5. Low fence (0.9 m) blocks walking but can be jumped.
s = run(createMoveState(0, PLAYER_CENTER_HEIGHT, 19), { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 120);
check("fence blocks walking", s.z < 22, fmt(s));
s = run(s, { buttons: Button.Forward | Button.Jump, yaw: Math.PI, pitch: 0 }, 120);
check("fence can be jumped", s.z > 22.2, fmt(s));

// 6. Determinism: same inputs twice -> identical result.
const inputs: MoveInput[] = Array.from({ length: 400 }, (_, i) => ({
  buttons: [Button.Forward, Button.Forward | Button.Jump, Button.Right | Button.Sprint, Button.Left][(i >> 5) % 4]!,
  yaw: Math.sin(i / 30), pitch: 0,
}));
const sim = () => { const st = createMoveState(1, PLAYER_CENTER_HEIGHT, 1); const c = createPlayerCollider(phys, 1, 1, 1);
  for (const inp of inputs) stepMovement(phys, c, st, inp, FIXED_DT); phys.world.removeCollider(c, false); return st; };
const r1 = sim(), r2 = sim();
check("deterministic replay", JSON.stringify(r1) === JSON.stringify(r2), fmt(r1));

// --- Props (one of each size class) on the same slope and fence ---
const PROPS: PropInstance[] = [
  { id: 0, type: "bucket", pos: [0, 0, 0], yaw: 0 },
  { id: 1, type: "barrel", pos: [0, 0, 0], yaw: 0 },
  { id: 2, type: "wheelbarrow", pos: [0, 0, 0], yaw: 0 },
];
const forms = PROPS.map((p) => formSpec(PROPS, p.id));
const label = (f: FormSpec) => `${f.type!.size} ${f.type!.id}`;

// 7. Slopes: every size class climbs the ramp onto the platform (no sliding back, no sticking).
{
  const rows = forms.map((f) => {
    const st = createMoveState(-12, 0 - f.centerToBase, 2);
    let ticks = 0;
    while (st.z > -10 && ticks < 60 * 8) { run(st, { buttons: Button.Forward, yaw: 0, pitch: 0 }, 1, undefined, f); ticks++; }
    run(st, idle, 30, undefined, f);
    return { f, base: st.y + f.centerToBase, s: ticks / 60 };
  });
  check("props of every size climb the ramp", rows.every((r) => Math.abs(r.base - 2) < 0.05), rows.map((r) => `${label(r.f)} on the platform (base y ${r.base.toFixed(2)}) after ${r.s.toFixed(1)} s`).join(", "));
}
// 8. Milestone 8: props jump high enough to land on the hunter's head (1.8 m); bigger props a little less.
//    (Supersedes the M3 "about as high as a human" expectation: the spec asks for higher prop jumps.)
{
  const rows = forms.map((f) => {
    const st = createMoveState(0, 0 - f.centerToBase, 3);
    run(st, idle, 10, undefined, f);
    const base0 = st.y + f.centerToBase;
    let top = base0;
    run(st, { buttons: Button.Jump, yaw: 0, pitch: 0 }, 1, undefined, f);
    run(st, idle, 90, (x) => { top = Math.max(top, x.y + f.centerToBase); }, f);
    return { f, hop: top - base0, landed: st.grounded };
  });
  const ordered = rows[0]!.hop > rows[1]!.hop && rows[1]!.hop > rows[2]!.hop;
  check("props jump over a 1.8 m hunter's head (bigger props a little less) and land again", ordered && rows.every((r) => r.landed && r.hop > 1.85 && r.hop < 2.4), rows.map((r) => `${label(r.f)} ${r.hop.toFixed(2)} m`).join(", ") + " (human ~1.0 m, hunter 1.8 m tall)");
}
// 9. Rotation: a prop turns toward the view at its size's rate, a human instantly.
{
  const rows = forms.map((f) => {
    const st = createMoveState(0, 0 - f.centerToBase, 3);
    run(st, { buttons: Button.Forward, yaw: Math.PI / 2, pitch: 0 }, 6, undefined, f);
    return { f, turned: st.heading };
  });
  const h = createMoveState(0, PLAYER_CENTER_HEIGHT, 3);
  run(h, { buttons: Button.Forward, yaw: Math.PI / 2, pitch: 0 }, 1);
  const ordered = rows[0]!.turned > rows[1]!.turned && rows[1]!.turned > rows[2]!.turned;
  check("props turn smoothly (small fastest, large slowest); humans face the view at once", ordered && h.heading === Math.fround(Math.PI / 2) && rows.every((r) => r.turned < Math.PI / 2),
    rows.map((r) => `${label(r.f)} ${(r.turned * 180 / Math.PI).toFixed(0)}° in 0.1 s`).join(", "));
}

// 10. Tipping (pitch/roll) of each size class: bounded, settling, no flips, small > medium > large.
{
  const deg = (st: MoveState) => (Math.hypot(st.tiltX, st.tiltZ) * 180) / Math.PI;
  const rows = forms.map((f) => {
    const tip = f.params.tip!;
    const st = createMoveState(0, 0 - f.centerToBase, 3);
    let peak = 0, maxRate = 0, lastTilted = 0, t = 0;
    const track = (x: MoveState) => {
      t++;
      peak = Math.max(peak, deg(x));
      maxRate = Math.max(maxRate, Math.hypot(x.tiltVX, x.tiltVZ));
      if (deg(x) > 0) lastTilted = t;
    };
    run(st, { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 50, track, f); // run up
    run(st, { buttons: Button.Forward | Button.Jump, yaw: Math.PI, pitch: 0 }, 1, track, f); // jump while moving
    run(st, { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 60, track, f); // flight + landing
    const landedAt = t;
    run(st, idle, 240, track, f); // stop and settle
    return { f, peak, maxRate, settle: (lastTilted - landedAt) / 60, final: deg(st), limit: (tip.maxTilt * 180) / Math.PI, rateLimit: tip.maxAngVel };
  });
  check("jumping props tip believably: never past their limit, never a flip", rows.every((r) => r.peak > 0.5 && r.peak <= r.limit + 1e-3 && r.peak < 30),
    rows.map((r) => `${label(r.f)} peak ${r.peak.toFixed(1)}° (limit ${r.limit.toFixed(0)}°)`).join(", "));
  check("tip rate stays bounded", rows.every((r) => r.maxRate <= r.rateLimit + 1e-3), rows.map((r) => `${label(r.f)} ${r.maxRate.toFixed(2)}/${r.rateLimit} rad/s`).join(", "));
  check("props settle exactly upright after landing (no endless wobble)", rows.every((r) => r.final === 0 && r.settle < 2.5), rows.map((r) => `${label(r.f)} upright ${r.settle.toFixed(2)} s after landing`).join(", "));
  check("small props tip most, large props least", rows[0]!.peak > rows[1]!.peak && rows[1]!.peak > rows[2]!.peak, rows.map((r) => `${label(r.f)} ${r.peak.toFixed(1)}°`).join(" > "));
  // Steady walking: the start of a walk tips a little, then it stays upright while moving.
  const walkers = forms.map((f) => {
    const st = createMoveState(0, 0 - f.centerToBase, 3);
    run(st, { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 120, undefined, f);
    let late = 0;
    run(st, { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 60, (x) => { late = Math.max(late, deg(x)); }, f);
    return { f, late };
  });
  check("walking at a steady speed causes no wobble", walkers.every((w) => w.late === 0), walkers.map((w) => `${label(w.f)} ${w.late.toFixed(2)}°`).join(", "));
  // Running into the fence: an impact tips the prop, which then recovers.
  const crash = forms.map((f) => {
    const st = createMoveState(0, 0 - f.centerToBase, 19.5);
    let peak = 0;
    run(st, { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 90, (x) => { peak = Math.max(peak, deg(x)); }, f);
    run(st, idle, 240, undefined, f);
    return { f, peak, final: deg(st) };
  });
  check("an impact tips the prop and it recovers", crash.every((c) => c.peak > 0.2 && c.final === 0), crash.map((c) => `${label(c.f)} ${c.peak.toFixed(1)}°`).join(", "));
  const h = createMoveState(0, PLAYER_CENTER_HEIGHT, 3);
  run(h, { buttons: Button.Forward | Button.Jump, yaw: Math.PI, pitch: 0 }, 120);
  check("humans never tip", h.tiltX === 0 && h.tiltZ === 0 && h.tiltVX === 0 && h.tiltVZ === 0, "");
}

{
  // Sprint stamina: survivors sprint in bursts; the hunter doesn't tire. Sprinting east along open
  // ground (z = -30) from the west wall, reading the speed every tick.
  const S = BALANCE.survivor.stamina;
  // A fresh world: earlier checks leave bodies of their own lying around.
  const pw = createPhysicsWorld(TEST_LEVEL);
  const sprintFor = (form: FormSpec, ticks: number, st = createMoveState(-36, PLAYER_CENTER_HEIGHT, -30)) => {
    const c: RAPIER.Collider = form === HUMAN_FORM ? createPlayerCollider(pw, st.x, st.y, st.z) : createFormCollider(pw, form, st.x, st.y, st.z);
    const speeds: number[] = [];
    for (let i = 0; i < ticks; i++) {
      stepMovement(pw, c, st, { buttons: Button.Forward | Button.Sprint, yaw: -Math.PI / 2, pitch: 0 }, FIXED_DT, form.params);
      speeds.push(Math.hypot(st.vx, st.vz));
    }
    pw.world.removeCollider(c, false);
    return { st, speeds };
  };
  const { st, speeds } = sprintFor(HUMAN_FORM, S.sprintTicks + 60);
  // Every tick: full sprint while the bar lasts, then walking.
  const during = speeds.slice(30, S.sprintTicks - 2), after = speeds.slice(S.sprintTicks + 15);
  check(`survivor sprints ${S.sprintTicks / 60} s, then is winded and walks`,
    during.every((v) => Math.abs(v - BALANCE.survivor.sprintSpeed) < 0.05) && after.every((v) => Math.abs(v - BALANCE.survivor.walkSpeed) < 0.05) && st.winded,
    `${Math.min(...during).toFixed(2)}–${Math.max(...during).toFixed(2)} m/s while the bar lasts, then ${Math.min(...after).toFixed(2)}–${Math.max(...after).toFixed(2)} m/s, winded ${st.winded}`);
  // Holding sprint while winded: walking (and refilling) until the bar is back to recoverFraction.
  let ticks = 0;
  const c = createPlayerCollider(pw, st.x, st.y, st.z);
  while (st.winded && ticks < 2000) { stepMovement(pw, c, st, { buttons: Button.Forward | Button.Sprint, yaw: Math.PI / 2, pitch: 0 }, FIXED_DT, HUMAN_FORM.params); ticks++; }
  pw.world.removeCollider(c, false);
  // (60 ticks of refilling already happened at the end of the sprint above.)
  const expectRecover = Math.round(S.refillTicks * S.recoverFraction) - 60;
  check("winded: no sprint until the bar refills to the recovery mark, even holding sprint", Math.abs(ticks - expectRecover) <= 2, `${(ticks / 60).toFixed(1)} s (expected about ${(expectRecover / 60).toFixed(1)} s)`);
  // Resting refills the whole bar in refillTicks.
  const r = createMoveState(-20, PLAYER_CENTER_HEIGHT, -20);
  r.stamina = 0;
  run(r, { buttons: 0, yaw: 0, pitch: 0 }, S.refillTicks - 1);
  const almost = r.stamina;
  run(r, { buttons: 0, yaw: 0, pitch: 0 }, 1);
  check(`an empty bar refills in ${S.refillTicks / 60} s of rest`, almost < STAMINA.full && r.stamina === STAMINA.full, `${almost} -> ${r.stamina} of ${STAMINA.full}`);
  // The hunter never tires.
  const h = sprintFor(HUNTER_FORM, S.sprintTicks + 60);
  const hLate = h.speeds.slice(30);
  check("the hunter sprints without limit", hLate.every((v) => Math.abs(v - BALANCE.hunter.sprintSpeed) < 0.05) && h.st.stamina === STAMINA.full && !h.st.winded,
    `${Math.min(...hLate).toFixed(2)}–${Math.max(...hLate).toFixed(2)} m/s for ${(S.sprintTicks + 60) / 60} s, bar ${h.st.stamina}/${STAMINA.full}`);
}
{
  // Walking across open flat ground never stops dead for a tick (Rapier used to report a zero-distance
  // ground hit now and then and refuse the whole move), and it doesn't bob: at most a slow settle
  // onto the controller's 2 cm contact margin and millimetre corrections, never a visible step.
  const pw = createPhysicsWorld(TEST_LEVEL);
  const lanes: Array<[number, number, number]> = [[-36, -30, -Math.PI / 2], [-30, -36, Math.PI], [36, -30, Math.PI / 2], [30, 30, 0]];
  const res = lanes.map(([x, z, yaw]) => {
    const st = createMoveState(x, PLAYER_CENTER_HEIGHT, z);
    const c = createPlayerCollider(pw, st.x, st.y, st.z);
    let slow = 0, jump = 0, prevY = st.y;
    for (let i = 0; i < 360; i++) {
      stepMovement(pw, c, st, { buttons: Button.Forward, yaw, pitch: 0 }, FIXED_DT, HUMAN_FORM.params);
      if (i > 20) {
        if (Math.hypot(st.vx, st.vz) < BALANCE.survivor.walkSpeed - 0.05) slow++;
        jump = Math.max(jump, Math.abs(st.y - prevY));
      }
      prevY = st.y;
    }
    pw.world.removeCollider(c, false);
    return { slow, jump, y: st.y };
  });
  check("walking across flat ground never stalls for a tick and doesn't bob", res.every((r) => r.slow === 0 && r.jump < 0.01 && r.y < PLAYER_CENTER_HEIGHT + 0.021),
    res.map((r) => `${r.slow} stalls, largest step ${(r.jump * 1000).toFixed(2)} mm, at ${r.y.toFixed(3)} m`).join(" · "));
}

console.log(failures === 0 ? "\nAll physics checks passed." : `\n${failures} physics check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
