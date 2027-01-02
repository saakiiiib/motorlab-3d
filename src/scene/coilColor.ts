/** Full current-tint saturation threshold from blueprint section 5 (30 A). */
export const COIL_FULL_CURRENT_A = 30;

export interface CoilVisual {
  /** Signed normalized current in [-1, 1], saturating at ±30 A. */
  polarity: number;
  /** Normalized winding heat in [0, 1] from 25 °C to 155 °C. */
  heat: number;
  /** Linear RGB base color for the copper coil material. */
  baseRgb: [number, number, number];
  /** Linear RGB emissive color combining signed current tint and thermal glow. */
  emissiveRgb: [number, number, number];
  /** Emissive intensity for MeshStandardMaterial. */
  emissiveIntensity: number;
}

// Neutral enameled copper base (0 A, 25 °C)
const COPPER_BASE: readonly [number, number, number] = [0.46, 0.21, 0.08];
// Distinct from magnet N/S red/blue: warm amber-orange for +I, crisp cyan-teal for -I
const POS_TINT: readonly [number, number, number] = [0.92, 0.50, 0.05];
const NEG_TINT: readonly [number, number, number] = [0.04, 0.68, 0.74];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Map signed coil current (A) and winding temperature (°C) to honest PBR coil colors:
 * - Positive current shifts toward warm amber/orange, negative toward cyan/teal (full at ±30 A).
 * - Winding temperature ramps incandescent crimson-red emissive from 25 °C to 155 °C so
 *   thermal glow stays clearly distinct from +I amber.
 */
export function computeCoilVisual(coilCurrentA: number, tWindingC: number): CoilVisual {
  const polarity = clamp(coilCurrentA / COIL_FULL_CURRENT_A, -1, 1);
  const mag = Math.abs(polarity);
  const heat = clamp((tWindingC - 25) / (155 - 25), 0, 1);

  const target = polarity >= 0 ? POS_TINT : NEG_TINT;
  const blend = mag * 0.74;
  const baseRgb: [number, number, number] = [
    lerp(COPPER_BASE[0], target[0], blend),
    lerp(COPPER_BASE[1], target[1], blend),
    lerp(COPPER_BASE[2], target[2], blend),
  ];

  // Signed-current emissive makes commutation legible in slow-mo even at 25 °C.
  const curStrength = mag * 0.52;
  const curR = polarity >= 0 ? 1.0 : 0.04;
  const curG = polarity >= 0 ? 0.56 : 0.82;
  const curB = polarity >= 0 ? 0.05 : 0.88;

  // Thermal glow shifts toward deep incandescent crimson-red (distinct from +I amber).
  const heatStrength = heat > 0.05 ? Math.pow(heat, 1.65) * 2.2 : 0;
  const heatR = 1.0;
  const heatG = Math.max(0.05, 0.24 * (1 - heat * 0.8));
  const heatB = 0.02;

  const totalStrength = curStrength + heatStrength;
  if (totalStrength < 1e-4) {
    return {
      polarity,
      heat,
      baseRgb,
      emissiveRgb: [0, 0, 0],
      emissiveIntensity: 0,
    };
  }

  const wCur = curStrength / totalStrength;
  const wHeat = heatStrength / totalStrength;
  const emissiveRgb: [number, number, number] = [
    curR * wCur + heatR * wHeat,
    curG * wCur + heatG * wHeat,
    curB * wCur + heatB * wHeat,
  ];

  return {
    polarity,
    heat,
    baseRgb,
    emissiveRgb,
    emissiveIntensity: Math.min(totalStrength, 2.5),
  };
}
