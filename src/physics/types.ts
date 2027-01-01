export interface MotorInputs {
  vSupply: number;   // V
  duty: number;      // 0..1
  loadTorque: number;// N·m (opposes motion, never drives)
  lockedRotor: boolean;
}

export interface MotorState {
  i: number;         // A (q-axis equivalent)
  omega: number;     // rad/s
  theta: number;     // rad (not wrapped)
  tWinding: number;  // °C
  tHousing: number;  // °C
  tripped: boolean;
}

/** Model parameters; defaults are the blueprint section 4 values. */
export interface ModelParams {
  R0: number;
  L: number;
  K: number;
  J: number;
  B: number;
  alpha: number;
  Tamb: number;
  Rwh: number;
  Rha: number;
  Cw: number;
  Ch: number;
  kh: number;
  Ttrip: number;
  polePairs: number;
}

export interface MotorDerivatives {
  i: number;
  omega: number;
  theta: number;
  tWinding: number;
  tHousing: number;
}

export interface MotorOutputs {
  ia: number;
  ib: number;
  ic: number;
  /** Currents in the six coils at k·60°: A, B, C, A, B, C. */
  coilCurrents: [number, number, number, number, number, number];
  torque: number;        // N·m, K·i
  f2Re: number;
  f2Im: number;
  /** Stator field angle from ia, ib, ic; null when |i| < 0.05 A. */
  mmfAngle: number | null;
  resistance: number;    // Ω
  copperLoss: number;    // W, (R/2)·(ia² + ib² + ic²)
  backEmf: number;       // V
}

export const ZERO_STATE: MotorState = {
  i: 0,
  omega: 0,
  theta: 0,
  tWinding: 25,
  tHousing: 25,
  tripped: false,
};
