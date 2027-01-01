import { MOTOR, DT } from './constants';
import type { ModelParams, MotorDerivatives, MotorInputs, MotorOutputs, MotorState } from './types';

/** Default model parameters (blueprint section 4). Tests may override B or alpha ("B = 0", "α = 0"). */
export const DEFAULT_PARAMS: ModelParams = Object.freeze({
  R0: MOTOR.R0,
  L: MOTOR.L,
  K: MOTOR.K,
  J: MOTOR.J,
  B: MOTOR.B,
  alpha: MOTOR.alpha,
  Tamb: MOTOR.Tamb,
  Rwh: MOTOR.Rwh,
  Rha: MOTOR.Rha,
  Cw: MOTOR.Cw,
  Ch: MOTOR.Ch,
  kh: MOTOR.kh,
  Ttrip: MOTOR.Ttrip,
  polePairs: MOTOR.polePairs,
});

export function resistance(tWinding: number, p: ModelParams = DEFAULT_PARAMS): number {
  return p.R0 * (1 + p.alpha * (tWinding - p.Tamb));
}

/**
 * Load direction d, chosen once per step before RK4 (blueprint 3.2).
 * d = 0 means either "held" (load holds the rotor) or "free" (no load, no torque).
 */
export function loadDirection(omega: number, i: number, loadTorque: number, K: number = MOTOR.K): number {
  if (omega !== 0) return Math.sign(omega);
  const tau = K * i;
  if (Math.abs(tau) > loadTorque) return Math.sign(tau);
  return 0;
}

/** True when the load holds the rotor at rest: ω = 0, |K·i| ≤ τL and τL > 0. */
function rotorHeld(omega: number, i: number, loadTorque: number, K: number): boolean {
  return omega === 0 && loadTorque > 0 && Math.abs(K * i) <= loadTorque;
}

/**
 * Time derivatives. `d` is the load direction fixed for the whole step.
 * While tripped the stator is open circuit: i = 0 and di/dt = 0, but the rotor
 * still coasts (friction and load) and the motor still exchanges heat.
 */
export function derivatives(
  s: MotorState,
  inputs: MotorInputs,
  d: number,
  p: ModelParams = DEFAULT_PARAMS,
): MotorDerivatives {
  const locked = inputs.lockedRotor;
  const omega = locked ? 0 : s.omega;
  const i = s.tripped ? 0 : s.i;
  const Veff = inputs.duty * inputs.vSupply;
  const R = resistance(s.tWinding, p);

  const di = s.tripped ? 0 : (Veff - R * i - p.K * omega) / p.L;

  let domega: number;
  if (locked || rotorHeld(omega, i, inputs.loadTorque, p.K)) {
    domega = 0;
  } else {
    const tauFriction = d * inputs.loadTorque;
    domega = (p.K * i - p.B * omega - tauFriction) / p.J;
  }
  const dTheta = omega;

  const flow = (s.tWinding - s.tHousing) / p.Rwh;
  const dTw = (i * i * R - flow) / p.Cw;
  const dTh = (flow + p.kh * p.B * omega * omega - (s.tHousing - p.Tamb) / p.Rha) / p.Ch;

  return { i: di, omega: domega, theta: dTheta, tWinding: dTw, tHousing: dTh };
}

function advance(s: MotorState, k: MotorDerivatives, h: number): MotorState {
  return {
    i: s.i + k.i * h,
    omega: s.omega + k.omega * h,
    theta: s.theta + k.theta * h,
    tWinding: s.tWinding + k.tWinding * h,
    tHousing: s.tHousing + k.tHousing * h,
    tripped: s.tripped,
  };
}

/** One fixed RK4 step (default dt = 50 µs). Returns a new state. */
export function stepMotor(
  state: MotorState,
  inputs: MotorInputs,
  dt: number = DT,
  p: ModelParams = DEFAULT_PARAMS,
): MotorState {
  // Locked rotor forces ω = 0 and holds θ.
  const s0: MotorState = inputs.lockedRotor && state.omega !== 0 ? { ...state, omega: 0 } : state;
  const i0 = s0.tripped ? 0 : s0.i;

  // Load direction chosen once per step, held constant through all four stages.
  const d = s0.omega !== 0 || !inputs.lockedRotor
    ? loadDirection(s0.omega, i0, inputs.loadTorque, p.K)
    : loadDirection(0, i0, inputs.loadTorque, p.K);

  const k1 = derivatives(s0, inputs, d, p);
  const k2 = derivatives(advance(s0, k1, dt / 2), inputs, d, p);
  const k3 = derivatives(advance(s0, k2, dt / 2), inputs, d, p);
  const k4 = derivatives(advance(s0, k3, dt), inputs, d, p);

  const w = dt / 6;
  const next: MotorState = {
    i: s0.i + w * (k1.i + 2 * k2.i + 2 * k3.i + k4.i),
    omega: s0.omega + w * (k1.omega + 2 * k2.omega + 2 * k3.omega + k4.omega),
    theta: s0.theta + w * (k1.theta + 2 * k2.theta + 2 * k3.theta + k4.theta),
    tWinding: s0.tWinding + w * (k1.tWinding + 2 * k2.tWinding + 2 * k3.tWinding + k4.tWinding),
    tHousing: s0.tHousing + w * (k1.tHousing + 2 * k2.tHousing + 2 * k3.tHousing + k4.tHousing),
    tripped: s0.tripped,
  };

  if (inputs.lockedRotor) {
    next.omega = 0;
    next.theta = s0.theta;
  } else if (inputs.loadTorque > 0 && next.omega * d < 0) {
    // Load never drives the rotor: it can stop it, not reverse it.
    next.omega = 0;
  }
  if (s0.tripped) next.i = 0;

  // Thermal trip after the step: latched open circuit.
  if (!next.tripped && next.tWinding >= p.Ttrip) {
    next.tripped = true;
    next.i = 0;
  }
  return next;
}

/** Manual reset: the only way to clear the trip latch. */
export function resetTrip(state: MotorState): MotorState {
  return { ...state, tripped: false };
}

const SQRT3 = Math.sqrt(3);

/** Derived outputs (phase currents, torque, stator field) from a state. */
export function computeOutputs(s: MotorState, p: ModelParams = DEFAULT_PARAMS): MotorOutputs {
  const i = s.tripped ? 0 : s.i;
  const thetaE = p.polePairs * s.theta;
  const alphaE = thetaE + Math.PI / 2;
  const k = 2 / SQRT3;
  const ia = k * i * Math.cos(alphaE);
  const ib = k * i * Math.cos(alphaE - (2 * Math.PI) / 3);
  const ic = k * i * Math.cos(alphaE - (4 * Math.PI) / 3);
  const coilCurrents: [number, number, number, number, number, number] = [ia, ib, ic, ia, ib, ic];

  // F2 = Σ ik · exp(j·2·φk), φk = k·60°, computed from the phase currents.
  let f2Re = 0;
  let f2Im = 0;
  for (let c = 0; c < 6; c++) {
    const twoPhi = 2 * c * (Math.PI / 3);
    f2Re += coilCurrents[c] * Math.cos(twoPhi);
    f2Im += coilCurrents[c] * Math.sin(twoPhi);
  }
  const mmfAngle = Math.abs(i) < 0.05 ? null : Math.atan2(f2Im, f2Re) / 2;

  const R = resistance(s.tWinding, p);
  return {
    ia,
    ib,
    ic,
    coilCurrents,
    torque: p.K * i,
    f2Re,
    f2Im,
    mmfAngle,
    resistance: R,
    copperLoss: (R / 2) * (ia * ia + ib * ib + ic * ic),
    backEmf: p.K * s.omega,
  };
}

export interface SteadyStateResult {
  state: MotorState;
  dTWinding: number;
  dTHousing: number;
}

/**
 * Thermal steady state at a fixed current and speed (blueprint test 9).
 * Solves Cw·dTw/dt = 0 and Ch·dTh/dt = 0 analytically, then evaluates the
 * model's own derivatives at the solution.
 */
export function solveSteadyState(
  current: number,
  rpm: number,
  p: ModelParams = DEFAULT_PARAMS,
): SteadyStateResult {
  const omega = (rpm * 2 * Math.PI) / 60;
  const i2 = current * current;
  const mech = p.kh * p.B * omega * omega;
  // Tw − Tamb = (Rwh + Rha)·i²·R0·(1 + α·(Tw − Tamb)) + Rha·kh·B·ω²
  const x =
    ((p.Rwh + p.Rha) * i2 * p.R0 + p.Rha * mech) /
    (1 - (p.Rwh + p.Rha) * i2 * p.R0 * p.alpha);
  const tWinding = p.Tamb + x;
  const tHousing = tWinding - p.Rwh * i2 * resistance(tWinding, p);
  const state: MotorState = { i: current, omega, theta: 0, tWinding, tHousing, tripped: false };
  const inputs: MotorInputs = { vSupply: 0, duty: 0, loadTorque: 0, lockedRotor: false };
  const dd = derivatives(state, inputs, Math.sign(omega), p);
  return { state, dTWinding: dd.tWinding, dTHousing: dd.tHousing };
}
