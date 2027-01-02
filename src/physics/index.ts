export { MOTOR, DT } from './constants';
export type { ModelParams, MotorDerivatives, MotorInputs, MotorOutputs, MotorState } from './types';
export { ZERO_STATE } from './types';
export {
  DEFAULT_PARAMS,
  computeOutputs,
  derivatives,
  loadDirection,
  resetTrip,
  resistance,
  solveSteadyState,
  stepMotor,
} from './motor';
export type { SteadyStateResult } from './motor';
export { MAX_FRAME_TIME, advanceFrame, createClock, interpolatedTheta } from './frame';
export type { FrameClock } from './frame';
export {
  ALIASING_THRESHOLD_RAD,
  DEFAULT_INPUTS,
  DEFAULT_PRESET_ID,
  SPEED_PRESETS,
  STALL_DEMO_INPUTS,
  getSpeedPreset,
  isAliased,
} from './presets';
export type { SpeedPreset, SpeedPresetId } from './presets';
export {
  ARROW_CURRENT_THRESHOLD_A,
  computeFieldArrows,
  computeOperatingPoint,
  computeVoltageBudget,
  sampleFeaPhaseBemf,
  type FeaBemfData,
  type FieldArrowsSpec,
  type OperatingPoint,
  type RadialFieldArrow,
  type VoltageBudget,
} from './fieldVisuals';
