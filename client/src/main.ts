import * as THREE from "three";
import { ClientMessage, FARM_MAP, collisionFingerprint, initPhysics, propType } from "@niddynight/shared";
import { clientConfig } from "./core/config.js";
import { GameSession } from "./core/GameSession.js";
import { Renderer } from "./core/Renderer.js";
import { NetworkClient, describeJoinError, type GameRoom } from "./networking/NetworkClient.js";
import { ServerWake } from "./networking/ServerWake.js";
import { el } from "./ui/dom.js";
import { Hud } from "./ui/Hud.js";
import { Lobby } from "./ui/Lobby.js";
import { Tutorial } from "./ui/Tutorial.js";
import { loadModels } from "./assets/modelLibrary.js";
import { buildEnvironment } from "./world/Environment.js";
import { QUALITY_PRESETS, loadQuality, saveQuality, type QualityLevel } from "./core/quality.js";
import { readAudioPrefs, writeAudioPrefs } from "./fx/Effects.js";
import { MenuAudio } from "./fx/MenuAudio.js";
import { inputDevice } from "./input/device.js";
import { GamepadInput } from "./player/GamepadInput.js";
import { Confirm, OnScreenKeyboard } from "./ui/Dialogs.js";
import { initFullscreen } from "./ui/fullscreen.js";
import { syncHints } from "./ui/hints.js";
import { MenuNav, type NavFeedback } from "./ui/MenuNav.js";
import { SettingsView } from "./ui/SettingsView.js";
import { applyUiPrefs } from "./ui/uiSettings.js";

/**
 * App shell: lobby <-> game session state machine and the render loop.
 * The 3D scene renders behind the lobby too (the farmhouse at night).
 */
async function main(): Promise<void> {
  applyUiPrefs(); // interface size, skill-check size, reduced motion
  const server = new ServerWake(clientConfig.serverUrl);
  void server.ready(); // first thing: if it is asleep, it starts while the farm loads
  await Promise.all([initPhysics(), loadModels()]);

  const renderer = new Renderer(el("app"));
  const env = buildEnvironment(renderer.scene, renderer.renderer, FARM_MAP);
  const setQuality = (level: QualityLevel) => {
    const q = QUALITY_PRESETS[level];
    renderer.applyQuality(q);
    env.applyQuality(q);
    session?.applyQuality(q);
    saveQuality(level);
  };
  {
    const q = loadQuality();
    renderer.applyQuality(q);
    env.applyQuality(q);
  }

  const net = new NetworkClient(clientConfig.serverUrl);
  net.preferHunter = clientConfig.debug && new URLSearchParams(window.location.search).get("hunter") === "1";
  net.fastRound = clientConfig.debug && new URLSearchParams(window.location.search).get("fast") === "1";
  net.thunderSeconds = clientConfig.debug ? Number(new URLSearchParams(window.location.search).get("thunder") ?? 0) || 0 : 0;
  net.calmDog = clientConfig.debug && new URLSearchParams(window.location.search).get("dog") === "0";
  let session: GameSession | null = null;

  const menuAudio = new MenuAudio(() => session?.audioPrefs ?? readAudioPrefs());

  // Audio from the title screen's Settings (no session yet): remembered, used by the next room.
  const showAudioPrefs = () => {
    const a = readAudioPrefs();
    hud.setVolumeUI(a.master, a.muted, a.ambient, a.effects);
  };
  const hud = new Hud({
    onResume: () => session?.resume(),
    onLeave: () => void net.leave(),
    onRename: (name) => {
      lobby.setName(name);
      net.send(ClientMessage.Rename, name);
    },
    onVolume: (v) => {
      if (session) session.setVolume(v); else writeAudioPrefs({ master: v });
      menuAudio.refresh();
    },
    onMute: () => {
      if (session) session.toggleMute();
      else {
        writeAudioPrefs({ muted: !readAudioPrefs().muted });
        showAudioPrefs();
      }
      menuAudio.refresh();
    },
    onQuality: (level) => setQuality(level),
    onAmbient: (v) => {
      if (session) session.setAmbientVolume(v); else writeAudioPrefs({ ambient: v });
      menuAudio.refresh();
    },
    onEffects: (v) => {
      if (session) session.setEffectsVolume(v); else writeAudioPrefs({ effects: v });
      menuAudio.refresh();
    },
    onVoiceVolume: (v) => session?.setVoiceVolume(v),
  });
  hud.setQualityUI(env.quality.level);

  // One controller and one menu navigator for the whole page (title screen and rooms).
  const pad = new GamepadInput();
  const nav = new MenuNav();
  // Every menu sounds the same; in the hand it is a faint tap, only for who is holding the controller.
  const TAPS: Record<NavFeedback, [strength: number, ms: number]> = { move: [0.12, 18], select: [0.3, 32], back: [0.2, 26], change: [0.08, 14] };
  nav.onFeedback = (kind, onPad) => {
    menuAudio.play(kind);
    if (onPad) pad.tap(...TAPS[kind]);
  };
  const confirm = new Confirm(nav);
  const osk = new OnScreenKeyboard(nav);
  const settings = new SettingsView(pad, nav);
  hud.attachNav(nav, confirm, new Tutorial(nav, () => inputDevice.current), osk);
  initFullscreen();

  const enterRoom = (room: GameRoom) => {
    session?.dispose();
    const s = new GameSession(renderer, net, hud, env, pad, nav);
    session = s;
    s.onMuteToggled = () => menuAudio.refresh();
    net.listen({
      onState: (state) => s.onState(state),
      onDrop: () => s.onDrop(),
      onReconnect: () => s.onReconnect(),
      onNotice: (msg) => s.onNotice(msg),
      onAttack: (msg) => s.onAttack(msg),
      onHurt: (msg) => s.onHurt(msg),
      onHit: (msg) => s.onHit(msg),
      onEvent: (msg) => s.onEvent(msg),
      onScan: (msg) => s.onScan(msg),
      onSkillCheck: (msg) => s.onSkillCheck(msg),
      onVoicePeers: (peers) => s.onVoicePeers(peers),
      onVoiceSignal: (msg) => s.onVoiceSignal(msg),
      onVoiceConfig: (msg) => s.onVoiceConfig(msg),
      onDread: (level) => s.onDread(level),
      onLeave: (consented, code) => {
        s.dispose();
        if (session === s) session = null;
        hud.hide();
        lobby.show(consented ? "" : `Disconnected from the room (code ${code}).`);
        history.replaceState(null, "", window.location.pathname + debugQuery());
      },
    });
    lobby.hide();
    hud.show(room.roomId);
    // Shareable link: ?room=CODE pre-fills the join box for friends.
    history.replaceState(null, "", `?room=${room.roomId}${debugQuery("&")}`);
  };

  const lobby = new Lobby({
    create: async (name) => {
      try {
        enterRoom(await net.createRoom(name));
      } catch (err) {
        throw new Error(describeJoinError(err, clientConfig.serverUrl));
      }
    },
    join: async (code, name) => {
      try {
        enterRoom(await net.joinRoom(code, name));
      } catch (err) {
        throw new Error(describeJoinError(err, clientConfig.serverUrl));
      }
    },
  }, server);
  lobby.attachNav(nav, osk, () => { showAudioPrefs(); hud.openSettings(); });
  window.dispatchEvent(new Event("game-ready")); // index.html repeats a menu button pressed too early
  lobby.show();

  // Best effort: tell the server we're leaving on purpose so our avatar is
  // removed immediately instead of after the reconnection grace period.
  window.addEventListener("pagehide", () => void net.leave());

  // Debug free camera (lobby only): used for area screenshots and perf sampling.
  let freeCam: { x: number; y: number; z: number; yaw: number; pitch: number } | null = null;
  // Debug free camera: is it under a roof? (Checked once per placement against the map mesh; in a
  // session GameSession does this every 150 ms with the physics world.)
  let freeCamUnderRoof = false;
  const roofRay = new THREE.Raycaster();
  /** CPU time per frame spent in game logic (prediction, interpolation, camera), smoothed. Excludes rendering. */
  // Game-logic CPU per frame (everything before render), last 240 frames.
  const cpuRing = new Float32Array(240);
  let cpuN = 0;
  if (clientConfig.debug) {
    Object.assign(window, {
      __niddy: {
        snapshot: () => session?.debugSnapshot() ?? null,
        /** Menu music and sounds: what plays, what was played; and a jump to near the end of the track. */
        menuAudio: () => menuAudio.state(),
        menuMusicSkip: (secondsLeft: number) => menuAudio.skipToEnd(secondsLeft),
        /** Graphics quality (low / medium / high), live. */
        setQuality: (level: QualityLevel) => { setQuality(level); hud.setQualityUI(level); },
        quality: () => ({ ...env.quality, post: renderer.post.active, pixelRatio: renderer.renderer.getPixelRatio(), propsCastShadow: env.props.mesh.castShadow, blobs: env.blobs.count }),
        /** Weather: the shared rain intensity (a function of the server tick), the indoor fade, what is drawn. */
        weather: () => env.rain.state,
        /** Tests: pause rain (pixel comparisons must not see streaks move between captures). */
        setRain: (on: boolean) => { env.rain.enabled = on; env.windy = on; },
        /** Tests: hold the weather at a server tick (null: let it follow the clock again). */
        setWeatherTick: (tick: number | null) => { env.weatherTick = tick; },
        /** Instanced vegetation drawn right now, by mesh name (quality thins it out). */
        decor: () => {
          const out: Record<string, number> = {};
          // Corn comes in chunks (corn-0, corn-1, ...) and pines in several models (trees-0, ...): one total each.
          for (const o of renderer.scene.children) if (o.userData.decor) { const k = o.name.replace(/-\d+$/, ""); out[k] = (out[k] ?? 0) + (o as THREE.InstancedMesh).count; }
          return out;
        },
        /** Decorative asset loading: requested / loaded / failed / fallbacks, once settled. */
        assets: async () => { await env.assetsReady; return { ...env.assets.stats, decor: renderer.scene.getObjectByName("decor-assets")!.children.length }; },
        setLook: (yaw: number, pitch?: number) => session?.debugSetLook(yaw, pitch),
        minimap: () => session?.debugMinimap() ?? null,
        dog: () => session?.debugDog() ?? null,
        horses: () => session?.debugHorses() ?? null,
        cows: () => session?.debugCows() ?? null,
        /** Hash of all collision inputs; must equal the server's (tests/browser-props.ts). */
        collisionFingerprint: () => collisionFingerprint(FARM_MAP, (t) => propType(t).collision),
        freezeCamera: (frozen: boolean) => session?.debugFreezeCamera(frozen),
        /** Left click (transform) without pointer lock. */
        click: () => session?.debugClick(),
        ready: () => session?.debugReady(),
        lineup: () => session?.debugLineup() ?? null,
        enterFarm: () => session?.enterFarm(),
        pad: () => session?.debugPad() ?? null,
        backToLineup: () => session?.backToLineup(),
        pickRole: (role: "survivor" | "hunter") => session?.debugPickRole(role),
        toggleMic: () => session?.debugToggleMic(),
        toggleGlobalVoice: () => session?.debugToggleGlobalVoice(),
        voiceStats: () => session?.debugVoiceStats() ?? Promise.resolve([]),
        /** Test-only (server TEST_HOOKS=1): teleport to a feet position. */
        teleport: (x: number, y: number, z: number) => net.send(ClientMessage.TestTeleport, [x, y, z]),
        /** Every prop instance's rendered pose, plus the batch's instance count. */
        props: () => ({
          instanceCount: env.props.instanceCount,
          poses: FARM_MAP.props.map((p) => ({ id: p.id, type: p.type, ...env.props.pose(p.id)! })),
          copies: env.props.copyList(),
          originalGeometry: FARM_MAP.props.map((p) => env.props.geometryOfOriginal(p.id)),
        }),
        setCamera: (x: number, y: number, z: number, yaw: number, pitch = 0) => {
          freeCam = { x, y, z, yaw, pitch };
          const mapMesh = renderer.scene.getObjectByName("map-static");
          roofRay.set(new THREE.Vector3(x, y, z), new THREE.Vector3(0, 1, 0));
          roofRay.far = 25;
          freeCamUnderRoof = !!mapMesh && roofRay.intersectObject(mapMesh, false).length > 0;
        },
        /** World point -> CSS pixel coordinates on the canvas (null if behind the camera). */
        project: (x: number, y: number, z: number) => {
          const v = new THREE.Vector3(x, y, z).project(renderer.camera);
          if (v.z > 1) return null;
          const r = renderer.canvas.getBoundingClientRect();
          return { x: ((v.x + 1) / 2) * r.width, y: ((1 - v.y) / 2) * r.height };
        },
        /** Renders a frame and returns RGBA pixels of a CSS-pixel rectangle (top-left origin). */
        readPixels: (x: number, y: number, w: number, h: number) => {
          renderer.render();
          const gl = renderer.renderer.getContext();
          const dpr = renderer.renderer.getPixelRatio();
          const [px, py, pw, ph] = [x, y, w, h].map((v) => Math.round(v * dpr)) as [number, number, number, number];
          const buf = new Uint8Array(pw * ph * 4);
          gl.readPixels(px, gl.drawingBufferHeight - py - ph, pw, ph, gl.RGBA, gl.UNSIGNED_BYTE, buf);
          return Array.from(buf);
        },
        /** Show/hide a named scene object (perf A/B: "props", "corn", "map-static", ...). */
        setVisible: (name: string, visible: boolean) => {
          // "corn" means every corn chunk.
          const objs = name === "corn" ? renderer.scene.children.filter((o) => o.name.startsWith("corn-")) : [renderer.scene.getObjectByName(name)].filter((o) => !!o);
          for (const o of objs) o!.visible = visible;
          return objs.length > 0;
        },
        /** Perf A/B: keep only the first `n` point lights (changing the count recompiles shaders). */
        limitPointLights: (n: number) => {
          let i = 0;
          renderer.scene.traverse((o) => { if ((o as THREE.PointLight).isPointLight) o.visible = i++ < n; });
          return i;
        },
        /** Perf A/B: named top-level scene objects. */
        sceneObjects: () => renderer.scene.children.map((o) => o.name).filter((n) => n),
        renderInfo: () => {
          const n = Math.min(cpuN, cpuRing.length);
          const v = Array.from(cpuRing.subarray(0, n)).sort((a, b) => a - b);
          const simCpuMs = n ? v.reduce((a, b) => a + b, 0) / n : 0;
          const simCpuP95 = n ? v[Math.floor(n * 0.95)]! : 0;
          return { ...renderer.renderer.info.render, ...renderer.renderer.info.memory, simCpuMs, simCpuP95 };
        },
        /**
         * Renders `frames` frames back to back, then forces a GPU sync (1-pixel
         * readPixels). Returns the true average cost of one frame (CPU + GPU) in ms.
         */
        /**
         * Frame cost samples (mean frame time of successive 5-frame windows, GPU-synced),
         * for averages and percentiles, plus renderer memory counts.
         */
        benchmarkFrames: (frames = 120) => {
          const gl = renderer.renderer.getContext();
          const px = new Uint8Array(4);
          renderer.render();
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          // Timed in windows of 5 frames with one GPU sync each: per-frame syncs would serialise CPU
          // and GPU and inflate every frame; windows keep the pipeline while still showing spikes.
          const out: number[] = [];
          const WINDOW = 5;
          for (let i = 0; i < frames; i += WINDOW) {
            const t0 = performance.now();
            for (let k = 0; k < WINDOW; k++) renderer.render();
            gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
            out.push((performance.now() - t0) / WINDOW);
          }
          return { frames: out, memory: { ...renderer.renderer.info.memory }, programs: renderer.renderer.info.programs?.length ?? 0 };
        },
        benchmark: (frames = 120) => {
          const gl = renderer.renderer.getContext();
          const px = new Uint8Array(4);
          renderer.render();
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          const t0 = performance.now();
          for (let i = 0; i < frames; i++) renderer.render();
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
          return (performance.now() - t0) / frames;
        },
      },
    });
  }

  let last = performance.now();
  // Testing branch: a hidden tab gets no requestAnimationFrame, so its player would freeze. A worker
  // timer (not throttled like a page's own timers) keeps simulating and sending input while hidden;
  // only drawing is skipped. Lets two tabs play against each other.
  const background = new Worker(URL.createObjectURL(new Blob(["setInterval(() => postMessage(0), 1000 / 60);"], { type: "text/javascript" })));
  background.onmessage = () => { if (document.hidden) step(performance.now(), false); };
  const loop = (now: number) => {
    if (!document.hidden) step(now, true);
    requestAnimationFrame(loop);
  };
  const step = (now: number, draw: boolean) => {
    const frameStart = performance.now();
    const dt = Math.min((now - last) / 1000, 0.25);
    last = now;
    // The controller: read once per frame, for menus everywhere and for play.
    pad.poll(dt);
    inputDevice.updatePad(pad.connected, pad.lastUsed, pad.id);
    if (!session && pad.connected) nav.handlePad(pad); // title screen, its Settings, How to play
    if (session) {
      session.frame(now, dt);
    } else if (freeCam) {
      renderer.camera.position.set(freeCam.x, freeCam.y, freeCam.z);
      renderer.camera.rotation.order = "YXZ";
      renderer.camera.rotation.set(freeCam.pitch, freeCam.yaw, 0);
    } else {
      // Title backdrop: the farmhouse porch from low in the yard, lit windows on the right and the
      // menu's side dark. The camera sways a little; it stands still under reduced motion.
      const still = document.documentElement.classList.contains("reduce-motion");
      const sway = still ? 0 : Math.sin(now * 0.00012);
      renderer.camera.position.set(-6 + sway * 0.7, 0.8, -6 + sway * 0.3);
      renderer.camera.lookAt(-10, 4.2, 8);
    }
    nav.sync();
    menuAudio.update(dt, (session?.waiting ?? true) && !document.hidden);
    syncHints();
    settings.update(dt);
    env.update(dt);
    // The lobby backdrop has weather too (no server tick yet: a local clock).
    if (!session) env.updateWeather(now * 0.06, dt, renderer.camera.position, !!freeCam && freeCamUnderRoof);
    cpuRing[cpuN++ % cpuRing.length] = performance.now() - frameStart;
    if (!draw) return;
    // The character lineup is its own small scene, drawn instead of the farm.
    if (session?.lineupActive) session.lineupView.render(renderer.renderer);
    else renderer.render();
  };
  requestAnimationFrame(loop);
}

function debugQuery(sep = "?"): string {
  return new URLSearchParams(window.location.search).get("debug") === "1" ? `${sep}debug=1` : "";
}

main().catch((err: unknown) => {
  console.error(err);
  const p = document.createElement("p");
  p.style.cssText = "position:fixed;inset:auto 16px 16px;color:#e2574c;font:16px system-ui";
  p.textContent = `Failed to start: ${String(err)}`;
  document.body.append(p);
});
