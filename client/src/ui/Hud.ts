import { MAX_PLAYERS, PLAYER_COLORS, type NetRoomState } from "@niddynight/shared";
import { el } from "./dom.js";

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
  private readonly prompt = el("prompt");
  private readonly notice = el("notice");
  private readonly roleBadge = el("role-badge");
  private readonly matchBanner = el("match-banner");
  private readonly health = el("health");
  private readonly healthFill = el("health-fill");
  private readonly healthText = el("health-text");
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
  private readyHandler: (() => void) | null = null;

  constructor(handlers: { onResume(): void; onLeave(): void; onVolume?(v: number): void; onMute?(): void; onQuality?(level: "low" | "medium" | "high"): void; onAmbient?(v: number): void; onEffects?(v: number): void }) {
    // Pause menu tabs.
    for (const tab of Array.from(document.querySelectorAll<HTMLButtonElement>("#pause .tab"))) {
      tab.addEventListener("click", () => this.showTab(tab.dataset.tab!));
    }
    el("lp-ready").addEventListener("click", () => this.readyHandler?.());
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
    this.setSkillCheck(null, null);
    this.setStun(null, false);
    this.setLobbyPanel(null);
    this.showReconnect(false);
    this.scan.hidden = true;
    this.feedBox.replaceChildren();
  }

  /** The Ready button in the in-room lobby panel. */
  onReady(handler: () => void): void {
    this.readyHandler = handler;
  }

  showTab(name: string): void {
    for (const t of Array.from(document.querySelectorAll<HTMLButtonElement>("#pause .tab"))) t.classList.toggle("active", t.dataset.tab === name);
    for (const p of Array.from(document.querySelectorAll<HTMLElement>("#pause .tab-page"))) p.hidden = p.dataset.page !== name;
  }

  /**
   * In-room lobby panel (warm-up and countdown): the code to share, everyone
   * with their ready state and how often they've hunted, a big countdown.
   * Null hides it (in a round).
   */
  setLobbyPanel(p: { code: string; me: string; players: Array<{ id: string; name: string; color: number; ready: boolean; hunts: number; connected: boolean }>; countdown: number | null; minPlayers: number } | null): void {
    const key = p ? JSON.stringify(p) : "";
    if (key === this.lastLobbyKey) return;
    this.lastLobbyKey = key;
    const panel = el("lobby-panel");
    panel.hidden = !p;
    this.root.classList.toggle("in-lobby", !!p);
    if (!p) return;
    el("lp-code").textContent = p.code;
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
      const ready = document.createElement("span");
      ready.className = q.ready ? "lp-ready" : "lp-wait";
      ready.textContent = q.ready ? "✓ ready" : "…";
      li.append(dot, name, hunts, ready);
      return li;
    }));
    const cd = el("lp-countdown");
    cd.hidden = p.countdown === null;
    cd.textContent = p.countdown === null ? "" : String(p.countdown);
    const meReady = p.players.find((q) => q.id === p.me)?.ready ?? false;
    const btn = el("lp-ready");
    btn.textContent = meReady ? "Ready ✓ (click to cancel)" : p.players.length < p.minPlayers ? `Ready (need ${p.minPlayers} players)` : "Ready";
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
      this.skillText.textContent = c.waiting ? "Skill check — let go of E…" : "Press E in the zone!";
    } else {
      this.skillText.textContent = result === "ok" ? "Good!" : result === "miss" ? "Missed!" : "";
    }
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
