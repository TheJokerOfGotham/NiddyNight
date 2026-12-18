/**
 * Controller layouts, offline: pads the browser doesn't map are translated to
 * the standard (Xbox-order) layout before the game reads them.
 * Also the analog tractor controls.
 *   npm run test:gamepad
 */
import { padDrive } from "../client/src/player/padDrive.js";
import { SELECTABLE_LAYOUTS, padUsbId, resolveLayout, translatePad, type PadLike } from "../client/src/player/padLayouts.js";

let failures = 0;
function check(name: string, ok: boolean, detail = ""): void {
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
}

/** A raw pad with `count` buttons, the given raw buttons held and `axes` axes at rest. */
function pad(id: string, mapping: string, count: number, held: number[] = [], axes: number[] = [0, 0, 0, 0, 0, 0, 0, 0]): PadLike {
  return { id, mapping, axes, buttons: Array.from({ length: count }, (_, i) => ({ pressed: held.includes(i), value: held.includes(i) ? 1 : 0 })) };
}
const NAMES = ["A", "B", "X", "Y", "LB", "RB", "LT", "RT", "View", "Start"];
const read = (p: PadLike, kind = resolveLayout(p).kind) => translatePad(p, kind).pressed.flatMap((on, i) => (on ? [NAMES[i] ?? `#${i}`] : []));

// An Android-style pad (EvoFox One S, BETOP, ShanWan...) on Linux: raw HID order, no browser mapping.
const EVO = "Generic USB Gamepad (Vendor: 1234 Product: abcd)";
const raw = (held: number[]) => pad(EVO, "", 16, held);
check("an unmapped 16-button pad is detected as the generic (Android-style) layout", resolveLayout(raw([])).kind === "hid-gamepad" && resolveLayout(raw([])).source === "detected");
check("its B (raw 0) reads as B, not A (B no longer jumps)", read(raw([0])).join() === "B", read(raw([0])).join());
check("its A (raw 1) reads as A", read(raw([1])).join() === "A");
check("its RB (raw 7) reads as RB, not RT (RB no longer swings / copies)", read(raw([7])).join() === "RB", read(raw([7])).join());
check("its RT (raw 9) reads as RT, not Start (RT no longer pauses)", read(raw([9])).join() === "RT", read(raw([9])).join());
check("its Start (raw 11) reads as Start, X raw 4 and Y raw 3 as X / Y", read(raw([11])).join() === "Start" && read(raw([4])).join() === "X" && read(raw([3])).join() === "Y");
const hat = translatePad(pad(EVO, "", 16, [], [0.5, -0.2, 0.1, 0.9, -1, -1, 1, -1]), "hid-gamepad");
check("its D-pad (a hat on the last two axes) reads as D-pad buttons; sticks pass through", hat.pressed[15] === true && hat.pressed[12] === true && hat.pressed[14] === false && hat.axes.join() === "0.5,-0.2,0.1,0.9");
const trig = translatePad(pad(EVO, "", 16, [], [0, 0, 0, 0, 0.6, -1, 0, 0]), "hid-gamepad");
check("analog triggers on their own axes are read (RT axis 4)", Math.abs(trig.values[7]! - 0.8) < 1e-9 && trig.values[6] === 0, `LT ${trig.values[6]} RT ${trig.values[7]}`);

// Browser-mapped pads are used as they are.
const xbox = pad("Xbox Wireless Controller (STANDARD GAMEPAD Vendor: 045e Product: 0b13)", "standard", 17, [0, 7]);
check("a browser-mapped (standard) pad is read unchanged", resolveLayout(xbox).source === "browser" && read(xbox).join() === "A,RT");

// Known devices, Firefox ids, Xbox raw, and the player's own choice.
check("a known device is picked by its USB id (Chromium and Firefox ids)", padUsbId("ShanWan (Vendor: 2563 Product: 0575)") === "2563:0575" && padUsbId("20bc-5500-ShanWan") === "20bc:5500"
  && resolveLayout(pad("20bc-5500-ShanWan Gamepad", "", 12)).source === "known device");
check("an unmapped Xbox pad on Linux is read with the Xbox raw layout", resolveLayout(pad("045e-028e-Microsoft X-Box 360 pad", "", 11)).kind === "xinput-raw");
check("an unrecognised pad is flagged (read as standard)", resolveLayout(pad("Odd pad", "", 20)).kind === "unknown");
check("the player's chosen layout wins over detection", resolveLayout(raw([]), "dinput-ps").kind === "dinput-ps" && resolveLayout(xbox, "hid-gamepad").source === "chosen");
check("every selectable layout translates without errors", SELECTABLE_LAYOUTS.every((k) => translatePad(raw([0, 5, 9]), k).pressed.length === 17));

// Driving the tractor: analog pedals and steering.
const d = (gas: number, brake: number, x: number, y = 0) => { const r = padDrive(gas, brake, x, y); return r && `${r.throttle},${r.steer}`; };
check("driving: nothing touched (or only drift) leaves the keyboard in charge", d(0, 0, 0) === null && d(0.05, 0.05, 0.1, -0.3) === null);
check("driving: full gas, full brake, full left and right", d(1, 0, 0) === "100,0" && d(0, 1, 0) === "-100,0" && d(0, 0, -1) === "0,100" && d(0, 0, 1) === "0,-100");
const part = padDrive(0.5, 0, -0.5, 0)!;
check("driving: half pressed is partial, with finer steering near the middle", part.throttle > 30 && part.throttle < 60 && part.steer > 10 && part.steer < 42, `${part.throttle},${part.steer}`);
check("driving: the stick alone drives too; steering with a little tilt adds no throttle", d(0, 0, 0, -1) === "100,0" && d(0, 0, 0, 1) === "-100,0" && d(0, 0, -1, -0.4) === "0,100");
check("driving: with a pedal down the stick only steers", d(0, 1, 0, -1) === "-100,0");

if (failures) {
  console.log(`\n${failures} gamepad check(s) FAILED.`);
  process.exit(1);
}
console.log("\nAll gamepad checks passed.");
