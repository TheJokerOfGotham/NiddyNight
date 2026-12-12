/** Bit flags for held buttons in one input frame. */
export const Button = {
  Forward: 1 << 0,
  Back: 1 << 1,
  Left: 1 << 2,
  Right: 1 << 3,
  Jump: 1 << 4,
  Sprint: 1 << 5,
} as const;

export const ALL_BUTTONS_MASK =
  Button.Forward | Button.Back | Button.Left | Button.Right | Button.Jump | Button.Sprint;

/** One fixed-timestep worth of player intent. */
export interface MoveInput {
  buttons: number;
  /** Radians, rotation about +Y. 0 faces -Z (Three.js camera convention). */
  yaw: number;
  /** Radians, clamped to +/- MOVEMENT.pitchLimit. */
  pitch: number;
}

/** The physical state the movement step reads and writes. Position is the capsule centre. */
export interface MoveState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
}

/**
 * Read-only view of a networked player, matching the server's PlayerState schema.
 * The client decodes state via reflection, so it types it through this interface
 * instead of importing the server schema class.
 */
export interface NetPlayer extends MoveState {
  name: string;
  colorIndex: number;
  yaw: number;
  pitch: number;
  sprinting: boolean;
  /** False while the player is in the reconnection grace window. */
  connected: boolean;
  /** Highest input sequence number the server has simulated for this player. */
  ack: number;
}

export interface NetRoomState {
  /** Server simulation tick; used by clients as the interpolation timeline. */
  tick: number;
  players: {
    get(sessionId: string): NetPlayer | undefined;
    forEach(cb: (player: NetPlayer, sessionId: string) => void): void;
    readonly size: number;
  };
}

export function createMoveState(x = 0, y = 0, z = 0): MoveState {
  return { x, y, z, vx: 0, vy: 0, vz: 0, grounded: false };
}

export function copyMoveState(from: MoveState, to: MoveState): MoveState {
  to.x = from.x;
  to.y = from.y;
  to.z = from.z;
  to.vx = from.vx;
  to.vy = from.vy;
  to.vz = from.vz;
  to.grounded = from.grounded;
  return to;
}
