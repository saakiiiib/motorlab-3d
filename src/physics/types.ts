export interface MotorInputs {
  vSupply: number;   // V
  duty: number;      // 0..1
  loadTorque: number;// N·m (opposes motion, never drives)
  lockedRotor: boolean;
}

export interface MotorState {
  i: number;         // A (q-axis equivalent)
  omega: number;     // rad/s
  theta: number;     // rad
  tWinding: number;  // °C
  tHousing: number;  // °C
  tripped: boolean;
}

export const ZERO_STATE: MotorState = {
  i: 0,
  omega: 0,
  theta: 0,
  tWinding: 25,
  tHousing: 25,
  tripped: false,
};
