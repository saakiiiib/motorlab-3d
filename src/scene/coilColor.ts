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

const COPPER_BASE: readonly [number, number, number] = [0.48, 0.18, 0.06];
const POS_TINT: readonly [number, number, number] = [0.76, 0.07, 0.05];
const NEG_TINT: readonly [number, number, number] = [0.05, 0.26, 0.76];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(Math.max(v, lo), hi);
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Map signed coil current (A) and winding temperature (°C) to honest PBR coil colors:
 * - Positive current shifts toward red, negative toward blue (full color at ±30 A).
 * - Winding temperature ramps warm copper-amber -> red emissive from 25 °C to 155 °C.
 */
export function computeCoilVisual(coilCurrentA: number, tWindingC: number): CoilVisual {
  const polarity = clamp(coilCurrentA / COIL_FULL_CURRENT_A, -1, 1);
  const mag = Math.abs(polarity);
  const heat = clamp((tWindingC - 25) / (155 - 25), 0, 1);

  const target = polarity >= 0 ? POS_TINT : NEG_TINT;
  const blend = mag * 0.72;
  const baseRgb: [number, number, number] = [
    lerp(COPPER_BASE[0], target[0], blend),
    lerp(COPPER_BASE[1], target[1], blend),
    lerp(COPPER_BASE[2], target[2], blend),
  ];

  // Signed-current emissive makes commutation clearly legible in slow-mo even at 25 °C.
  const curStrength = mag * 0.48;
  const curR = polarity >= 0 ? 0.92 : 0.05;
  const curG = polarity >= 0 ? 0.06 : 0.30;
  const curB = polarity >= 0 ? 0.04 : 0.96;

  // Thermal copper glow dominates as tWinding climbs toward 155 °C (and remains while cooling after trip).
  const heatStrength = heat > 0.05 ? Math.pow(heat, 1.7) * 2.1 : 0;
  const heatR = 1.0;
  const heatG = Math.max(0.08, 0.44 * (1 - heat * 0.85));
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
    emissiveIntensity: Math.min(totalStrength, 2.4),
  };
}
