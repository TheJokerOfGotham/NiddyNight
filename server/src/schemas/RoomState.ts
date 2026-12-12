import { schema, t, type SchemaType } from "@colyseus/schema";

/**
 * Networked per-player state. Field names mirror the shared `NetPlayer` interface,
 * which is how the client types the reflected (schema-less) state it decodes.
 *
 * Positions/velocities are float32 on the wire; the shared movement step quantises
 * to float32 too, so the client's reconciliation baseline is bit-identical.
 */
export const PlayerState = schema(
  {
    name: t.string().default(""),
    colorIndex: t.uint8().default(0),
    x: t.float32().default(0),
    y: t.float32().default(0),
    z: t.float32().default(0),
    vx: t.float32().default(0),
    vy: t.float32().default(0),
    vz: t.float32().default(0),
    yaw: t.float32().default(0),
    pitch: t.float32().default(0),
    grounded: t.boolean().default(false),
    sprinting: t.boolean().default(false),
    connected: t.boolean().default(true),
    ack: t.uint32().default(0),
  },
  "PlayerState",
);
export type PlayerState = SchemaType<typeof PlayerState>;

export const NiddyRoomState = schema(
  {
    tick: t.uint32().default(0),
    players: t.map(PlayerState),
  },
  "NiddyRoomState",
);
export type NiddyRoomState = SchemaType<typeof NiddyRoomState>;
