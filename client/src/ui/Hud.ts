import { MAX_PLAYERS, PLAYER_COLORS, type NetRoomState } from "@niddynight/shared";
import { el } from "./dom.js";

/** One row of the in-room lobby roster. */
export interface LobbyRow {
  id: string;
  name: string;
  color: number;
  ready: boolean;
  hunts: number;
  connected: boolean;
  /** "" (not picked), "survivor" or "hunter". */
  pick: string;
  /** "off" / "live" / "muted" / "blocked". */
  mic: string;
  speaking: boolean;
  /** We silenced this player locally. */
  mutedByMe: boolean;
  /** Still in the character lineup (not on the farm yet). */
  lineup: boolean;
}

export interface LobbyPanel {
  code: string;
  me: string;
  players: LobbyRow[];
  countdown: number | null;
  minPlayers: number;
  /** Why the match isn't starting yet (or that it is), and whether that's good news. */
  status: string;
  statusOk: boolean;
  /** The local player is in the character lineup: the farm's lobby panel is hidden. */
  inLineup: boolean;
}

export interface VoiceHud {
  mode: "lobby" | "team" | "global";
  global: boolean;
  mic: string;
  peers: Array<{ id: string; name: string; mic: string; speaking: boolean; connected: boolean; mutedByMe: boolean }>;
}

const MIC_TEXT: Record<string, string> = { live: "MIC", muted: "MUTED", blocked: "NO MIC", off: "—" };
const MIC_TITLE: Record<string, string> = { live: "Microphone on", muted: "Microphone muted", blocked: "No microphone (permission refused or no device)", off: "Voice chat not running" };

/** A mic badge for a player (textContent only: never markup from the network). */
export function micBadge(mic: string, speaking: boolean): HTMLSpanElement {
  const m = document.createElement("span");
  const state = MIC_TEXT[mic] ? mic : "off";
  m.className = `mic ${state}${speaking && state === "live" ? " speaking" : ""}`;
  m.textContent = MIC_TEXT[state]!;
  m.title = MIC_TITLE[state]!;
  return m;
}

/** none = white, target = yellow (can transform), occupied = red (another player is that prop). */
export type CrosshairState = "none" | "target" | "occupied";

/** In-game overlays: room info, player list, pause menu, banners, debug stats. */
export class Hud {
  private readonly root = el("hud");
  private readonly pause = el("pause");
  private readonly banner = el("banner");
  private readonly roomCode = el("room-code");
  private readonly playerCount = el("player-count");
  private readonly playerList = el("player-list");
  private readonly ping = el("ping");
  private readonly debugOverlay = el("debug-overlay");
  private readonly crosshair = el("crosshair");
  private readonly headJumpCue = el("headjump-cue");
  private readonly prompt = el("prompt");
  private readonly notice = el("notice");
  private readonly roleBadge = el("role-badge");
  private readonly matchBanner = el("match-banner");
  private readonly health = el("health");
  private readonly healthFill = el("health-fill");
  private readonly healthText = el("health-text");
  private readonly stamina = el("stamina");
  private readonly staminaFill = el("stamina-fill");
  private lastStamina = -2;
  private readonly propHealth = el("prop-health");
  private readonly propHealthFill = el("prop-health-fill");
  private readonly propHealthText = el("prop-health-text");
  private lastPropHealth = -1;
  private readonly cooldown = el("cooldown");
  private readonly vignette = el("vignette");
  private readonly roundInfo = el("round-info");
  private readonly roundTimer = el("round-timer");
  private readonly roundStatus = el("round-status");
  private readonly guide = el("guide");
  private readonly guideArrow = el("guide-arrow");
  private readonly guideText = el("guide-text");
  private readonly feedBox = el("feed");
  private readonly action = el("action");
  private readonly actionFill = el("action-fill");
  private readonly actionText = el("action-text");
  private readonly blind = el("blind");
  private readonly blindText = el("blind-text");
  private readonly results = el("results");
  private readonly alert = el("alert");
  private readonly abilities = el("abilities");
  private readonly scan = el("scan");
  private readonly scanText = el("scan-text");
  private readonly skill = el("skillcheck");
  private readonly skillWin = el("sc-win");
  private readonly skillNeedle = el("sc-needle");
  private readonly skillText = el("sc-text");
  private readonly volume = el("volume") as HTMLInputElement;
  private readonly muteBtn = el("mute-btn");
  private lastAlert = "";
  private lastAbilities = "";
  private lastSkill = "";
  private readonly stun = el("stun");
  private readonly stunText = el("stun-text");
  private lastStun = "";
  private scanTimer = 0;
  private lastRoundKey = "";
  private lastGuideKey = "";
  private lastActionKey = "";
  private lastBlind: string | null | undefined = undefined;
  private lastResultsKey = "";
  private lastMatchKey = "";
  private lastHealth = -1;
  private lastCooldown = -1;
  private noticeTimer = 0;
  private crosshairState: CrosshairState = "none";
  private lastRosterKey = ""; 

  private lastLobbyKey = "";
  private lastVoiceKey = "";
  private lastDread = -1;
  private readonly dread = el("dread");
  private readonly dreadPulse = el("dread-pulse");
  private lastPulse = -1;
  private readyHandler: (() => void) | null = null;
  private pickHandler: ((role: "survivor" | "hunter") => void) | null = null;
  private micHandler: (() => void) | null = null;
  private peerMuteHandler: ((id: string) => void) | null = null;
  private globalHandler: (() => void) | null = null;

  constructor(handlers: { onResume(): void; onLeave(): void; onVolume?(v: number): void; onMute?(): void; onQuality?(level: "low" | "medium" | "high"): void; onAmbient?(v: number): void; onEffects?(v: number): void; onVoiceVolume?(v: number): void }) {
    // Pause menu tabs.
    for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>(".ctl-dev"))) {
      b.addEventListener("click", () => this.setControlsDevice(b.dataset.device === "pad" ? "pad" : "kbm"));
    }
    for (const tab of Array.from(document.querySelectorAll<HTMLButtonElement>("#pause .tab"))) {
      tab.addEventListener("click", () => this.showTab(tab.dataset.tab!));
    }
    el("lp-ready").addEventListener("click", () => this.readyHandler?.());
    el("lp-pick-survivor").addEventListener("click", () => this.pickHandler?.("survivor"));
    el("lp-pick-hunter").addEventListener("click", () => this.pickHandler?.("hunter"));
    // Never leave a lobby / lineup button focused: Enter is Ready / "go to the farm", and a focused button would click itself too.
    for (const id of ["lobby-panel", "lineup", "pause"]) el(id).addEventListener("click", (e) => { if (e.target instanceof Element) e.target.closest("button")?.blur(); });
    el("ln-enter").addEventListener("click", () => this.lineupHandlers?.enter());
    el("lineup-btn").addEventListener("click", () => this.lineupHandlers?.back());
    el("ln-leave").addEventListener("click", handlers.onLeave);
    el("ln-copy").addEventListener("click", () => {
      const link = `${window.location.origin}${window.location.pathname}?room=${el("ln-code").textContent ?? ""}`;
      void navigator.clipboard?.writeText(link).then(() => { el("ln-copy").textContent = "Copied!"; window.setTimeout(() => { el("ln-copy").textContent = "Copy invite link"; }, 1500); }).catch(() => {});
    });
    el("lp-mic").addEventListener("click", () => this.micHandler?.());
    el("ln-mic").addEventListener("click", () => this.micHandler?.());
    el("voice-mic").addEventListener("click", () => this.micHandler?.());
    el("voice-global").addEventListener("click", () => this.globalHandler?.());
    // Per-player mute buttons (roster and voice widget): one delegated listener each.
    for (const list of ["lp-roster", "voice-peers"]) {
      el(list).addEventListener("click", (e) => {
        const id = (e.target as HTMLElement).closest<HTMLElement>("[data-mute]")?.dataset.mute;
        if (id) this.peerMuteHandler?.(id);
      });
    }
    const vv = el("vol-voice") as HTMLInputElement;
    vv.addEventListener("input", () => handlers.onVoiceVolume?.(Number(vv.value) / 100));
    el("lp-copy").addEventListener("click", () => {
      const link = `${window.location.origin}${window.location.pathname}?room=${el("lp-code").textContent ?? ""}`;
      void navigator.clipboard?.writeText(link).then(() => { el("lp-copy").textContent = "Copied!"; window.setTimeout(() => { el("lp-copy").textContent = "Copy invite link"; }, 1500); }).catch(() => {});
    });
    const amb = el("vol-ambient") as HTMLInputElement, fx = el("vol-effects") as HTMLInputElement;
    amb.addEventListener("input", () => handlers.onAmbient?.(Number(amb.value) / 100));
    fx.addEventListener("input", () => handlers.onEffects?.(Number(fx.value) / 100));
    const quality = el("quality") as HTMLSelectElement;
    quality.addEventListener("change", () => handlers.onQuality?.(quality.value as "low" | "medium" | "high"));
    el("resume-btn").addEventListener("click", handlers.onResume);
    this.volume.addEventListener("input", () => handlers.onVolume?.(Number(this.volume.value) / 100));
    this.muteBtn.addEventListener("click", () => handlers.onMute?.());
    el("leave-btn").addEventListener("click", handlers.onLeave);
    el("copy-code-btn").addEventListener("click", () => {
      void navigator.clipboard?.writeText(this.roomCode.textContent ?? "").catch(() => {});
    });
  }

  show(code: string): void {
    this.roomCode.textContent = code;
    this.lastRosterKey = "";
    this.root.hidden = false;
    this.showPause(true);
  }

  hide(): void {
    this.root.hidden = true;
    this.pause.hidden = true;
    this.setBanner("");
    this.debugOverlay.hidden = true;
    this.setCrosshair("none");
    this.setPrompt("");
    this.notice.hidden = true;
    this.roleBadge.hidden = true;
    this.matchBanner.hidden = true;
    this.lastMatchKey = "";
    this.setHealth(null, 1);
    this.setCooldown(null);
    this.setRoundInfo(null, false, "");
    this.setGuide(null);
    this.setAction(null, 0);
    this.setBlind(null);
    this.setResults(null);
    this.setAlert(null);
    this.setAbilities(null);
    this.setSpectate(null, "");
    this.setSkillCheck(null, null);
    this.setStun(null, false);
    this.setLobbyPanel(null);
    this.setVoiceHud(null);
    this.setDread(0);
    this.showReconnect(false);
    this.scan.hidden = true;
    this.feedBox.replaceChildren();
  }

  /** The Ready button in the in-room lobby panel. */
  onReady(handler: () => void): void {
    this.readyHandler = handler;
  }

  /** The interact key as shown in hints ("E", or "X" on a controller). */
  private interactKey = "E";
  private lastHintPad: boolean | null = null;

  /** Switch the key names in hints between keyboard / mouse and controller. */
  setInputHints(pad: boolean): void {
    if (pad === this.lastHintPad) return;
    this.lastHintPad = pad;
    this.interactKey = pad ? "X" : "E";
    el("ab1").querySelector("b")!.textContent = pad ? "LB" : "Q";
    el("ab2").querySelector("b")!.textContent = pad ? "RB" : "F";
    const vk = document.querySelector(".vh-keys");
    if (vk) vk.textContent = pad ? "D-pad ↑ mic · ↓ global" : "T mic · V global";
    el("ln-hint").innerHTML = pad
      ? "<b>D-pad ←</b> Survivor · <b>D-pad →</b> Hunter · <b>A</b> go to the farm · <b>D-pad ↑</b> mic. Everyone in the room hears everyone here. Warm up on the farm and press <b>Y</b> when you're ready."
      : "<b>1</b> Survivor · <b>2</b> Hunter · <b>Enter</b> go to the farm · <b>T</b> mic. Everyone in the room hears everyone here. Warm up on the farm and press <b>Enter</b> when you're ready.";
    el("lp-hint").innerHTML = pad
      ? "Press <b>Y</b> when ready. Warm up meanwhile: walk around, try becoming props. To change role: <b>Start</b> → Back to lineup. Voice chat is on for everyone here (<b>D-pad ↑</b> mutes your mic)."
      : "Press <b>Enter</b> when ready. Warm up meanwhile: walk around, try becoming props. To change role: <b>Esc</b> → Back to lineup. Voice chat is on for everyone here (<b>T</b> mutes your mic).";
  }

  /** Lineup: "Enter the farm"; pause menu: "Back to lineup". */
  onLineup(h: { enter(): void; back(): void }): void {
    this.lineupHandlers = h;
  }
  private lineupHandlers: { enter(): void; back(): void } | null = null;

  /** Show the character lineup (and hide the in-game HUD under it). */
  setLineupMode(on: boolean): void {
    const ln = el("lineup");
    if (ln.hidden === !on) return;
    ln.hidden = !on;
    document.body.classList.toggle("in-lineup", on);
  }

  /** The pause menu's "Back to lineup" button (lobby / countdown on the farm only). */
  setLineupButton(visible: boolean): void {
    const b = el("lineup-btn");
    if (b.hidden === !visible) return;
    b.hidden = !visible;
  }

  /** Black fade over everything (lineup ↔ farm). */
  setFade(on: boolean): void {
    el("fade").classList.toggle("on", on);
  }

  /** Role cards, mic buttons, per-player mute and the Global Voice toggle. */
  onVoiceAndRoles(h: { pick(role: "survivor" | "hunter"): void; mic(): void; peerMute(id: string): void; global(): void }): void {
    this.pickHandler = h.pick;
    this.micHandler = h.mic;
    this.peerMuteHandler = h.peerMute;
    this.globalHandler = h.global;
  }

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

  /** In-match voice widget; null hides it. */
  setVoiceHud(v: VoiceHud | null): void {
    const key = v ? JSON.stringify(v) : "";
    if (key === this.lastVoiceKey) return;
    this.lastVoiceKey = key;
    const box = el("voice-hud");
    box.hidden = !v;
    if (!v) return;
    const mode = el("voice-mode");
    mode.className = `vh-mode ${v.mode}`;
    mode.textContent = v.mode === "team" ? "Team voice" : v.mode === "global" ? "Global voice" : "Lobby voice";
    mode.title = v.mode === "team" ? "You hear your own team only" : "Everyone hears everyone";
    const g = el("voice-global");
    g.textContent = `Global: ${v.global ? "on" : "off"}`;
    g.classList.toggle("is-ready", v.global);
    this.setMicButton(el("voice-mic"), v.mic);
    el("voice-peers").replaceChildren(...v.peers.map((p) => {
      const li = document.createElement("li");
      if (!p.speaking) li.classList.add("silent");
      const name = document.createElement("span");
      name.className = "vp-name";
      name.textContent = p.name + (p.connected ? "" : " (connecting…)");
      const mute = document.createElement("button");
      mute.className = `small peer-mute${p.mutedByMe ? " on" : ""}`;
      mute.dataset.mute = p.id;
      mute.textContent = p.mutedByMe ? "Unmute" : "Mute";
      mute.title = p.mutedByMe ? `Hear ${p.name} again` : `Silence ${p.name} for you only`;
      li.append(micBadge(p.mic, p.speaking), name, mute);
      return li;
    }));
  }

  private setMicButton(b: HTMLElement, mic: string): void {
    b.textContent = mic === "live" ? "Mic on" : mic === "muted" ? "Mic muted" : mic === "blocked" ? "No mic" : "Mic off";
    b.classList.toggle("muted", mic === "muted");
    b.classList.toggle("blocked", mic === "blocked");
  }

  /** Controls guide: show keyboard / mouse or controller (the menu opens on the device in use). */
  setControlsDevice(device: "kbm" | "pad"): void {
    for (const b of Array.from(document.querySelectorAll<HTMLElement>(".ctl-dev"))) b.classList.toggle("active", b.dataset.device === device);
    for (const g of Array.from(document.querySelectorAll<HTMLElement>(".ctl-grid, .ctl-settings"))) g.hidden = g.dataset.device !== device;
  }

  showTab(name: string): void {
    for (const t of Array.from(document.querySelectorAll<HTMLButtonElement>("#pause .tab"))) t.classList.toggle("active", t.dataset.tab === name);
    for (const p of Array.from(document.querySelectorAll<HTMLElement>("#pause .tab-page"))) p.hidden = p.dataset.page !== name;
  }

  /**
   * In-room lobby panel (warm-up and countdown): the code to share, the role
   * cards (who holds the hunter slot), everyone with their role, mic and ready
   * state, why the match isn't starting yet, a big countdown. Null hides it.
   */
  setLobbyPanel(p: LobbyPanel | null): void {
    const key = p ? JSON.stringify(p) : "";
    if (key === this.lastLobbyKey) return;
    this.lastLobbyKey = key;
    const panel = el("lobby-panel");
    panel.hidden = !p || p.inLineup;
    this.root.classList.toggle("in-lobby", !!p);
    if (!p) return;
    el("lp-code").textContent = p.code;
    el("ln-code").textContent = p.code;
    const mine = p.players.find((q) => q.id === p.me);
    const holder = p.players.find((q) => q.pick === "hunter");
    const sCard = el("lp-pick-survivor"), hCard = el("lp-pick-hunter");
    sCard.setAttribute("aria-pressed", String(mine?.pick === "survivor"));
    hCard.setAttribute("aria-pressed", String(mine?.pick === "hunter"));
    const takenByOther = !!holder && holder.id !== p.me;
    hCard.classList.toggle("taken", takenByOther);
    hCard.title = takenByOther ? `${holder!.name} is the Hunter` : "Be the Hunter (one per match)";
    el("lp-hunter-meta").textContent = holder ? (holder.id === p.me ? "You are the Hunter" : `Taken by ${holder.name}`) : "Free";
    const survivors = p.players.filter((q) => q.pick === "survivor").length;
    el("lp-survivor-meta").textContent = `${survivors} picked`;
    const status = el("lp-status");
    status.textContent = p.status;
    status.className = `lp-status ${p.statusOk ? "ok" : "warn"}`;
    const lnStatus = el("ln-status");
    lnStatus.textContent = `${p.players.length} in the room · ${p.status}`;
    lnStatus.className = `lp-status ${p.statusOk ? "ok" : "warn"}`;
    const enter = el("ln-enter") as HTMLButtonElement;
    enter.disabled = !mine?.pick;
    enter.textContent = mine?.pick ? `Enter the farm as ${mine.pick === "hunter" ? "the Hunter" : "a Survivor"}` : "Pick a role first";
    this.setMicButton(el("lp-mic"), mine?.mic ?? "off");
    this.setMicButton(el("ln-mic"), mine?.mic ?? "off");
    el("lp-roster").replaceChildren(...p.players.map((q) => {
      const li = document.createElement("li");
      if (!q.connected) li.classList.add("away");
      const dot = document.createElement("span");
      dot.className = "dot";
      dot.style.background = `#${(PLAYER_COLORS[q.color] ?? 0xffffff).toString(16).padStart(6, "0")}`;
      const name = document.createElement("span");
      name.className = "lp-name";
      name.textContent = q.name + (q.id === p.me ? " (you)" : ""); // textContent: untrusted names
      const hunts = document.createElement("span");
      hunts.className = "lp-hunts";
      hunts.textContent = q.hunts > 0 ? `hunted ×${q.hunts}` : "";
      const role = document.createElement("span");
      role.className = `lp-role ${q.lineup ? "none" : q.pick || "none"}`;
      role.textContent = q.lineup ? "Lineup" : q.pick === "hunter" ? "Hunter" : q.pick === "survivor" ? "Survivor" : "Choosing";
      const ready = document.createElement("span");
      ready.className = q.ready ? "lp-ready" : "lp-wait";
      ready.textContent = q.ready ? "✓ ready" : "…";
      li.append(dot, name, hunts, role, micBadge(q.mic, q.speaking));
      if (q.id !== p.me) {
        const mute = document.createElement("button");
        mute.className = `small peer-mute${q.mutedByMe ? " on" : ""}`;
        mute.dataset.mute = q.id;
        mute.textContent = q.mutedByMe ? "Unmute" : "Mute";
        mute.title = q.mutedByMe ? `Hear ${q.name} again` : `Silence ${q.name} for you only`;
        li.append(mute);
      }
      li.append(ready);
      return li;
    }));
    const cd = el("lp-countdown");
    cd.hidden = p.countdown === null;
    cd.textContent = p.countdown === null ? "" : String(p.countdown);
    const meReady = mine?.ready ?? false;
    const btn = el("lp-ready") as HTMLButtonElement;
    btn.textContent = meReady ? "Ready ✓ (click to cancel)" : !mine?.pick ? "Pick a role to get ready" : p.players.length < p.minPlayers ? `Ready (need ${p.minPlayers} players)` : "Ready";
    btn.disabled = !meReady && !mine?.pick;
    btn.classList.toggle("is-ready", meReady);
  }

  /** Connection lost (the SDK is reconnecting) / back. */
  showReconnect(on: boolean, text?: string): void {
    el("reconnect").hidden = !on;
    if (text) el("reconnect-text").textContent = text;
    for (const [dot, label] of [["net-dot", ""], ["pause-dot", "pause-conn"]] as const) {
      el(dot).className = `dot-status ${on ? "bad" : "ok"}`;
      if (label) el(label).textContent = on ? "Reconnecting…" : "Connected";
    }
  }

  /** Connection quality from the ping (green / amber / red). */
  setNetQuality(ms: number): void {
    el("net-dot").className = `dot-status ${ms < 120 ? "ok" : ms < 250 ? "warn" : "bad"}`;
  }

  /** Per-player outcomes on the results screen. */
  setResultPlayers(rows: Array<{ name: string; outcome: string }> | null): void {
    const ul = el("results-players");
    ul.replaceChildren(...(rows ?? []).map((r) => {
      const li = document.createElement("li");
      const n = document.createElement("span");
      n.textContent = r.name;
      const o = document.createElement("span");
      o.className = `out-${r.outcome}`;
      o.textContent = r.outcome;
      li.append(n, o);
      return li;
    }));
  }

  setQualityUI(level: string): void {
    (el("quality") as HTMLSelectElement).value = level;
  }

  /** Volume slider and mute button state. */
  setVolumeUI(volume: number, muted: boolean, ambient?: number, effects?: number): void {
    this.volume.value = String(Math.round(volume * 100));
    if (ambient !== undefined) (el("vol-ambient") as HTMLInputElement).value = String(Math.round(ambient * 100));
    if (effects !== undefined) (el("vol-effects") as HTMLInputElement).value = String(Math.round(effects * 100));
    this.muteBtn.textContent = muted ? "Unmute" : "Mute";
  }

  /** A persistent warning line under the timer (survivors: the hunter is guarding something). */
  setAlert(text: string | null): void {
    if ((text ?? "") === this.lastAlert) return;
    this.lastAlert = text ?? "";
    this.alert.hidden = !text;
    this.alert.textContent = text ?? "";
  }

  /** Ability slots (Q, F): name, ready or seconds left, and whether usable at all right now. */
  setAbilities(slots: Array<{ name: string; ready: boolean; text: string; usable: boolean }> | null): void {
    const key = slots ? slots.map((s) => `${s.name}:${s.ready}:${s.text}:${s.usable}`).join("|") : "";
    if (key === this.lastAbilities) return;
    this.lastAbilities = key;
    this.abilities.hidden = !slots;
    if (!slots) return;
    slots.forEach((s, i) => {
      const box = el(`ab${i + 1}`);
      box.className = `ab${s.ready && s.usable ? " ready" : ""}${s.usable ? "" : " off"}`;
      box.querySelector(".ab-name")!.textContent = s.name;
      box.querySelector(".ab-cd")!.textContent = s.text;
    });
  }

  /** The hunter's scan result: lit quarters (front, right, back, left) and a count, for a few seconds. */
  showScan(count: number, quadrants: number, seconds: number): void {
    for (let i = 0; i < 4; i++) this.scan.querySelector(`.q${i}`)!.classList.toggle("lit", (quadrants & (1 << i)) !== 0);
    this.scanText.textContent = count === 0 ? "Nothing nearby" : `${count} disguised nearby`;
    this.scan.hidden = false;
    window.clearTimeout(this.scanTimer);
    this.scanTimer = window.setTimeout(() => { this.scan.hidden = true; }, seconds * 1000);
  }

  /**
   * The skill-check arc: `pos` is the needle (0..1 along the arc), `start`/`size`
   * the highlighted window; `waiting` while the needle hasn't started. `result`
   * flashes the outcome briefly after a check (null hides everything).
   */
  /** Head-jump stun: the hunter's own countdown (`self`), or a notice for everyone else. */
  setStun(secondsLeft: number | null, self: boolean): void {
    const key = secondsLeft === null ? "" : `${self}|${secondsLeft.toFixed(1)}`;
    if (key === this.lastStun) return;
    this.lastStun = key;
    this.stun.hidden = secondsLeft === null;
    if (secondsLeft === null) return;
    this.stun.classList.toggle("other", !self);
    this.stunText.textContent = self ? `STUNNED — ${secondsLeft.toFixed(1)} s` : `The hunter is stunned — ${Math.ceil(secondsLeft)} s`;
  }

  setSkillCheck(c: { pos: number; start: number; size: number; waiting: boolean } | null, result: "ok" | "miss" | null): void {
    const key = c ? `${c.pos.toFixed(3)}|${c.start}|${c.size}|${c.waiting}` : `r${result}`;
    if (key === this.lastSkill) return;
    this.lastSkill = key;
    this.skill.hidden = !c && !result;
    this.skill.classList.toggle("ok", result === "ok");
    this.skill.classList.toggle("miss", result === "miss");
    if (c) {
      this.skillWin.setAttribute("stroke-dasharray", `${c.size} 2`);
      this.skillWin.setAttribute("stroke-dashoffset", String(-c.start));
      this.skillNeedle.setAttribute("transform", `rotate(${(c.pos * 180 - 90).toFixed(1)} 60 60)`);
      this.skillText.textContent = c.waiting ? `Skill check — let go of ${this.interactKey}…` : `Press ${this.interactKey} in the zone!`;
    } else {
      this.skillText.textContent = result === "ok" ? "Good!" : result === "miss" ? "Missed!" : "";
    }
  }


  /** Picks a survivor to watch from the spectate bar (set by the session). */
  onSpectatePick: ((id: string) => void) | null = null;
  private readonly spectateBar = el("spectate-bar");
  private readonly spectateList = el("spectate-list");
  private lastSpectateKey = "";

  /**
   * Spectate bar (bottom right): the survivors still in play, the watched one
   * highlighted, numbered for the 1–9 keys. `null` hides it. Rebuilt only when
   * something shown changes.
   */
  setSpectate(list: ReadonlyArray<{ id: string; name: string; color: number; status: string }> | null, watched: string): void {
    const key = list ? `${watched}|${list.map((q) => `${q.id}:${q.name}:${q.color}:${q.status}`).join(",")}` : "";
    if (key === this.lastSpectateKey) return;
    this.lastSpectateKey = key;
    this.spectateBar.hidden = !list;
    this.spectateList.replaceChildren();
    if (!list) return;
    list.forEach((q, i) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.id = q.id;
      b.className = `${q.id === watched ? "selected" : ""} ${q.status === "down" ? "down" : ""}`.trim();
      b.setAttribute("aria-pressed", String(q.id === watched));
      b.title = `Watch ${q.name}${i < 9 ? ` (${i + 1})` : ""}`;
      if (i < 9) {
        const k = document.createElement("span");
        k.className = "sb-key";
        k.textContent = String(i + 1);
        b.append(k);
      }
      const dot = document.createElement("span");
      dot.className = "sb-dot";
      dot.style.background = `#${(PLAYER_COLORS[q.color] ?? 0xffffff).toString(16).padStart(6, "0")}`;
      const name = document.createElement("span");
      name.textContent = q.name;
      b.append(dot, name);
      if (q.status) {
        const st = document.createElement("span");
        st.className = "sb-status";
        st.textContent = q.status;
        b.append(st);
      }
      // Don't let the click reach the pause menu (which would re-capture the mouse).
      b.addEventListener("click", (e) => { e.stopPropagation(); this.onSpectatePick?.(q.id); });
      li.append(b);
      this.spectateList.append(li);
    });
  }

  showPause(visible: boolean): void {
    this.pause.hidden = !visible;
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

  /** Role badge and the match banner (lobby status, countdown, result, spectating). Cheap when unchanged. */
  setMatch(role: string, banner: string): void {
    const key = `${role}|${banner}`;
    if (key === this.lastMatchKey) return;
    this.lastMatchKey = key;
    const label: Record<string, string> = { hunter: "HUNTER", survivor: "SURVIVOR", spectator: "SPECTATING", none: "WARM-UP" };
    this.roleBadge.textContent = label[role] ?? role.toUpperCase();
    this.roleBadge.className = role;
    this.roleBadge.hidden = false;
    this.matchBanner.innerHTML = banner; // built only from fixed strings and escaped names
    this.matchBanner.hidden = banner === "";
  }

  /** Round timer (null hides the strip) and a short status (objectives, survivors). */
  setRoundInfo(timer: string | null, low: boolean, status: string): void {
    const key = `${timer}|${low}|${status}`;
    if (key === this.lastRoundKey) return;
    this.lastRoundKey = key;
    this.roundInfo.hidden = timer === null;
    this.roundTimer.textContent = timer ?? "";
    this.roundTimer.classList.toggle("low", low);
    this.roundStatus.textContent = status;
  }

  /** Survivor guidance: what to do next and which way (angle relative to where you look, radians). */
  setGuide(text: string | null, angle = 0): void {
    const key = `${text}|${Math.round(angle * 20)}`;
    if (key === this.lastGuideKey) return;
    this.lastGuideKey = key;
    this.guide.hidden = text === null;
    this.guideText.textContent = text ?? "";
    this.guideArrow.style.transform = `rotate(${(-angle * 180) / Math.PI}deg)`;
  }

  /** A line in the round feed (fades out). */
  feed(text: string): void {
    const d = document.createElement("div");
    d.textContent = text;
    this.feedBox.prepend(d);
    while (this.feedBox.childElementCount > 5) this.feedBox.lastElementChild!.remove();
    window.setTimeout(() => d.remove(), 6000);
  }

  /** Disguised, in the air, right above the hunter's head: "land now". */
  setHeadJumpCue(on: boolean): void {
    if (this.headJumpCue.hidden === !on) return;
    this.headJumpCue.hidden = !on;
  }

  /** Channel progress bar under the crosshair (null hides it). */
  setAction(label: string | null, progress: number): void {
    const key = `${label}|${Math.round(progress * 100)}`;
    if (key === this.lastActionKey) return;
    this.lastActionKey = key;
    this.action.hidden = label === null;
    this.actionFill.style.width = `${Math.round(progress * 100)}%`;
    this.actionText.textContent = label ? `${label} ${Math.round(progress * 100)}%` : "";
  }

  /** The hunter's blindfold during the survivors' head start (null removes it). */
  setBlind(text: string | null): void {
    if (text === this.lastBlind) return;
    this.lastBlind = text;
    this.blind.hidden = text === null;
    this.blindText.textContent = text ?? "";
  }

  /** Results screen (null hides it). Values are plain text. */
  setResults(r: { title: string; winner: string; rows: Array<[string, string]>; foot: string } | null): void {
    const key = r ? JSON.stringify(r) : "";
    if (key === this.lastResultsKey) return;
    this.lastResultsKey = key;
    this.results.hidden = r === null;
    if (!r) return;
    const title = el("results-title");
    title.textContent = r.title;
    title.className = r.winner;
    el("results-table").replaceChildren(...r.rows.map(([k, v]) => {
      const tr = document.createElement("tr");
      const a = document.createElement("td"), b = document.createElement("td");
      a.textContent = k;
      b.textContent = v;
      tr.append(a, b);
      return tr;
    }));
    el("results-foot").textContent = r.foot;
  }

  /** Survivor's own health (null hides the bar). */
  setHealth(health: number | null, max: number): void {
    if (health === this.lastHealth) return;
    this.lastHealth = health ?? -1;
    this.health.hidden = health === null;
    if (health === null) {
      this.vignette.classList.remove("injured");
      return;
    }
    const f = Math.max(0, health) / max;
    this.healthFill.style.width = `${(f * 100).toFixed(0)}%`;
    this.healthText.textContent = `${Math.max(0, health)} / ${max}`;
    this.health.classList.toggle("injured", f < 1 && f > 0.34);
    this.health.classList.toggle("critical", f <= 0.34);
    this.vignette.classList.toggle("injured", f < 1 && health > 0);
  }

  /** Health of the survivor's disguise (null hides the bar: human form, or not a survivor). */
  setPropHealth(value: number | null, max: number): void {
    const key = value === null ? -1 : value * 1000 + max;
    if (key === this.lastPropHealth) return;
    this.lastPropHealth = key;
    this.propHealth.hidden = value === null;
    if (value === null) return;
    this.propHealthFill.style.width = `${((Math.max(0, value) / max) * 100).toFixed(0)}%`;
    this.propHealthText.textContent = `Disguise ${Math.max(0, value)} / ${max}`;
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

  /** Persistent one-line hint at the bottom of the screen ("" hides it). */
  setPrompt(text: string): void {
    this.prompt.textContent = text;
    this.prompt.hidden = text === "";
  }

  /** Short-lived message, e.g. why a transform was refused. */
  flashNotice(text: string): void {
    this.notice.textContent = text;
    this.notice.hidden = false;
    window.clearTimeout(this.noticeTimer);
    this.noticeTimer = window.setTimeout(() => (this.notice.hidden = true), 1800);
  }

  setPing(ms: number): void {
    this.ping.textContent = `${Math.round(ms)} ms`;
  }

  toggleDebug(): void {
    this.debugOverlay.hidden = !this.debugOverlay.hidden;
  }

  setDebugText(text: string): void {
    if (!this.debugOverlay.hidden) this.debugOverlay.textContent = text;
  }

  /** Rebuilds the roster only when something visible changed (called every patch). */
  /** `hunterView`: the hunter doesn't see who is down (a decoy "going down" must look the same). */
  updateRoster(state: NetRoomState, selfId: string, hunterView = false): void {
    const rows: Array<{ id: string; name: string; color: number; connected: boolean; role: string; ready: boolean; alive: boolean; status: string; rescued: boolean }> = [];
    state.players.forEach((p, id) => {
      // Teammates (and ourselves) come with exact details; otherwise only the public, coarse status.
      const team = state.teams?.get(id);
      const status = team?.status ?? (p.publicStatus === "in_play" ? "active" : p.publicStatus);
      rows.push({ id, name: p.name, color: p.colorIndex, connected: p.connected, role: p.role, ready: p.ready, alive: p.alive, status, rescued: (team?.protectedUntil ?? 0) > state.tick });
    });
    rows.sort((a, b) => a.color - b.color);
    const lobby = state.phase === "lobby" || state.phase === "countdown";
    const key = `${lobby}|${hunterView}|` + rows.map((r) => `${r.id}:${r.name}:${r.color}:${r.connected}:${r.role}:${r.ready}:${r.alive}:${r.status}:${r.rescued}`).join("|");
    if (key === this.lastRosterKey) return;
    this.lastRosterKey = key;

    this.playerCount.textContent = String(rows.length);
    this.playerList.replaceChildren(
      ...rows.map((r) => {
        const li = document.createElement("li");
        if (!r.connected) li.classList.add("away");
        const dot = document.createElement("span");
        dot.className = "dot";
        dot.style.background = `#${(PLAYER_COLORS[r.color] ?? 0xffffff).toString(16).padStart(6, "0")}`;
        const name = document.createElement("span");
        name.textContent = r.name; // textContent: names are untrusted input
        li.append(dot, name);
        if (r.id === selfId) {
          const you = document.createElement("span");
          you.className = "you";
          you.textContent = "(you)";
          li.append(you);
        }
        const tag = (text: string, cls = "you") => {
          const t = document.createElement("span");
          t.className = cls;
          t.textContent = text;
          li.append(t);
        };
        if (lobby) tag(r.ready ? "✓ ready" : "not ready", r.ready ? "ready" : "you");
        else if (r.role === "hunter") tag("hunter", "hunter-tag");
        else if (r.role === "spectator") tag("spectating");
        else if (r.status === "downed") tag(hunterView ? "in play" : "down", hunterView ? "you" : "hunter-tag");
        else if (r.status === "carried") tag("carried", "hunter-tag");
        else if (r.status === "captured") tag("captured", "hunter-tag");
        else if (r.status === "escaped") tag("escaped", "ready");
        else if (r.status === "eliminated") tag("eliminated");
        else if (r.rescued) tag("rescued", "ready");
        else if (r.role === "survivor") tag(hunterView ? "in play" : "active");
        if (!r.connected) {
          const away = document.createElement("span");
          away.className = "you";
          away.textContent = "reconnecting…";
          li.append(away);
        }
        return li;
      }),
    );
    el("player-count").title = `${rows.length} of ${MAX_PLAYERS}`;
  }
}
