// Headless check of the shared movement step: gravity, grounding, jump, wall collision, steps, ramp.
import {
  initPhysics, createPhysicsWorld, createPlayerCollider, stepMovement, createMoveState,
  TEST_LEVEL, PLAYER_CENTER_HEIGHT, FIXED_DT, Button, type MoveInput, type MoveState,
} from "@niddynight/shared";

await initPhysics();
const phys = createPhysicsWorld(TEST_LEVEL);
let failures = 0;
const check = (name: string, ok: boolean, detail: string) => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}  (${detail})`);
  if (!ok) failures++;
};
function run(s: MoveState, input: MoveInput, ticks: number, onTick?: (s: MoveState) => void) {
  const c = createPlayerCollider(phys, s.x, s.y, s.z);
  for (let i = 0; i < ticks; i++) { stepMovement(phys, c, s, input, FIXED_DT); onTick?.(s); }
  phys.world.removeCollider(c, false);
  return s;
}
const fmt = (s: MoveState) => `pos=(${s.x.toFixed(2)}, ${s.y.toFixed(2)}, ${s.z.toFixed(2)}) grounded=${s.grounded}`;

// 1. Drop from 5 m: lands on ground and stays there.
let s = run(createMoveState(0, 5, 3), { buttons: 0, yaw: 0, pitch: 0 }, 120);
check("falls and lands on ground", s.grounded && Math.abs(s.y - PLAYER_CENTER_HEIGHT) < 0.05, fmt(s));

// 2. Stand for 10 s: does not sink.
s = run(s, { buttons: 0, yaw: 0, pitch: 0 }, 600);
check("does not sink through ground", Math.abs(s.y - PLAYER_CENTER_HEIGHT) < 0.05, fmt(s));

// 3. Jump: apex ~ jumpSpeed^2/(2g) = 1.06 m, lands again.
let apex = s.y;
const startY = s.y;
s = run(s, { buttons: Button.Jump, yaw: 0, pitch: 0 }, 1);
s = run(s, { buttons: 0, yaw: 0, pitch: 0 }, 90, (st) => { apex = Math.max(apex, st.y); });
check("jump reaches ~1 m", apex - startY > 0.9 && apex - startY < 1.2, `apex gain=${(apex - startY).toFixed(3)}`);
check("lands after jump", s.grounded && Math.abs(s.y - startY) < 0.05, fmt(s));

// 4. Walk north (yaw 0 = -Z) into the wall at z=-10 (thickness 0.6 -> face at z=-9.7).
s = createMoveState(0, PLAYER_CENTER_HEIGHT, 0);
s = run(s, { buttons: Button.Forward, yaw: 0, pitch: 0 }, 300);
check("blocked by wall", s.z > -9.7 + 0.3 && s.z < -9.0, fmt(s));

// 5. Sprint speed vs walk speed over 1 s on open ground heading south.
let a = run(createMoveState(0, PLAYER_CENTER_HEIGHT, 0), { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 60);
let b = run(createMoveState(0, PLAYER_CENTER_HEIGHT, 0), { buttons: Button.Forward | Button.Sprint, yaw: Math.PI, pitch: 0 }, 60);
check("sprint faster than walk", b.z > a.z * 1.4, `walk=${a.z.toFixed(2)}m sprint=${b.z.toFixed(2)}m in 1s`);

// 6. Climb the stairs onto the platform (top y = 1.0): walk east (yaw -PI/2 => +X).
s = run(createMoveState(5, PLAYER_CENTER_HEIGHT, -8), { buttons: Button.Forward, yaw: -Math.PI / 2, pitch: 0 }, 150);
check("climbs stairs onto platform", s.y > 1.0 + PLAYER_CENTER_HEIGHT - 0.1 && s.x > 9.5, fmt(s));

// 7. Walk up the ramp (north, yaw 0) to the high platform (top y = 2).
s = run(createMoveState(-12, PLAYER_CENTER_HEIGHT, 2), { buttons: Button.Forward, yaw: 0, pitch: 0 }, 170);
check("walks up ramp to platform", s.y > 2 + PLAYER_CENTER_HEIGHT - 0.1, fmt(s));

// 8. Low fence (0.9 m) blocks walking but can be jumped.
s = run(createMoveState(0, PLAYER_CENTER_HEIGHT, 19), { buttons: Button.Forward, yaw: Math.PI, pitch: 0 }, 120);
check("fence blocks walking", s.z < 22, fmt(s));
s = run(s, { buttons: Button.Forward | Button.Jump, yaw: Math.PI, pitch: 0 }, 120);
check("fence can be jumped", s.z > 22.2, fmt(s));

// 9. Determinism: same inputs twice -> identical result.
const inputs: MoveInput[] = Array.from({ length: 400 }, (_, i) => ({
  buttons: [Button.Forward, Button.Forward | Button.Jump, Button.Right | Button.Sprint, Button.Left][(i >> 5) % 4]!,
  yaw: Math.sin(i / 30), pitch: 0,
}));
const sim = () => { const st = createMoveState(1, PLAYER_CENTER_HEIGHT, 1); const c = createPlayerCollider(phys, 1, 1, 1);
  for (const inp of inputs) stepMovement(phys, c, st, inp, FIXED_DT); phys.world.removeCollider(c, false); return st; };
const r1 = sim(), r2 = sim();
check("deterministic replay", JSON.stringify(r1) === JSON.stringify(r2), fmt(r1));

console.log(failures === 0 ? "\nAll physics checks passed." : `\n${failures} physics check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
