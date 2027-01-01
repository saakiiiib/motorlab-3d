/**
 * Maxon EC-4pole 30 200 W 24 V (#305013) parameters from datasheet + blueprint.
 * All values SI units.
 */
export const MOTOR = Object.freeze({
  R0: 0.102,          // Ω at Tamb
  L: 1.63e-5,         // H
  K: 0.01370,         // N·m/A (torque constant) / V/(rad/s) (back-EMF)
  J: 3.33e-6,         // kg·m²
  B: 5.664e-6,        // N·m·s/rad viscous friction
  alpha: 0.00393,     // 1/°C copper temperature coefficient
  Tamb: 25,           // °C
  Rwh: 0.209,         // K/W winding-to-housing
  Rha: 7.4,           // K/W housing-to-ambient
  Cw: 10.10,          // J/K winding thermal capacity
  Ch: 159.5,          // J/K housing thermal capacity
  kh: 0.5,            // fitted mechanical loss coefficient
  Ttrip: 155,         // °C winding trip temperature
  polePairs: 2,
} as const);

export const DT = 50e-6; // 50 µs fixed step
