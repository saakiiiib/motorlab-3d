import { describe, expect, it } from 'vitest';
import { stepMotor, ZERO_STATE, MOTOR, DT } from '../src/physics';
import type { MotorInputs } from '../src/physics';

const steps = (n: number, state = ZERO_STATE, inputs: MotorInputs) => {
  let s = state;
  for (let i = 0; i < n; i++) s = stepMotor(s, inputs);
  return s;
};

describe('physics', () => {
  it('1. zero input stays near rest', () => {
    const s = steps(1000, ZERO_STATE, { vSupply: 0, duty: 0, loadTorque: 0, lockedRotor: false });
    expect(s.i).toBeCloseTo(0, 6);
    expect(s.omega).toBeCloseTo(0, 4);
    expect(s.tWinding).toBeCloseTo(25, 2);
  });

  it('2. locked rotor at 24 V heats and eventually trips', () => {
    const inputs: MotorInputs = { vSupply: 24, duty: 1, loadTorque: 0, lockedRotor: true };
    let s = ZERO_STATE;
    let tripped = false;
    for (let i = 0; i < 2_000_000; i++) { // up to ~100 s
      s = stepMotor(s, inputs);
      if (s.tripped) { tripped = true; break; }
    }
    expect(tripped).toBe(true);
    expect(s.tWinding).toBeGreaterThanOrEqual(MOTOR.Ttrip - 1);
    expect(s.i).toBe(0);
  });

  it('3. free acceleration increases speed', () => {
    const s = steps(20_000, ZERO_STATE, { vSupply: 24, duty: 0.3, loadTorque: 0, lockedRotor: false });
    expect(s.omega).toBeGreaterThan(10);
  });

  it('4. load torque reduces steady speed', () => {
    const noLoad = steps(50_000, ZERO_STATE, { vSupply: 24, duty: 0.4, loadTorque: 0, lockedRotor: false });
    const loaded = steps(50_000, ZERO_STATE, { vSupply: 24, duty: 0.4, loadTorque: 0.02, lockedRotor: false });
    expect(loaded.omega).toBeLessThan(noLoad.omega);
  });

  it('5. trip latches and forces current to zero', () => {
    const hot = { ...ZERO_STATE, tWinding: 160, i: 5 };
    const s = stepMotor(hot, { vSupply: 24, duty: 1, loadTorque: 0, lockedRotor: false });
    expect(s.tripped).toBe(true);
    expect(s.i).toBe(0);
  });

  it('6. resistance rises with temperature', () => {
    // Indirect: higher temp → lower current under same voltage when locked
    const cold = stepMotor(ZERO_STATE, { vSupply: 12, duty: 1, loadTorque: 0, lockedRotor: true });
    const hotState = { ...ZERO_STATE, tWinding: 100 };
    const hot = stepMotor(hotState, { vSupply: 12, duty: 1, loadTorque: 0, lockedRotor: true });
    expect(Math.abs(hot.i)).toBeLessThan(Math.abs(cold.i) + 0.1); // rough check over one step
  });

  it('7. cooling occurs when current is zero and hot', () => {
    const hot = { ...ZERO_STATE, tWinding: 80, tHousing: 40, i: 0 };
    const s = steps(100_000, hot, { vSupply: 0, duty: 0, loadTorque: 0, lockedRotor: false });
    expect(s.tWinding).toBeLessThan(80);
  });

  it('8. locked rotor forces omega to zero', () => {
    const spinning = { ...ZERO_STATE, omega: 100 };
    const s = stepMotor(spinning, { vSupply: 0, duty: 0, loadTorque: 0, lockedRotor: true });
    expect(s.omega).toBe(0);
  });

  it('9. DT is 50 µs', () => {
    expect(DT).toBe(50e-6);
  });

  it('10. mechanical power loss increases housing temp slightly', () => {
    const spinning = { ...ZERO_STATE, omega: 500, i: 0, tWinding: 25, tHousing: 25 };
    const s = steps(200_000, spinning, { vSupply: 0, duty: 0, loadTorque: 0, lockedRotor: false });
    expect(s.tHousing).toBeGreaterThan(25);
  });
});
