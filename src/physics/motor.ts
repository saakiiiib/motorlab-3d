import { MOTOR, DT } from './constants';
import type { MotorInputs, MotorState } from './types';

function resistance(tWinding: number): number {
  return MOTOR.R0 * (1 + MOTOR.alpha * (tWinding - MOTOR.Tamb));
}

function derivatives(state: MotorState, inputs: MotorInputs): Omit<MotorState, 'tripped' | 'theta'> & { dTheta: number } {
  if (state.tripped) {
    return { i: 0, omega: 0, dTheta: 0, tWinding: 0, tHousing: 0 };
  }

  const Veff = inputs.duty * inputs.vSupply;
  const R = resistance(state.tWinding);
  const omega = inputs.lockedRotor ? 0 : state.omega;

  // Electrical
  const di = (Veff - R * state.i - MOTOR.K * omega) / MOTOR.L;

  // Mechanical
  const tauLoad = Math.sign(omega) * Math.min(Math.abs(inputs.loadTorque), Math.abs(MOTOR.K * state.i));
  const domega = inputs.lockedRotor
    ? 0
    : (MOTOR.K * state.i - MOTOR.B * omega - tauLoad) / MOTOR.J;

  // Thermal (two-node)
  const i2R = state.i * state.i * R;
  const mechLoss = MOTOR.kh * MOTOR.B * omega * omega;
  const dTw = (i2R - (state.tWinding - state.tHousing) / MOTOR.Rwh) / MOTOR.Cw;
  const dTh = ((state.tWinding - state.tHousing) / MOTOR.Rwh + mechLoss - (state.tHousing - MOTOR.Tamb) / MOTOR.Rha) / MOTOR.Ch;

  return { i: di, omega: domega, dTheta: omega, tWinding: dTw, tHousing: dTh };
}

function rk4Step(state: MotorState, inputs: MotorInputs, dt: number): MotorState {
  if (state.tripped) return { ...state, i: 0, omega: 0 };

  const k1 = derivatives(state, inputs);
  const s2: MotorState = {
    ...state,
    i: state.i + k1.i * dt / 2,
    omega: state.omega + k1.omega * dt / 2,
    theta: state.theta + k1.dTheta * dt / 2,
    tWinding: state.tWinding + k1.tWinding * dt / 2,
    tHousing: state.tHousing + k1.tHousing * dt / 2,
  };
  const k2 = derivatives(s2, inputs);

  const s3: MotorState = {
    ...state,
    i: state.i + k2.i * dt / 2,
    omega: state.omega + k2.omega * dt / 2,
    theta: state.theta + k2.dTheta * dt / 2,
    tWinding: state.tWinding + k2.tWinding * dt / 2,
    tHousing: state.tHousing + k2.tHousing * dt / 2,
  };
  const k3 = derivatives(s3, inputs);

  const s4: MotorState = {
    ...state,
    i: state.i + k3.i * dt,
    omega: state.omega + k3.omega * dt,
    theta: state.theta + k3.dTheta * dt,
    tWinding: state.tWinding + k3.tWinding * dt,
    tHousing: state.tHousing + k3.tHousing * dt,
  };
  const k4 = derivatives(s4, inputs);

  const next: MotorState = {
    i: state.i + (k1.i + 2 * k2.i + 2 * k3.i + k4.i) * dt / 6,
    omega: state.omega + (k1.omega + 2 * k2.omega + 2 * k3.omega + k4.omega) * dt / 6,
    theta: state.theta + (k1.dTheta + 2 * k2.dTheta + 2 * k3.dTheta + k4.dTheta) * dt / 6,
    tWinding: state.tWinding + (k1.tWinding + 2 * k2.tWinding + 2 * k3.tWinding + k4.tWinding) * dt / 6,
    tHousing: state.tHousing + (k1.tHousing + 2 * k2.tHousing + 2 * k3.tHousing + k4.tHousing) * dt / 6,
    tripped: false,
  };

  if (inputs.lockedRotor) next.omega = 0;
  if (next.tWinding >= MOTOR.Ttrip) {
    next.tripped = true;
    next.i = 0;
  }

  return next;
}

export function stepMotor(state: MotorState, inputs: MotorInputs, dt = DT): MotorState {
  return rk4Step(state, inputs, dt);
}

export function resetTrip(state: MotorState): MotorState {
  return { ...state, tripped: false };
}
