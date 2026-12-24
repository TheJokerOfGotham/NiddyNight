/**
 * What a player can change and what is kept of it, offline: key and controller bindings, and the
 * interface preferences.   npm run test:settings
 *
 * Rebinding (swaps, both slots, keys that can't be bound, clearing, resetting), the names shown in
 * hints, what comes back after a restart, and saved settings that are old, broken or edited by hand.
 */
import { Button } from "@niddynight/shared";

let failures = 0;
const check = (name: string, ok: boolean, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!ok) failures++;
};
const section = (s: string) => console.log(`\n--- ${s}`);

const store = new Map<string, string>();
const css = new Map<string, string>(), classes = new Set<string>();
let osReduces = false;
Object.assign(globalThis, {
  localStorage: { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); }, removeItem: (k: string) => { store.delete(k); } },
  document: { documentElement: { style: { setProperty: (k: string, v: string) => { css.set(k, v); } }, classList: { toggle: (c: string, on: boolean) => { if (on) classes.add(c); else classes.delete(c); } } } },
  window: { matchMedia: () => ({ matches: osReduces }) },
});
const { Bindings, DEFAULT_KEYS, DEFAULT_PAD, KEY_ACTIONS, PAD_ACTIONS, PAD_BUTTON, keyName, padName } = await import("../client/src/input/bindings.js");
/** The game opened again: only what was saved is left. */
const reopened = (keys?: unknown, pad?: unknown) => {
  if (keys !== undefined) store.set("niddynight.keys", typeof keys === "string" ? keys : JSON.stringify(keys));
  if (pad !== undefined) store.set("niddynight.padmap", JSON.stringify(pad));
  return new Bindings();
};

section("Keys");
{
  const b = new Bindings();
  const codes = KEY_ACTIONS.flatMap((a) => DEFAULT_KEYS[a.id]).filter(Boolean);
  check("the defaults give every action a key, and no key two actions", KEY_ACTIONS.every((a) => b.actionForCode(DEFAULT_KEYS[a.id][0]!) === a.id) && new Set(codes).size === codes.length);
  let told = 0;
  const off = b.onChange(() => told++);
  const r = b.setKey("jump", 0, "KeyG");
  check("a new key works at once, the old one no longer does", r.ok && !r.swappedWith && b.buttonForCode("KeyG") === Button.Jump && b.buttonForCode("Space") === 0 && b.keyLabel("jump") === "G" && told === 1);
  const swap = b.setKey("interact", 0, "KeyR");
  check("a key that is in use swaps over, and says with what", swap.ok && swap.swappedWith === "Drop disguise" && b.actionForCode("KeyR") === "interact" && b.actionForCode("KeyE") === "revert", String(swap.swappedWith));
  b.setKey("forward", 0, "ArrowUp");
  check("an action's own second key moves instead of standing twice", b.keysOf("forward").join() === "ArrowUp," && b.actionForCode("ArrowUp") === "forward");
  const before = b.version;
  check("Esc, Tab and the browser's keys are refused, with a reason", ["Escape", "Tab", "F5", "F11", ""].every((c) => { const q = b.setKey("jump", 0, c); return !q.ok && !!q.reason; }) && b.version === before && b.actionForCode("KeyG") === "jump");
  b.clearKey("sprint", 0);
  check("a cleared key does nothing; hints name the other one", b.actionForCode("ShiftLeft") === null && b.keyLabel("sprint") === "R Shift");
  const again = reopened();
  check("the changes are there the next time", again.actionForCode("KeyG") === "jump" && again.actionForCode("KeyE") === "revert" && again.actionForCode("ShiftLeft") === null && !again.keysAreDefault);
  off();
  b.resetKeys();
  check("reset brings back the defaults, for good", b.keysAreDefault && reopened().keysAreDefault && told === 4, `told ${told} times`);
}

section("Saved keys that are old, broken or edited by hand");
{
  check("nonsense: the defaults", reopened("{not json").keysAreDefault && reopened([1, 2]).keysAreDefault && reopened({ jump: "KeyG", sprint: ["Escape", null], roll: [5, null] }).keysAreDefault);
  const twice = reopened({ jump: ["KeyG", null], roll: ["KeyG", null] });
  check("one key on two actions: the first keeps it", twice.actionForCode("KeyG") === "jump" && twice.keysOf("roll")[0] === null);
  const old = reopened({ sound: ["KeyM", null] });
  check("saved before the map had a key: M is the map now, sound gets its new default", old.actionForCode("KeyM") === "map" && old.actionForCode(DEFAULT_KEYS.sound[0]!) === "sound");
  store.clear();
}

section("Controller");
{
  const b = new Bindings();
  const held = (...on: number[]) => b.padButtons((i) => on.includes(i));
  check("every action has a button of its own", new Set(PAD_ACTIONS.map((a) => b.padOf(a.id))).size === PAD_ACTIONS.length && held(DEFAULT_PAD.jump) === Button.Jump && held(DEFAULT_PAD.jump, DEFAULT_PAD.interact) === (Button.Jump | Button.Interact) && held() === 0);
  const r = b.setPad("jump", PAD_BUTTON.X);
  check("a button in use swaps over", r.ok && r.swappedWith === "Interact" && held(PAD_BUTTON.X) === Button.Jump && held(PAD_BUTTON.A) === Button.Interact);
  check("the menu and guide buttons are refused", [PAD_BUTTON.Start, PAD_BUTTON.Home, -1, 99].every((n) => !b.setPad("jump", n).ok) && b.padOf("jump") === PAD_BUTTON.X);
  check("it is there the next time, until reset", new Bindings().padOf("jump") === PAD_BUTTON.X && (b.resetPad(), b.padIsDefault) && new Bindings().padIsDefault);
  check("two actions saved on one button: the defaults", reopened(undefined, { jump: PAD_BUTTON.X, interact: PAD_BUTTON.X }).padIsDefault && reopened(undefined, { jump: PAD_BUTTON.Start }).padIsDefault);
  check("names for hints: keys by what is printed on them, buttons by the kind of controller", keyName("KeyW") === "W" && keyName("Digit4") === "4" && keyName("ArrowLeft") === "←" && keyName(null) === "—" && padName(PAD_BUTTON.A) === "A" && padName(PAD_BUTTON.A, "ps") === "✕");
}

section("Interface preferences");
{
  // Each copy of the module is a page opened anew.
  let page = 0;
  type Prefs = typeof import("../client/src/ui/uiSettings.js");
  const open = async (saved?: unknown): Promise<Prefs> => { if (saved !== undefined) store.set("niddynight.ui", JSON.stringify(saved)); return await import(`../client/src/ui/uiSettings.js?page=${page++}`) as Prefs; };
  const p = await open();
  p.setUiPref("scale", 1.25);
  p.setUiPref("mouseSens", 2);
  p.setUiPref("map", "old");
  check("the size applies at once", css.get("--ui-scale") === "1.25");
  const q = await open();
  check("size, mouse speed and the map are there the next time", q.uiPrefs.scale === 1.25 && q.uiPrefs.mouseSens === 2 && q.uiPrefs.map === "old" && !q.uiPrefs.mouseInvert);
  const bad = (await open({ scale: 50, mouseSens: -3, skillCheck: "big", reduceMotion: 1, map: "x", mouseInvert: "yes" })).uiPrefs;
  check("values out of range or of the wrong kind can't make the game unusable", bad.scale === 1.4 && bad.mouseSens === 0.25 && bad.skillCheck === 1 && bad.reduceMotion === "auto" && bad.map === "new" && !bad.mouseInvert, JSON.stringify(bad));
  const still = () => classes.has("reduce-motion");
  osReduces = true;
  p.setUiPref("reduceMotion", "auto");
  const auto = still();
  p.setUiPref("reduceMotion", "off");
  const no = still();
  osReduces = false;
  p.setUiPref("reduceMotion", "on");
  check("Reduce motion: follows the computer's setting unless the player chose", auto && !no && still());
}

console.log(failures === 0 ? "\nAll settings checks passed." : `\n${failures} settings check(s) FAILED.`);
process.exit(failures === 0 ? 0 : 1);
