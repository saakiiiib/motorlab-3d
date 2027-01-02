import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  ZERO_STATE,
  computeFieldArrows,
  computeOperatingPoint,
  computeOutputs,
  computeVoltageBudget,
  sampleFeaPhaseBemf,
  type MotorInputs,
} from '../src/physics';

const NOMINAL_INPUTS: MotorInputs = {
  vSupply: 24,
  duty: 1,
  loadTorque: 0,
  lockedRotor: false,
};

function wrapPi(a: number): number {
  let x = ((a % Math.PI) + Math.PI) % Math.PI;
  if (x > Math.PI / 2) x -= Math.PI;
  return x;
}

describe('Phase 5 pure field visuals & explainers', () => {
  it('hides field arrows when |i| < 0.05 A', () => {
    const outZero = computeOutputs({ ...ZERO_STATE, i: 0 });
    expect(computeFieldArrows(outZero.ia, outZero.ib, outZero.ic)).toBeNull();

    const outTiny = computeOutputs({ ...ZERO_STATE, i: 0.049, theta: 0.7 });
    expect(computeFieldArrows(outTiny.ia, outTiny.ib, outTiny.ic)).toBeNull();
  });

  it('places 4 arrows at θ + π/4 (outward) for positive current and flips to θ + 3π/4 for negative (braking) current', () => {
    for (const theta of [0, 0.35, 1.1, 2.4]) {
      const outPos = computeOutputs({ ...ZERO_STATE, i: 15, theta });
      const specPos = computeFieldArrows(outPos.ia, outPos.ib, outPos.ic);
      expect(specPos).not.toBeNull();
      expect(wrapPi(specPos!.mmfAngle - (theta + Math.PI / 4))).toBeCloseTo(0, 9);
      expect(specPos!.arrows[0].direction).toBe('outward');
      expect(specPos!.arrows[1].direction).toBe('inward');
      expect(specPos!.arrows[2].direction).toBe('outward');
      expect(specPos!.arrows[3].direction).toBe('inward');

      const outNeg = computeOutputs({ ...ZERO_STATE, i: -15, theta });
      const specNeg = computeFieldArrows(outNeg.ia, outNeg.ib, outNeg.ic);
      expect(specNeg).not.toBeNull();
      expect(wrapPi(specNeg!.mmfAngle - (theta + (3 * Math.PI) / 4))).toBeCloseTo(0, 9);
      // Braking flips outward <-> inward by 90° mechanical (π/2)
      expect(Math.abs(wrapPi(specNeg!.mmfAngle - specPos!.mmfAngle))).toBeCloseTo(Math.PI / 2, 9);
    }
  });

  it('voltage budget sums exactly to V_eff when not tripped and marks open-circuit when tripped', () => {
    const running = { ...ZERO_STATE, i: 42.5, omega: 1200, tWinding: 65, tripped: false };
    const b = computeVoltageBudget(running, NOMINAL_INPUTS, DEFAULT_PARAMS);
    expect(b.openCircuit).toBe(false);
    expect(b.vRes + b.vBackEmf + b.vInd).toBeCloseTo(b.vEff, 9);
    expect(b.vRes).toBeGreaterThan(0);
    expect(b.vBackEmf).toBeCloseTo(DEFAULT_PARAMS.K * 1200, 9);

    const tripped = { ...running, i: 0, tripped: true };
    const bt = computeVoltageBudget(tripped, NOMINAL_INPUTS, DEFAULT_PARAMS);
    expect(bt.openCircuit).toBe(true);
    expect(bt.vRes).toBe(0);
    expect(bt.vInd).toBe(0);
    expect(bt.vBackEmf).toBeCloseTo(DEFAULT_PARAMS.K * 1200, 9);
  });

  it('maps stall (ω=0, i=V/R0) to (0, 1) and no-load to (~1, ~0) on the torque-speed curve', () => {
    const iStall = 24 / DEFAULT_PARAMS.R0;
    const stallPt = computeOperatingPoint({ ...ZERO_STATE, i: iStall, omega: 0 }, NOMINAL_INPUTS);
    expect(stallPt.rpm).toBe(0);
    expect(stallPt.torqueNm).toBeCloseTo(3.2235, 3);
    expect(stallPt.xNorm).toBeCloseTo(0, 6);
    expect(stallPt.yNorm).toBeCloseTo(1, 6);

    const omegaNL = (DEFAULT_PARAMS.K * 24) / (DEFAULT_PARAMS.K ** 2 + DEFAULT_PARAMS.R0 * DEFAULT_PARAMS.B);
    const nlPt = computeOperatingPoint({ ...ZERO_STATE, i: 0.72, omega: omegaNL }, NOMINAL_INPUTS);
    expect(nlPt.xNorm).toBeCloseTo(1, 4);
    expect(nlPt.yNorm).toBeLessThan(0.01);
  });

  it('interpolates per-phase back-EMF periodically over 180° mech', () => {
    const [a0, b0, c0] = sampleFeaPhaseBemf(null, 0, 1000);
    const [a180, b180, c180] = sampleFeaPhaseBemf(null, Math.PI, 1000);
    expect(a0).toBeCloseTo(a180, 9);
    expect(b0).toBeCloseTo(b180, 9);
    expect(c0).toBeCloseTo(c180, 9);
    expect(a0 + b0 + c0).toBeCloseTo(0, 9);
  });
});
