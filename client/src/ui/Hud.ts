import { MAX_PLAYERS } from "@niddynight/shared";
import { inputDevice } from "../input/device.js";
import type { Confirm, OnScreenKeyboard } from "./Dialogs.js";
import { el } from "./dom.js";
import { HitHealth } from "./HitHealth.js";
import { actionTok, renderRich } from "./glyphs.js";
import { hintKey } from "./hints.js";
import { icon } from "./icons.js";
import type { MenuNav } from "./MenuNav.js";
import type { Tutorial } from "./Tutorial.js";

/** One player before the round. */
export interface LobbyRow {
  id: string;
  name: string;
  ready: boolean;
  connected: boolean;
  /** "" (not picked), "survivor" or "hunter". */
  pick: string;
}

export interface LobbyPanel {
  code: string;
  me: string;
  players: LobbyRow[];
  countdown: number | null;
  /** What still stops the match from starting, when the ready marks don't show it ("" if nothing). */
  status: string;
  /** The local player is in the character lineup: the farm's part is hidden. */
  inLineup: boolean;
}

/** One line of the menu's player list. */
export interface PlayerRow {
  id: string;
  name: string;
  hunter: boolean;
  connected: boolean;
  /** "off" / "live" / "muted" / "blocked". */
  mic: string;
  speaking: boolean;
  /** We silenced this player locally. */
  mutedByMe: boolean;
}

/** Your own microphone: heard by your team, by everyone, or by nobody (null: no voice chat). */
export type MicState = "live" | "global" | "muted" | null;

/** A key at the bottom right: what it does as an icon, and how far its cooldown is (0..1; null: ready). */
export interface AbilitySlot {
  id: string;
  icon: string;
  key: string;
  label: string;
  cooldown: number | null;
  /** How many are left (undefined: not counted). */
  left?: number;
}

/** A place to go, on screen (CSS pixels). */
export interface GuideMark {
  x: number;
  y: number;
  distance: number;
  label: string;
}

/** Machines repaired / needed, for the bars under the clock. */
export interface ObjectivePips {
  done: number;
  required: number;
}

const MIC_LABEL = { live: "Microphone on", global: "Everyone hears you", muted: "Microphone muted" };
const MIC_ICON = { live: "mic", global: "global", muted: "muted" };
/** A ping worth mentioning (ms). */
const BAD_PING = 250;

/** The menu's lists, and where Back leads. */
const PARENT: Record<string, string> = {
  room: "pause", settings: "pause", controls: "settings", keyboard: "controls", mouse: "controls", pad: "controls",
  audio: "settings", credits: "audio", graphics: "settings", interface: "settings",
};

/** none = white dot, target = amber ring (can transform), occupied = slashed red ring (another player is that prop). */
export type CrosshairState = "none" | "target" | "occupied";

export interface HudHandlers {
  onResume(): void;
  onLeave(): void;
  /** A new name typed in the lineup. */
  onRename(name: string): void;
  onVolume?(v: number): void;
  onMute?(): void;
  onQuality?(level: "low" | "medium" | "high"): void;
  onAmbient?(v: number): void;
  onEffects?(v: number): void;
  onVoiceVolume?(v: number): void;
}

/**
 * In-game overlays: the HUD, the menu (pause and settings), the lineup's
 * controls, results, debug stats. The HUD says things with a mark, a bar or one
 * word, never a sentence. Text from the network is always set as text; hint
 * strings may carry key / button glyph tokens (glyphs.ts). Setters called every
 * frame touch the DOM only when something shown changes.
 */
export class Hud {
  /** Hunter: health bars over the survivors they just hit. */
  readonly hitHealth = new HitHealth();
  private readonly root = el("hud");
  private readonly pause = el("pause");
  private readonly banner = el("banner");
  private readonly roomCode = el("room-code");
  private readonly debugOverlay = el("debug-overlay");
  private readonly crosshair = el("crosshair");
  private readonly headJumpCue = el("headjump-cue");
  private readonly prompt = el("prompt");
  private readonly notice = el("notice");
  private readonly health = el("health");
  private readonly healthFill = el("health-fill");
  private readonly healthText = el("health-text");
  private readonly healthDown = el("health-down");
  private readonly stamina = el("stamina");
  private readonly staminaFill = el("stamina-fill");
  private readonly milkHealth = el("milk-health");
  private readonly propHealth = el("prop-health");
  private readonly cooldown = el("cooldown");
  private readonly vignette = el("vignette");
  private readonly bite = el("bite");
  private readonly dread = el("dread");
  private readonly dreadPulse = el("dread-pulse");
  private readonly roundInfo = el("round-info");
  private readonly roundTimer = el("round-timer");
  private readonly feedBox = el("feed");
  private readonly action = el("action");
  private readonly actionFill = el("action-fill");
  private readonly blind = el("blind");
  private readonly results = el("results");
  private readonly abilities = el("abilities");
  private readonly scan = el("scan");
  private readonly skill = el("skillcheck");
  private readonly skillWin = el("sc-win");
  private readonly skillNeedle = el("sc-needle");
  private readonly stun = el("stun");
  private readonly volume = el<HTMLInputElement>("volume");
  /** What each setter last drew, by name. */
  private readonly drawn = new Map<string, string>();
  private lastStamina = -2;
  private lastCooldown = -1;
  private lastDread = -1;
  private lastPulse = -1;
  private crosshairState: CrosshairState = "none";
  private scanTimer = 0;
  private noticeTimer = 0;

  private readyHandler: (() => void) | null = null;
  private pickHandler: ((role: "survivor" | "hunter") => void) | null = null;
  private micHandler: (() => void) | null = null;
  private peerMuteHandler: ((id: string) => void) | null = null;
  private lineupHandlers: { enter(): void; back(): void; menu(): void } | null = null;
  private switchHandlers: { short(): void; limit(): void; teamMap(): void } | null = null;
  /** The menu's controller hooks (set by the game session): B / Start in the menu, and A on Resume. */
  private pauseNav: { back(): void } | null = null;
  /** The menu is open from the title screen (Settings only, no room). */
  private titleMode = false;
  /** The menu's open list. */
  private page = "pause";
  private confirm: Confirm | null = null;
  private tutorial: Tutorial | null = null;
  private nav: MenuNav | null = null;
  private osk: OnScreenKeyboard | null = null;
  private readonly nameInput = el<HTMLInputElement>("ln-name");
  /** Your name as the room knows it. */
  private myName = "";

  constructor(private readonly handlers: HudHandlers) {
    for (const b of this.pause.querySelectorAll<HTMLElement>("[data-go]")) b.addEventListener("click", () => this.go(b.dataset.go!));
    el("settings-back").addEventListener("click", () => (this.page === "pause" ? handlers.onResume() : this.back()));
    el("resume-btn").addEventListener("click", handlers.onResume);
    el("leave-btn").addEventListener("click", () => this.askLeave());
    el("lp-ready").addEventListener("click", () => this.readyHandler?.());
    el("lp-pick-survivor").addEventListener("click", () => this.pickHandler?.("survivor"));
    el("lp-pick-hunter").addEventListener("click", () => this.pickHandler?.("hunter"));
    // Never leave a button focused in a room: Enter is Ready / "go to the farm", and a focused button would click itself too.
    for (const id of ["hud", "lineup", "pause"]) el(id).addEventListener("click", (e) => { if (e.target instanceof Element) e.target.closest<HTMLElement>("button, input:not([maxlength])")?.blur(); });
    this.nameInput.addEventListener("blur", () => this.commitName());
    this.nameInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") this.nameInput.value = this.myName;
      if (e.key === "Escape" || e.key === "Enter") this.nameInput.blur();
    });
    el("ln-enter").addEventListener("click", () => this.lineupHandlers?.enter());
    el("ln-menu").addEventListener("click", () => this.lineupHandlers?.menu());
    el("lineup-btn").addEventListener("click", () => this.lineupHandlers?.back());
    for (const id of ["ln-copy", "copy-code-btn"]) el(id).addEventListener("click", () => this.copyInvite(el(id)));
    el("ln-mic").addEventListener("click", () => this.micHandler?.());
    // Switches whose state belongs to someone else (the server, the voice chat) show it only once it has changed there.
    const ask = (id: string, fn: () => void) => el(id).addEventListener("click", (e) => { e.preventDefault(); fn(); });
    ask("voice-mic", () => this.micHandler?.());
    ask("short-timers-btn", () => this.switchHandlers?.short());
    ask("time-limit-btn", () => this.switchHandlers?.limit());
    ask("team-map-btn", () => this.switchHandlers?.teamMap());
    el("player-list").addEventListener("click", (e) => {
      const id = (e.target as Element).closest<HTMLElement>("[data-mute]")?.dataset.mute;
      if (id) this.peerMuteHandler?.(id);
    });
    const slider = (id: string, fn: (v: number) => void) => {
      const r = el<HTMLInputElement>(id);
      r.addEventListener("input", () => fn(Number(r.value) / 100));
    };
    slider("volume", (v) => handlers.onVolume?.(v));
    slider("vol-ambient", (v) => handlers.onAmbient?.(v));
    slider("vol-effects", (v) => handlers.onEffects?.(v));
    slider("vol-voice", (v) => handlers.onVoiceVolume?.(v));
    el("mute-btn").addEventListener("click", () => handlers.onMute?.());
    el("quality").addEventListener("click", (e) => {
      const level = (e.target as Element).closest<HTMLElement>("[data-value]")?.dataset.value as "low" | "medium" | "high" | undefined;
      if (!level) return;
      this.setQualityUI(level);
      handlers.onQuality?.(level);
    });
  }

  /** True when `name` was last drawn with another key (and remembers this one). */
  private changed(name: string, key: string): boolean {
    if (this.drawn.get(name) === key) return false;
    this.drawn.set(name, key);
    return true;
  }

  // ------------------------------------------------------------------ the menu

  /** The menu takes part in menu navigation (controller / keyboard). */
  attachNav(nav: MenuNav, confirm: Confirm, tutorial: Tutorial, osk: OnScreenKeyboard): void {
    this.osk = osk;
    this.nav = nav;
    this.tutorial = tutorial;
    this.confirm = confirm;
    nav.register({
      id: "pause", root: this.pause, z: 20,
      announce: true,
      isOpen: () => !this.pause.hidden,
      back: () => this.back(),
      start: () => (this.titleMode ? this.back() : this.pauseNav?.back()),
      // On the first list in a room the game handles Esc itself (it goes back to play, or to the lineup).
      escBack: () => this.page !== "pause",
      enterSelects: () => true, // an open menu owns Enter: it is Ready only in play
      activate: (target, via) => {
        // A on Resume or Back: carry on with the controller (no pointer lock needed).
        if (via === "pad" && (target.id === "resume-btn" || (target.id === "settings-back" && this.page === "pause")) && this.pauseNav) { this.pauseNav.back(); return true; }
        return false;
      },
    });
  }

  /** The menu is on the screen (it takes the keys; the player stands still). */
  get menuOpen(): boolean {
    return !this.pause.hidden;
  }

  /** The session's menu hooks (null on leaving). */
  onPauseNav(h: { back(): void } | null): void {
    this.pauseNav = h;
  }

  /** Open one of the menu's lists. */
  private go(page: string): void {
    const from = this.page;
    this.page = page;
    for (const p of this.pause.querySelectorAll<HTMLElement>(".page")) {
      p.hidden = p.dataset.page !== page;
      p.scrollTop = 0;
    }
    this.pause.classList.toggle("first", page === "pause");
    for (const b of this.pause.querySelectorAll<HTMLElement>("[data-for]")) b.hidden = b.dataset.for !== page;
    // Going back lands on the entry we came from.
    if (!this.pause.hidden) this.nav?.refocus(PARENT[from] === page ? this.pause.querySelector<HTMLElement>(`[data-page="${page}"] [data-go="${from}"]`) : null);
  }

  /** One list up; from the first one, out of the menu. */
  private back(): void {
    if (this.titleMode && this.page === "settings") this.closeSettings();
    else if (this.page === "pause") this.pauseNav?.back();
    else this.go(PARENT[this.page]!);
  }

  /** Settings from the title screen (the same lists, without the room's). */
  openSettings(): void {
    this.titleMode = true;
    this.pause.classList.add("title-mode");
    this.pause.hidden = false;
    this.go("settings");
  }

  private closeSettings(): void {
    if (!this.titleMode) return;
    this.titleMode = false;
    this.pause.classList.remove("title-mode");
    this.pause.hidden = true;
    this.nav?.refocus(el("settings-title"));
  }

  showPause(visible: boolean): void {
    if (this.titleMode) return; // the title screen's settings are closed by their own Back
    if (!visible) {
      this.confirm?.close(false);
      this.tutorial?.close();
    }
    if (visible && this.pause.hidden) this.go("pause");
    this.pause.hidden = !visible;
  }

  private askLeave(): void {
    const leave = this.handlers.onLeave;
    if (!this.confirm) { leave(); return; }
    this.confirm.ask({ title: "Leave this room?", ok: "Leave", cancel: "Stay" }, leave);
  }

  /** The invite link to the clipboard; the icon turns into a check for a moment. */
  private copyInvite(button: HTMLElement): void {
    const link = `${window.location.origin}${window.location.pathname}?room=${this.roomCode.textContent ?? ""}`;
    const show = (name: string) => {
      button.classList.toggle("copied", name === "check");
      button.querySelector("use")!.setAttribute("href", `#i-${name}`);
    };
    void navigator.clipboard?.writeText(link).then(() => {
      show("check");
      window.setTimeout(() => show("copy"), 1500);
    }).catch(() => {});
  }

  show(code: string): void {
    this.closeSettings();
    this.roomCode.textContent = el("ln-code").textContent = el("lp-code").textContent = code;
    this.root.hidden = false;
    this.showPause(true);
  }

  hide(): void {
    this.root.hidden = true;
    this.pause.hidden = true;
    this.confirm?.close(false);
    this.tutorial?.close();
    this.setBanner("");
    this.debugOverlay.hidden = true;
    this.setCrosshair("none");
    this.setPrompt("");
    this.notice.hidden = true;
    this.setHealth(null, 1);
    this.setCooldown(null);
    this.hitHealth.clear();
    this.setRoundInfo(null, false, "");
    this.setGuide("objective", null);
    this.setGuide("prison", null);
    this.setAction(null, 0);
    this.setBlind(null);
    this.setResults(null);
    this.setAbilities(null);
    this.setSpectate(null, "");
    this.setSkillCheck(null, null);
    this.setStun(null, false);
    this.setFuel(null, 1);
    this.setLobbyPanel(null);
    this.setRoomSwitches(null);
    this.setMic(null);
    this.setDread(0);
    this.showReconnect(false);
    this.scan.hidden = true;
    this.feedBox.replaceChildren();
  }

  /** The room's rules (clicked: ask the server to flip them). */
  onRoomSwitches(h: { short(): void; limit(): void; teamMap(): void }): void {
    this.switchHandlers = h;
  }

  /** The menu's Room list, between rounds only (null hides it). */
  setRoomSwitches(s: { short: boolean; limit: boolean; teamMap: boolean } | null): void {
    if (!this.changed("switches", s ? `${s.short}|${s.limit}|${s.teamMap}` : "")) return;
    el("room-btn").hidden = !s;
    if (!s) {
      if (this.page === "room") this.go("pause");
      return;
    }
    el<HTMLInputElement>("short-timers-btn").checked = s.short;
    el<HTMLInputElement>("time-limit-btn").checked = s.limit;
    el<HTMLInputElement>("team-map-btn").checked = s.teamMap;
  }

  setQualityUI(level: string): void {
    for (const b of el("quality").querySelectorAll<HTMLElement>("[data-value]")) b.setAttribute("aria-checked", String(b.dataset.value === level));
  }

  /** Volume sliders and the sound switch. */
  setVolumeUI(volume: number, muted: boolean, ambient?: number, effects?: number): void {
    this.volume.value = String(Math.round(volume * 100));
    if (ambient !== undefined) el<HTMLInputElement>("vol-ambient").value = String(Math.round(ambient * 100));
    if (effects !== undefined) el<HTMLInputElement>("vol-effects").value = String(Math.round(effects * 100));
    const b = el("mute-btn");
    b.setAttribute("aria-pressed", String(muted));
    b.setAttribute("aria-label", muted ? "Turn sound on" : "Turn sound off");
    b.replaceChildren(icon(muted ? "silent" : "sound"));
  }

  /** The menu's player list: names, whose microphone is on, and a mute for each. */
  setPlayers(rows: PlayerRow[], me: string): void {
    if (!this.changed("players", JSON.stringify(rows))) return;
    el("player-count").textContent = String(rows.length);
    el("player-count").title = `${rows.length} of ${MAX_PLAYERS}`;
    el("player-list").replaceChildren(...rows.map((r) => {
      const li = document.createElement("li");
      if (!r.connected) li.classList.add("away");
      const name = document.createElement("span");
      name.className = `pl-name${r.hunter ? " hunter" : ""}`;
      name.textContent = r.name; // textContent: names are untrusted input
      li.append(name);
      if (r.id !== me) {
        const b = document.createElement("button");
        b.type = "button";
        b.className = `icon-btn mic ${r.mic}${r.speaking ? " speaking" : ""}${r.mutedByMe ? " by-me" : ""}`;
        b.dataset.mute = r.id;
        b.setAttribute("aria-label", `${r.mutedByMe ? "Unmute" : "Mute"} ${r.name}`);
        b.append(icon(r.mutedByMe || r.mic !== "live" ? "muted" : "mic"));
        li.append(b);
      }
      return li;
    }));
  }

  // ------------------------------------------------------------------ before the round

  /** The Ready button on the farm. */
  onReady(handler: () => void): void {
    this.readyHandler = handler;
  }

  /** Lineup: "Warm up" and the menu; Room list: "Change role". */
  onLineup(h: { enter(): void; back(): void; menu(): void }): void {
    this.lineupHandlers = h;
  }

  /** Roles, your microphone, and silencing a player for yourself. */
  onVoiceAndRoles(h: { pick(role: "survivor" | "hunter"): void; mic(): void; peerMute(id: string): void }): void {
    this.pickHandler = h.pick;
    this.micHandler = h.mic;
    this.peerMuteHandler = h.peerMute;
  }

  /** Controller, lineup: type a new name on the on-screen keyboard. */
  editName(): void {
    this.osk?.open(this.nameInput, "name", "Your name", () => this.commitName());
  }

  /** The name typed in the lineup, for everyone; an empty one stays what it was. */
  private commitName(): void {
    const name = this.nameInput.value.trim();
    this.nameInput.value = name || this.myName;
    if (name && name !== this.myName) this.handlers.onRename(name);
  }

  /** Show the character lineup (and hide the in-game HUD under it). */
  setLineupMode(on: boolean): void {
    const ln = el("lineup");
    if (ln.hidden === !on) return;
    ln.hidden = !on;
    document.body.classList.toggle("in-lineup", on);
  }

  /** "Change role" in the Room list (on the farm between rounds only). */
  setLineupButton(visible: boolean): void {
    const b = el("lineup-btn");
    if (b.hidden === !visible) return;
    b.hidden = !visible;
  }

  /** Black fade over everything (lineup ↔ farm). */
  setFade(on: boolean): void {
    el("fade").classList.toggle("on", on);
  }

  /** Warm-up and countdown: who is ready, the roles taken, the seconds to the start. Null hides it. */
  setLobbyPanel(p: LobbyPanel | null): void {
    if (!this.changed("lobby", p ? JSON.stringify(p) : "")) return;
    const onFarm = !!p && !p.inLineup;
    el("lobby-panel").hidden = el("lp-ready").hidden = !onFarm;
    this.root.classList.toggle("in-lobby", !!p);
    el("lp-countdown").hidden = !p || p.countdown === null;
    if (!p) return;
    el("lp-countdown").textContent = p.countdown === null ? "" : String(p.countdown);
    const mine = p.players.find((q) => q.id === p.me);
    if (mine && mine.name !== this.myName) {
      this.myName = mine.name;
      if (document.activeElement !== this.nameInput && !this.osk?.isOpen) this.nameInput.value = mine.name;
    }
    const holder = p.players.find((q) => q.pick === "hunter");
    const survivor = el("lp-pick-survivor"), hunter = el("lp-pick-hunter");
    survivor.setAttribute("aria-pressed", String(mine?.pick === "survivor"));
    hunter.setAttribute("aria-pressed", String(mine?.pick === "hunter"));
    el("lp-survivor-meta").textContent = String(p.players.filter((q) => q.pick === "survivor").length || "");
    el("lp-hunter-meta").textContent = holder?.name ?? "";
    el("lp-status").textContent = el("ln-status").textContent = p.status;
    el<HTMLButtonElement>("ln-enter").disabled = !mine?.pick;
    el("lp-roster").replaceChildren(...p.players.map((q) => {
      const li = document.createElement("li");
      li.classList.toggle("away", !q.connected);
      li.classList.toggle("is-ready", q.ready);
      li.append(q.name); // a text node: untrusted names
      if (q.ready) li.append(icon("check"));
      return li;
    }));
    const btn = el<HTMLButtonElement>("lp-ready"), ready = mine?.ready ?? false;
    btn.disabled = !ready && !mine?.pick;
    btn.setAttribute("aria-pressed", String(ready));
    btn.querySelector(".icon")?.remove();
    if (ready) btn.append(icon("check"));
  }

  /** Your microphone, everywhere it is shown: the HUD, the lineup, the Audio settings. */
  setMic(mic: MicState): void {
    if (!this.changed("mic", mic ?? "")) return;
    for (const e of [el("mic-state"), el("ln-mic")]) {
      e.hidden = !mic;
      if (!mic) continue;
      e.classList.remove("live", "global", "muted");
      e.classList.add(mic);
      e.setAttribute("aria-label", MIC_LABEL[mic]);
      e.replaceChildren(icon(MIC_ICON[mic]));
    }
    const box = el<HTMLInputElement>("voice-mic");
    box.disabled = !mic;
    box.checked = mic === "live" || mic === "global";
  }

  // ------------------------------------------------------------------ connection

  /** Connection lost (the SDK is reconnecting) / back. */
  showReconnect(on: boolean): void {
    el("reconnect").hidden = !on;
  }

  /** The ping, only while it is bad. */
  setPing(ms: number): void {
    const p = el("ping");
    p.hidden = ms < BAD_PING;
    p.textContent = `${Math.round(ms)} ms`;
  }

  // ------------------------------------------------------------------ in play

  /** We're downed (or carried): a heavy, pulsing red vignette. */
  setDowned(on: boolean): void {
    this.vignette.classList.toggle("downed", on);
  }

  /** Hunter-proximity vignette (edge opacity 0..1). Touches the DOM only when it visibly changes. */
  setDread(opacity: number): void {
    const o = Math.round(opacity * 500) / 500;
    if (o === this.lastDread) return;
    this.lastDread = o;
    this.dread.style.opacity = String(o);
  }

  /** The heartbeat throb over the dread vignette (opacity 0..1). */
  setDreadPulse(opacity: number): void {
    const o = Math.round(opacity * 200) / 200;
    if (o === this.lastPulse) return;
    this.lastPulse = o;
    this.dreadPulse.style.opacity = String(o);
  }

  /**
   * What the keys do right now, bottom right; null hides them. The boxes are rebuilt
   * when the set changes; the cooldown ring moves on its own.
   */
  setAbilities(slots: AbilitySlot[] | null): void {
    const list = slots ?? [];
    if (this.changed("abilities", `${hintKey()}|${list.map((s) => `${s.id}:${s.key}:${s.left ?? ""}`).join("|")}`)) {
      this.abilities.hidden = list.length === 0;
      this.abilities.innerHTML = list.map(() => '<div class="ab"><div class="ab-icon"><svg class="ab-cd" viewBox="0 0 56 56" aria-hidden="true"><circle cx="28" cy="28" r="26" pathLength="100" transform="rotate(-90 28 28)" /></svg></div><span class="ab-key"></span></div>').join("");
      list.forEach((s, i) => {
        const box = this.abilities.children[i] as HTMLElement, round = box.querySelector(".ab-icon")!;
        box.dataset.ability = s.id;
        box.title = s.label;
        round.append(icon(s.icon));
        if (s.left !== undefined) {
          const n = document.createElement("span");
          n.className = "ab-n";
          n.textContent = String(s.left);
          round.append(n);
        }
        renderRich(box.querySelector<HTMLElement>(".ab-key")!, s.key);
        this.drawn.delete(`cd${i}`);
      });
    }
    list.forEach((s, i) => {
      const p = s.cooldown === null ? "" : (Math.min(1, Math.max(0, s.cooldown)) * 100).toFixed(0);
      if (!this.changed(`cd${i}`, `${p}|${s.left === 0}`)) return;
      const box = this.abilities.children[i] as HTMLElement;
      box.classList.toggle("off", s.left === 0);
      box.classList.toggle("cooling", p !== "");
      box.classList.toggle("ready", p === "" && s.left !== 0);
      const ring = box.querySelector<SVGElement>(".ab-cd")!;
      ring.style.display = p === "" ? "none" : "";
      ring.firstElementChild!.setAttribute("stroke-dasharray", `${p || 0} 100`);
    });
  }

  /** The hunter's scan result: lit quarters (front, right, back, left) and a count, for a few seconds. */
  showScan(count: number, quadrants: number, seconds: number): void {
    for (let i = 0; i < 4; i++) this.scan.querySelector(`.q${i}`)!.classList.toggle("lit", (quadrants & (1 << i)) !== 0);
    el("scan-text").textContent = count === 0 ? "Nobody" : `${count} hiding`;
    this.scan.hidden = false;
    window.clearTimeout(this.scanTimer);
    this.scanTimer = window.setTimeout(() => { this.scan.hidden = true; }, seconds * 1000);
  }

  /** Head-jump stun: the hunter's own countdown (`self`), or the hunter's for everyone else. */
  setStun(secondsLeft: number | null, self: boolean): void {
    const text = secondsLeft === null ? "" : self ? `Stunned ${secondsLeft.toFixed(1)}` : `Hunter stunned ${Math.ceil(secondsLeft)}`;
    if (!this.changed("stun", text)) return;
    this.stun.hidden = !text;
    this.stun.classList.toggle("other", !self);
    el("stun-text").textContent = text;
  }

  /**
   * The skill check: a ring around the key. `pos` is the needle (0..1 around the ring
   * from the top), `start` / `size` the zone; `waiting` until the needle starts (the key
   * is dim: let go of it). `result` flashes the outcome briefly (null hides everything).
   */
  setSkillCheck(c: { pos: number; start: number; size: number; waiting: boolean } | null, result: "ok" | "miss" | null): void {
    if (!this.changed("skill", c ? `${c.pos.toFixed(3)}|${c.start}|${c.size}|${c.waiting}|${hintKey()}` : `r${result}`)) return;
    this.skill.hidden = !c && !result;
    this.skill.classList.toggle("ok", result === "ok");
    this.skill.classList.toggle("miss", result === "miss");
    this.skill.classList.toggle("waiting", !!c?.waiting);
    if (!c) return;
    this.skillWin.setAttribute("stroke-dasharray", `${c.size} 1`);
    this.skillWin.setAttribute("stroke-dashoffset", String(-c.start));
    this.skillNeedle.setAttribute("transform", `rotate(${(c.pos * 360).toFixed(1)} 64 64)`);
    if (this.changed("skillkey", hintKey())) renderRich(el("sc-key"), actionTok(inputDevice.current, "interact", "interact"));
  }

  /** Picks a survivor to watch from the spectate line (set by the session). */
  onSpectatePick: ((id: string) => void) | null = null;

  /** Spectating: the survivors still in play (bottom left), the watched one lit. `null` hides it. */
  setSpectate(list: ReadonlyArray<{ id: string; name: string; down: boolean }> | null, watched: string): void {
    if (!this.changed("spectate", list ? `${watched}|${JSON.stringify(list)}` : "")) return;
    el("spectate-bar").hidden = !list;
    el("spectate-list").replaceChildren(...(list ?? []).map((q) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.id = q.id;
      b.className = `${q.id === watched ? "selected" : ""} ${q.down ? "down" : ""}`.trim();
      b.setAttribute("aria-pressed", String(q.id === watched));
      b.textContent = q.name;
      // Don't let the click reach the pause menu (which would re-capture the mouse).
      b.addEventListener("click", (e) => { e.stopPropagation(); this.onSpectatePick?.(q.id); });
      li.append(b);
      return li;
    }));
  }

  setBanner(text: string): void {
    this.banner.textContent = text;
    this.banner.hidden = text === "";
  }

  setCrosshair(state: CrosshairState): void {
    if (state === this.crosshairState) return;
    this.crosshairState = state;
    this.crosshair.className = state === "none" ? "" : state;
  }

  /**
   * Under the clock (null hides it all): a bar per machine needed, one word of status
   * ("Hide", "Gate open"), and for the hunter a figure per survivor, dim once they are out.
   */
  setRoundInfo(timer: string | null, low: boolean, status: string, pips?: ObjectivePips, survivors?: { left: number; total: number }): void {
    if (this.changed("round", `${timer}|${low}|${status}`)) {
      this.roundInfo.hidden = timer === null;
      this.roundTimer.textContent = timer ?? "";
      this.roundTimer.classList.toggle("low", low);
      el("round-status").textContent = status;
      el("round-status").hidden = !status;
    }
    if (timer === null) return;
    if (pips && this.changed("pips", `${pips.done}/${pips.required}`)) {
      const box = el("round-pips");
      box.setAttribute("aria-label", `${pips.done} of ${pips.required} machines repaired`);
      box.replaceChildren(...Array.from({ length: pips.required }, (_, i) => {
        const s = document.createElement("span");
        s.classList.toggle("done", i < pips.done);
        return s;
      }));
    }
    if (this.changed("left", survivors ? `${survivors.left}/${survivors.total}` : "")) {
      const box = el("round-left");
      box.hidden = !survivors;
      if (!survivors) return;
      box.setAttribute("aria-label", `${survivors.left} of ${survivors.total} survivors in play`);
      box.replaceChildren(...Array.from({ length: survivors.total }, (_, i) => icon("person", i < survivors.left ? "" : "gone")));
    }
  }

  /** Where to go: amber on the next machine, switch or gate, coral on a prison. Null hides it. */
  setGuide(which: "objective" | "prison", g: GuideMark | null): void {
    const m = el(which === "prison" ? "guide-prison" : "guide");
    if (!this.changed(which, g ? `${g.x.toFixed(0)}|${g.y.toFixed(0)}|${g.distance.toFixed(0)}|${g.label}` : "")) return;
    m.hidden = !g;
    if (!g) return;
    m.style.transform = `translate(${g.x.toFixed(0)}px, ${g.y.toFixed(0)}px)`;
    m.setAttribute("aria-label", g.label);
    m.lastElementChild!.textContent = `${g.distance.toFixed(0)} m`;
  }

  /** What just happened, in a few words (fades out). */
  feed(text: string): void {
    const d = document.createElement("div");
    renderRich(d, text);
    this.feedBox.prepend(d);
    while (this.feedBox.childElementCount > 4) this.feedBox.lastElementChild!.remove();
    window.setTimeout(() => d.remove(), 6000);
  }

  /** Disguised, in the air, right above the hunter's head: "land now". */
  setHeadJumpCue(on: boolean): void {
    if (this.headJumpCue.hidden === !on) return;
    this.headJumpCue.hidden = !on;
  }

  /** Something is being held (or done): a ring filling around its key ("" for none). A null label hides it. */
  setAction(label: string | null, progress: number, key = ""): void {
    if (this.changed("action", `${label}|${key}|${hintKey()}`)) {
      this.action.hidden = label === null;
      this.action.setAttribute("aria-label", label ?? "");
      renderRich(el("action-key"), key);
    }
    if (label !== null && this.changed("progress", (progress * 100).toFixed(0))) this.actionFill.style.strokeDasharray = `${(progress * 100).toFixed(0)} 100`;
  }

  /** The hunter's blindfold during the head start: only the seconds left (null removes it). */
  setBlind(seconds: number | null): void {
    if (!this.changed("blind", String(seconds))) return;
    this.blind.hidden = seconds === null;
    el("blind-text").textContent = seconds === null ? "" : String(seconds);
  }

  /** Results (null hides them): who won, what became of everyone, when it goes on. */
  setResults(r: { title: string; reason: string; players: Array<{ name: string; outcome: string }>; foot: string } | null): void {
    if (!this.changed("results", r ? JSON.stringify(r) : "")) return;
    this.results.hidden = r === null;
    if (!r) return;
    el("results-title").textContent = r.title;
    el("results-reason").textContent = r.reason;
    el("results-foot").textContent = r.foot;
    el("results-players").replaceChildren(...r.players.map((p) => {
      const li = document.createElement("li"), name = document.createElement("span"), outcome = document.createElement("span");
      name.textContent = p.name; // textContent: untrusted names
      outcome.textContent = p.outcome;
      outcome.className = `out-${p.outcome.toLowerCase()}`;
      li.append(name, outcome);
      return li;
    }));
  }

  /**
   * Survivor's own health (null hides the bar). `down`: downed, with how far the wait
   * to get back up has gone (0..1) and the seconds left; the bar fills with coral meanwhile.
   */
  setHealth(health: number | null, max: number, down: { frac: number; secs: number } | null = null): void {
    if (!this.changed("health", health === null ? "" : `${health}|${down ? `${down.frac.toFixed(3)}|${down.secs}` : ""}`)) return;
    this.health.hidden = health === null;
    this.healthText.textContent = down && health !== null ? String(down.secs) : "";
    if (health === null) {
      this.vignette.classList.remove("injured");
      return;
    }
    const f = Math.max(0, health) / max;
    this.healthFill.style.width = `${(f * 100).toFixed(0)}%`;
    this.health.setAttribute("aria-valuemax", String(max));
    this.health.setAttribute("aria-valuenow", String(Math.max(0, health)));
    this.health.classList.toggle("down", !!down);
    this.healthDown.style.width = down ? `${(Math.min(1, Math.max(0, down.frac)) * 100).toFixed(1)}%` : "0";
    this.health.classList.toggle("critical", f <= 0.34);
    this.vignette.classList.toggle("injured", f < 1 && health > 0);
  }

  /** Extra health from milk, carrying on the normal bar (0 hides it). */
  setMilkHealth(value: number, max: number): void {
    this.meter(this.milkHealth, value > 0 ? value : null, max);
  }

  /** Health of the survivor's disguise, a thin blue bar (null hides it: human form, or not a survivor). */
  setPropHealth(value: number | null, max: number): void {
    this.meter(this.propHealth, value, max);
  }

  private meter(bar: HTMLElement, value: number | null, max: number): void {
    if (!this.changed(bar.id, value === null ? "" : `${value}/${max}`)) return;
    bar.hidden = value === null;
    if (value === null) return;
    bar.setAttribute("aria-valuemax", String(max));
    bar.setAttribute("aria-valuenow", String(Math.max(0, value)));
    (bar.firstElementChild as HTMLElement).style.width = `${((Math.max(0, value) / max) * 100).toFixed(0)}%`;
  }

  /** Driving: seconds of fuel left (null hides it). */
  setFuel(seconds: number | null, max: number): void {
    if (!this.changed("fuel", seconds === null ? "" : String(seconds))) return;
    el("fuel").hidden = seconds === null;
    if (seconds === null) return;
    el("fuel-fill").style.width = `${((seconds / max) * 100).toFixed(0)}%`;
    el("fuel-text").textContent = String(seconds);
  }

  /** Survivor sprint stamina, 0..1 (null hides it; also hidden when full and not winded). */
  setStamina(fraction: number | null, winded: boolean): void {
    const v = fraction === null || (fraction >= 1 && !winded) ? -1 : Math.round(fraction * 100) + (winded ? 1000 : 0);
    if (v === this.lastStamina) return;
    this.lastStamina = v;
    this.stamina.hidden = v === -1;
    if (v === -1 || fraction === null) return;
    this.stamina.classList.toggle("winded", winded);
    this.staminaFill.style.transform = `scaleX(${Math.round(fraction * 100) / 100})`;
  }

  /** Hunter swing readiness, 0..1 (null hides it). */
  setCooldown(ready: number | null): void {
    const v = ready === null ? -1 : Math.round(ready * 50) / 50;
    if (v === this.lastCooldown) return;
    this.lastCooldown = v;
    this.cooldown.hidden = ready === null || ready >= 1;
    if (ready !== null) this.cooldown.style.setProperty("--p", `${(ready * 100).toFixed(0)}%`);
  }

  /** Red flash at the screen edges when hit. */
  flashDamage(): void {
    this.vignette.classList.add("flash");
    window.setTimeout(() => this.vignette.classList.remove("flash"), 120);
  }

  /**
   * The dog bit us: a red edge, heaviest on the side it came from (`angle`: 0 ahead, positive
   * to the right), and tooth marks there, fading.
   */
  flashBite(angle: number): void {
    const side = Math.sin(angle), behind = (1 - Math.cos(angle)) / 2;
    const at = { "--bx": 50 + 50 * side, "--by": 10 + 85 * behind, "--mx": 50 + 28 * side, "--my": 44 + 14 * behind };
    for (const [name, v] of Object.entries(at)) this.bite.style.setProperty(name, `${Math.round(v)}%`);
    this.bite.classList.add("on");
    window.clearTimeout(this.biteTimer);
    this.biteTimer = window.setTimeout(() => this.bite.classList.remove("on"), 260);
  }
  private biteTimer = 0;

  /** The one prompt, beside the crosshair: a key and a verb, only when it can be used ("" hides it). `off`: why it can't. */
  setPrompt(text: string, off = false): void {
    if (!this.changed("prompt", `${text}|${off}|${hintKey()}`)) return;
    renderRich(this.prompt, text);
    this.prompt.classList.toggle("off", off);
    this.prompt.hidden = text === "";
  }

  /** Short-lived message, e.g. why a transform was refused. */
  flashNotice(text: string): void {
    renderRich(this.notice, text);
    this.notice.hidden = false;
    // Restart the entrance animation for a repeated message.
    this.notice.classList.remove("pop");
    void this.notice.offsetWidth;
    this.notice.classList.add("pop");
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (this.notice.hidden = true), 1800);
  }

  toggleDebug(): void {
    this.debugOverlay.hidden = !this.debugOverlay.hidden;
  }

  setDebugText(text: string): void {
    if (!this.debugOverlay.hidden) this.debugOverlay.textContent = text;
  }
}
