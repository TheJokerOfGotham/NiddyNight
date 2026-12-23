import { NO_PROP, STAMINA, type NetBody, type NetEntity, type NetPlayer, type NetTeam } from "@niddynight/shared";

/**
 * Since Milestone 7 a player arrives in up to three parts: public facts
 * (everyone), a body (only if this client may know where they are) and team
 * details (only for ourselves and teammates). These helpers merge them into
 * the plain shapes the rest of the client works with. Schema instances expose
 * fields as accessors, so fields are copied explicitly.
 */

/** A remote player we can see: public facts + body, plus the exact status if they're a teammate. */
export type SeenPlayer = NetPlayer & NetBody & { status: string };

/** Ourselves: public facts + our team details + the few body fields the HUD needs. */
export type Me = NetPlayer & NetTeam & { scanTick: number; prop: number };

export function copyBody(b: NetBody): NetBody {
  return {
    x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, grounded: b.grounded, heading: b.heading,
    tiltX: b.tiltX, tiltZ: b.tiltZ, tiltVX: b.tiltVX, tiltVZ: b.tiltVZ, skillCd: b.skillCd, skillTicks: b.skillTicks, stun: b.stun, stamina: b.stamina ?? STAMINA.full, winded: b.winded ?? false,
    pose: b.pose, poseTicks: b.poseTicks, yaw: b.yaw, pitch: b.pitch, sprinting: b.sprinting, ack: b.ack, prop: b.prop, scanTick: b.scanTick, flags: b.flags ?? 0, downed: b.downed ?? false,
    rollHeld: b.rollHeld ?? false, jumpHeld: b.jumpHeld ?? false, airJumped: b.airJumped ?? false, steer: b.steer ?? 0, driving: b.driving ?? false, truck: b.truck ?? false, riding: b.riding ?? 0, milking: b.milking ?? 0, drinking: b.drinking ?? false,
  };
}

function copyPublic(p: NetPlayer): NetPlayer {
  return { name: p.name, colorIndex: p.colorIndex, connected: p.connected, role: p.role, alive: p.alive, ready: p.ready, spawnSeq: p.spawnSeq, publicStatus: p.publicStatus, hunts: p.hunts, pick: p.pick ?? "", mic: p.mic ?? "off", lineup: p.lineup ?? false };
}

export function seenPlayer(p: NetPlayer, b: NetBody, team: NetTeam | undefined): SeenPlayer {
  return { ...copyPublic(p), ...copyBody(b), status: team?.status ?? coarseStatus(p) };
}

/** Best status we know without team details (the hunter's view of a survivor). */
export function coarseStatus(p: NetPlayer): string {
  return p.publicStatus === "in_play" ? "active" : p.publicStatus;
}

export function makeMe(p: NetPlayer, team: NetTeam | undefined, body: NetBody | undefined): Me {
  return {
    ...copyPublic(p),
    health: team?.health ?? 100, status: team?.status ?? "none", captures: team?.captures ?? 0, action: team?.action ?? "",
    actionProgress: team?.actionProgress ?? 0, protectedUntil: team?.protectedUntil ?? 0, abilityReadyTick: team?.abilityReadyTick ?? 0,
    decoysLeft: team?.decoysLeft ?? 0, propHealth: team?.propHealth ?? 0, carrying: team?.carrying ?? false, tractorUsed: team?.tractorUsed ?? false, tractorFuel: team?.tractorFuel ?? 0, milkHealth: team?.milkHealth ?? 0, milked: team?.milked ?? false, milkProgress: team?.milkProgress ?? 0, downedTick: team?.downedTick ?? 0, recoverTick: team?.recoverTick ?? 0, scanTick: body?.scanTick ?? 0, prop: body?.prop ?? NO_PROP,
  };
}

/** An entity (copy or decoy) in the shape remote-player interpolation takes. */
export function entityAsPlayer(e: NetEntity, prop: number): SeenPlayer {
  return {
    name: "", colorIndex: 0, connected: true, role: "survivor", alive: true, ready: false, spawnSeq: 0, publicStatus: "in_play", hunts: 0, pick: "", mic: "off", lineup: false,
    x: e.x, y: e.y, z: e.z, vx: 0, vy: 0, vz: 0, grounded: true, heading: e.heading, tiltX: e.tiltX, tiltZ: e.tiltZ, tiltVX: 0, tiltVZ: 0,
    skillCd: 0, skillTicks: 0, stun: 0, stamina: STAMINA.full, winded: false, pose: 0, poseTicks: 0, yaw: e.heading, pitch: 0, sprinting: false, ack: 0, prop, scanTick: 0, flags: e.flags ?? 0, status: "active", rollHeld: false, jumpHeld: false, airJumped: false, steer: 0,
  };
}
