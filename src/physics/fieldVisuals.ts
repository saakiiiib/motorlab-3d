import { DEFAULT_PARAMS, resistance } from './motor';
import type { ModelParams, MotorInputs, MotorState } from './types';

export const ARROW_CURRENT_THRESHOLD_A = 0.05;

export interface RadialFieldArrow {
  /** Mechanical angle in radians (CCW from +X). */
  angleRad: number;
  /** Outward at mmfAngle and +180°; inward at +90° and +270°. */
  direction: 'outward' | 'inward';
}

export interface FieldArrowsSpec {
  /** Stator 4-pole MMF angle in radians, computed from ia, ib, ic only. */
  mmfAngle: number;
  /** Equivalent q-axis current magnitude |i| = |F2| / (2√3) in amps. */
  currentMagA: number;
  /** Normalized visual strength in [0.25, 1] saturating at 30 A. */
  strength: number;
  /** Four 4-pole radial arrows (2 outward, 2 inward). */
  arrows: [RadialFieldArrow, RadialFieldArrow, RadialFieldArrow, RadialFieldArrow];
}

export interface VoltageBudget {
  vEff: number;
  vRes: number;
  vBackEmf: number;
  vInd: number;
  /** True when thermal trip has opened the stator circuit. */
  openCircuit: boolean;
}

export interface OperatingPoint {
  rpm: number;
  torqueNm: number;
  stallTorqueNm: number;
  noLoadRpm: number;
  /** Normalized speed x in [0, 1.2] relative to no-load speed. */
  xNorm: number;
  /** Normalized torque y in [-0.6, 1.2] relative to stall torque. */
  yNorm: number;
}

export interface FeaBemfData {
  theta_mech_deg: number[];
  scale_V_per_rads: number;
  A: number[];
  B: number[];
  C: number[];
}

const TWO_SQRT3 = 2 * Math.sqrt(3);
const COIL_ANGLES = [0, Math.PI / 3, (2 * Math.PI) / 3, Math.PI, (4 * Math.PI) / 3, (5 * Math.PI) / 3] as const;

/**
 * Compute the 4 stator field arrows strictly from phase currents (ia, ib, ic),
 * matching blueprint section 3.5:
 *   F2 = Σ ik · e^(j·2·φk),  mmfAngle = arg(F2) / 2
 * Returns null when |i| < 0.05 A so arrows are hidden.
 */
export function computeFieldArrows(ia: number, ib: number, ic: number): FieldArrowsSpec | null {
  const currents = [ia, ib, ic, ia, ib, ic];
  let f2Re = 0;
  let f2Im = 0;
  for (let k = 0; k < 6; k++) {
    const a2 = 2 * COIL_ANGLES[k];
    f2Re += currents[k] * Math.cos(a2);
    f2Im += currents[k] * Math.sin(a2);
  }
  const f2Mag = Math.hypot(f2Re, f2Im);
  const currentMagA = f2Mag / TWO_SQRT3;
  if (currentMagA < ARROW_CURRENT_THRESHOLD_A) {
    return null;
  }

  const mmfAngle = Math.atan2(f2Im, f2Re) / 2;
  const strength = Math.min(1, Math.max(0.25, currentMagA / 30));

  return {
    mmfAngle,
    currentMagA,
    strength,
    arrows: [
      { angleRad: mmfAngle, direction: 'outward' },
      { angleRad: mmfAngle + Math.PI / 2, direction: 'inward' },
      { angleRad: mmfAngle + Math.PI, direction: 'outward' },
      { angleRad: mmfAngle + (3 * Math.PI) / 2, direction: 'inward' },
    ],
  };
}

/**
 * Instantaneous electrical voltage budget: V_eff = i·R + K·ω + L·di/dt.
 * When not tripped, vRes + vBackEmf + vInd === vEff exactly.
 */
export function computeVoltageBudget(
  state: MotorState,
  inputs: MotorInputs,
  p: ModelParams = DEFAULT_PARAMS,
): VoltageBudget {
  const vEff = inputs.duty * inputs.vSupply;
  const omega = inputs.lockedRotor ? 0 : state.omega;
  const vBackEmf = p.K * omega;
  if (state.tripped) {
    return { vEff, vRes: 0, vBackEmf, vInd: 0, openCircuit: true };
  }
  const R = resistance(state.tWinding, p);
  const vRes = state.i * R;
  const vInd = vEff - vRes - vBackEmf;
  return { vEff, vRes, vBackEmf, vInd, openCircuit: false };
}

/**
 * Map live motor state onto the linear torque-speed line for the active supply voltage
 * (from stall torque K·V/R at ω=0 to damped no-load speed at τ=0).
 */
export function computeOperatingPoint(
  state: MotorState,
  inputs: MotorInputs,
  p: ModelParams = DEFAULT_PARAMS,
): OperatingPoint {
  const vRef = Math.max(inputs.vSupply, 1e-6);
  const vEff = inputs.duty * inputs.vSupply;
  const R = resistance(state.tWinding, p);
  const omega = inputs.lockedRotor ? 0 : state.omega;
  const i = state.tripped ? 0 : state.i;
  const torqueNm = p.K * i;
  const rpm = (omega * 30) / Math.PI;

  // Reference curve at nominal/active supply voltage (use vRef if duty==0 so braking dot stays on scale)
  const vCurve = vEff > 0.1 ? vEff : vRef;
  const stallTorqueNm = (p.K * vCurve) / R;
  const noLoadOmega = (p.K * vCurve) / (p.K * p.K + R * p.B);
  const noLoadRpm = (noLoadOmega * 30) / Math.PI;

  const xNorm = noLoadRpm > 0 ? Math.max(0, Math.min(1.2, rpm / noLoadRpm)) : 0;
  const yNorm = stallTorqueNm > 0 ? Math.max(-0.6, Math.min(1.2, torqueNm / stallTorqueNm)) : 0;

  return { rpm, torqueNm, stallTorqueNm, noLoadRpm, xNorm, yNorm };
}

/**
 * Interpolate per-phase back-EMF [eA, eB, eC] in volts at rotor mechanical angle thetaRad
 * and angular speed omegaRadSec using the slotless FEA waveform shape (or ideal sinusoid fallback).
 */
export function sampleFeaPhaseBemf(
  feaBemf: FeaBemfData | null,
  thetaRad: number,
  omegaRadSec: number,
  K: number = DEFAULT_PARAMS.K,
): [number, number, number] {
  if (!feaBemf || feaBemf.theta_mech_deg.length < 2) {
    // Fallback ideal sinusoidal phase back-EMF matching line-to-line K
    const kPh = K / Math.sqrt(3);
    const te = 2 * thetaRad;
    return [
      -kPh * omegaRadSec * Math.sin(te),
      -kPh * omegaRadSec * Math.sin(te - (2 * Math.PI) / 3),
      -kPh * omegaRadSec * Math.sin(te - (4 * Math.PI) / 3),
    ];
  }

  let deg = ((thetaRad * 180) / Math.PI) % 180;
  if (deg < 0) deg += 180;

  const arr = feaBemf.theta_mech_deg;
  const step = arr[1] - arr[0];
  const idxF = deg / step;
  const i0 = Math.floor(idxF) % (arr.length - 1);
  const i1 = i0 + 1;
  const t = idxF - Math.floor(idxF);
  const scale = feaBemf.scale_V_per_rads * omegaRadSec;

  const interp = (vals: number[]): number => (vals[i0] + (vals[i1] - vals[i0]) * t) * scale;
  return [interp(feaBemf.A), interp(feaBemf.B), interp(feaBemf.C)];
}
