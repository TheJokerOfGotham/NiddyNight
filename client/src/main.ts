import { initPhysics, TEST_LEVEL } from "@niddynight/shared";
import { clientConfig } from "./core/config.js";
import { GameSession } from "./core/GameSession.js";
import { Renderer } from "./core/Renderer.js";
import { NetworkClient, describeJoinError, type GameRoom } from "./networking/NetworkClient.js";
import { el } from "./ui/dom.js";
import { Hud } from "./ui/Hud.js";
import { Lobby } from "./ui/Lobby.js";
import { buildEnvironment } from "./world/Environment.js";

/**
 * App shell: lobby <-> game session state machine and the render loop.
 * The 3D scene renders behind the lobby too (slow orbiting camera).
 */
async function main(): Promise<void> {
  await initPhysics();

  const renderer = new Renderer(el("app"));
  buildEnvironment(renderer.scene, TEST_LEVEL);

  const net = new NetworkClient(clientConfig.serverUrl);
  let session: GameSession | null = null;

  const hud = new Hud({
    onResume: () => session?.requestLock(),
    onLeave: () => void net.leave(),
  });

  const enterRoom = (room: GameRoom) => {
    session?.dispose();
    const s = new GameSession(renderer, net, hud);
    session = s;
    net.listen({
      onState: (state) => s.onState(state),
      onDrop: () => s.onDrop(),
      onReconnect: () => s.onReconnect(),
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
  });
  lobby.show();

  // Best effort: tell the server we're leaving on purpose so our avatar is
  // removed immediately instead of after the reconnection grace period.
  window.addEventListener("pagehide", () => void net.leave());

  if (clientConfig.debug) {
    Object.assign(window, {
      __niddy: {
        snapshot: () => session?.debugSnapshot() ?? null,
        setLook: (yaw: number, pitch?: number) => session?.debugSetLook(yaw, pitch),
      },
    });
  }

  let last = performance.now();
  const loop = (now: number) => {
    const dt = Math.min((now - last) / 1000, 0.25);
    last = now;
    if (session) {
      session.frame(now, dt);
    } else {
      // Lobby backdrop: slow orbit around the test field.
      const a = now * 0.00005;
      renderer.camera.position.set(Math.sin(a) * 22, 7, Math.cos(a) * 22);
      renderer.camera.lookAt(0, 1, 0);
    }
    renderer.render();
    requestAnimationFrame(loop);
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
