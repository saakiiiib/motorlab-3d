import { describe, expect, it } from 'vitest';
import { ZERO_STATE, computeOutputs } from '../src/physics';
import { COIL_FULL_CURRENT_A, computeCoilVisual } from '../src/scene/coilColor';

describe('computeCoilVisual', () => {
  it('returns neutral copper with zero emissive at 0 A and 25 °C', () => {
    const v = computeCoilVisual(0, 25);
    expect(v.polarity).toBe(0);
    expect(v.heat).toBe(0);
    expect(v.emissiveIntensity).toBe(0);
  });

  it('maps positive current toward warm amber and saturates polarity at +30 A', () => {
    const half = computeCoilVisual(COIL_FULL_CURRENT_A / 2, 25);
    const full = computeCoilVisual(COIL_FULL_CURRENT_A, 25);
    const over = computeCoilVisual(150, 25);

    expect(half.polarity).toBeCloseTo(0.5, 6);
    expect(full.polarity).toBe(1);
    expect(over.polarity).toBe(1);
    expect(full.baseRgb[0]).toBeGreaterThan(full.baseRgb[2]);
    expect(full.emissiveRgb[0]).toBeGreaterThan(full.emissiveRgb[2]);
    expect(full.emissiveRgb[1]).toBeGreaterThan(0.35);
  });

  it('maps negative current toward cyan/teal and saturates polarity at -30 A', () => {
    const full = computeCoilVisual(-COIL_FULL_CURRENT_A, 25);
    const over = computeCoilVisual(-150, 25);

    expect(full.polarity).toBe(-1);
    expect(over.polarity).toBe(-1);
    expect(full.baseRgb[2]).toBeGreaterThan(full.baseRgb[0]);
    expect(full.emissiveRgb[2]).toBeGreaterThan(full.emissiveRgb[0]);
    expect(full.emissiveRgb[1]).toBeGreaterThan(0.5);
  });

  it('shows pure thermal glow when tripped (i = 0 A) at 155 °C', () => {
    const hotTripped = computeCoilVisual(0, 155);
    expect(hotTripped.polarity).toBe(0);
    expect(hotTripped.heat).toBe(1);
    expect(hotTripped.emissiveIntensity).toBeGreaterThan(1.5);
    expect(hotTripped.emissiveRgb[0]).toBeGreaterThan(hotTripped.emissiveRgb[2]);
  });

  it('gives identical visuals to opposite coils (A1/A2, B1/B2, C1/C2) from physics outputs', () => {
    const out = computeOutputs({ ...ZERO_STATE, i: 20, theta: 0.4, tWinding: 40 });
    const visuals = out.coilCurrents.map((ic) => computeCoilVisual(ic, 40));
    expect(visuals[0].polarity).toBeCloseTo(visuals[3].polarity, 10);
    expect(visuals[1].polarity).toBeCloseTo(visuals[4].polarity, 10);
    expect(visuals[2].polarity).toBeCloseTo(visuals[5].polarity, 10);
  });
});
