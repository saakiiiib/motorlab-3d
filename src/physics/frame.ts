import { DT } from './constants';
import { stepMotor } from './motor';
import type { ModelParams, MotorInputs, MotorState } from './types';

/** Real frame time is clamped to this before timeScale is applied (blueprint section 5). */
export const MAX_FRAME_TIME = 0.05;

export interface FrameClock {
  state: MotorState;
  /** Unsimulated time carried to the next frame, in seconds (< dt). */
  accumulator: number;
  /** Total simulated time, in seconds. */
  simTime: number;
  /** Previous state, for render interpolation of θ. */
  previous: MotorState;
}

export function createClock(state: MotorState): FrameClock {
  return { state, accumulator: 0, simTime: 0, previous: state };
}

/**
 * Advance the simulation by one rendered frame: clamp real frame time to 50 ms,
 * multiply by timeScale, add to the accumulator, run whole fixed steps, keep the remainder.
 * Returns a new clock.
 */
export function advanceFrame(
  clock: FrameClock,
  inputs: MotorInputs,
  frameTime: number,
  timeScale: number,
  params?: ModelParams,
): FrameClock {
  const clamped = Math.min(Math.max(frameTime, 0), MAX_FRAME_TIME);
  let accumulator = clock.accumulator + clamped * timeScale;
  let state = clock.state;
  let previous = clock.previous;
  let steps = 0;
  // Guard against floating-point shortfall (e.g. 0.05 / 5e-5 = 999.999).
  while (accumulator >= DT * (1 - 1e-9)) {
    previous = state;
    state = params ? stepMotor(state, inputs, DT, params) : stepMotor(state, inputs, DT);
    accumulator -= DT;
    steps++;
  }
  if (accumulator < 0) accumulator = 0;
  return { state, accumulator, simTime: clock.simTime + steps * DT, previous };
}

/** Render angle θ interpolated between the last two physics states (blueprint section 5). */
export function interpolatedTheta(clock: FrameClock): number {
  const alpha = Math.min(Math.max(clock.accumulator / DT, 0), 1);
  return clock.previous.theta + (clock.state.theta - clock.previous.theta) * alpha;
}
