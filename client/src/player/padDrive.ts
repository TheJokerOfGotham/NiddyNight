import { DRIVE_STEPS, clamp, type DriveInput } from "@niddynight/shared";

const TRIGGER_DEADZONE = 0.08;
const STEER_DEADZONE = 0.15;
/** The stick drives too (pads without usable triggers), but only pushed well up or down, so steering never adds throttle. */
const STICK_THROTTLE_DEADZONE = 0.5;
/** Above 1: finer steering near the middle of the stick. */
const STEER_CURVE = 1.5;

/** 0 inside the deadzone, then 0..1 over the rest of the travel (keeps the sign). */
function past(v: number, deadzone: number): number {
  return Math.sign(v) * clamp((Math.abs(v) - deadzone) / (1 - deadzone), 0, 1);
}

/**
 * Driving the tractor with a controller: gas and brake pedals (triggers by default, 0..1)
 * and the left stick (x right, y down, -1..1). Null when nothing is touched, so the
 * keyboard can drive.
 */
export function padDrive(gas: number, brake: number, stickX: number, stickY: number): DriveInput | null {
  const pedals = past(gas, TRIGGER_DEADZONE) - past(brake, TRIGGER_DEADZONE);
  const pedalDown = gas > TRIGGER_DEADZONE || brake > TRIGGER_DEADZONE;
  const throttle = pedalDown ? pedals : -past(stickY, STICK_THROTTLE_DEADZONE);
  const x = past(stickX, STEER_DEADZONE);
  const steer = -Math.sign(x) * Math.abs(x) ** STEER_CURVE;
  if (!pedalDown && throttle === 0 && steer === 0) return null;
  // `+ 0`: no -0 on the wire.
  return { throttle: Math.round(throttle * DRIVE_STEPS) + 0, steer: Math.round(steer * DRIVE_STEPS) + 0 };
}
