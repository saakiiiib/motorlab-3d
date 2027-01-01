import { describe, expect, it } from 'vitest';
import {
  DEFAULT_PARAMS,
  DT,
  MOTOR,
  ZERO_STATE,
  advanceFrame,
  computeOutputs,
  createClock,
  resetTrip,
  resistance,
  solveSteadyState,
  stepMotor,
} from '../src/physics';
import type { ModelParams, MotorInputs, MotorState } from '../src/physics';

// Blueprint v1.2, section 6, tests 1 to 10.

const inputs = (o: Partial<MotorInputs> = {}): MotorInputs => ({
  vSupply: 24,
  duty: 1,
  loadTorque: 0,
  lockedRotor: false,
  ...o,
});

const params = (o: Partial<ModelParams> = {}): ModelParams => ({ ...DEFAULT_PARAMS, ...o });

const ALPHA0 = params({ alpha: 0 });
const IDEAL = params({ alpha: 0, B: 0 });

const nSteps = (seconds: number) => Math.round(seconds / DT);
const relErr = (a: number, b: number) => Math.abs(a - b) / Math.abs(b);

function run(n: number, s: MotorState, inp: MotorInputs, p: ModelParams = DEFAULT_PARAMS): MotorState {
  for (let k = 0; k < n; k++) s = stepMotor(s, inp, DT, p);
  return s;
}

describe('blueprint section 6', () => {
  it('1. ideal no-load: B = 0, α = 0, 24 V, 0.1 s', () => {
    const s = run(nSteps(0.1), ZERO_STATE, inputs(), IDEAL);
    const expected = 24 / MOTOR.K;
    expect(relErr(s.omega, expected)).toBeLessThan(0.001);
  });

  it('2. damped no-load: α = 0, 24 V, 0.1 s', () => {
    const s = run(nSteps(0.1), ZERO_STATE, inputs(), ALPHA0);
    const expected = (MOTOR.K * 24) / (MOTOR.K * MOTOR.K + MOTOR.R0 * MOTOR.B);
    expect(relErr(s.omega, expected)).toBeLessThan(0.001);
  });

  it('3. locked stall: α = 0, locked, 24 V, 5 ms', () => {
    const s = run(nSteps(0.005), ZERO_STATE, inputs({ lockedRotor: true }), ALPHA0);
    const iStall = 24 / MOTOR.R0;
    expect(relErr(s.i, iStall)).toBeLessThan(0.001);
    expect(relErr(computeOutputs(s, ALPHA0).torque, (MOTOR.K * 24) / MOTOR.R0)).toBeLessThan(0.001);
    expect(s.omega).toBe(0);
  });

  it('4. energy balance: 24 V, load 0.05, 0 to 0.15 s, trapezoidal sum', () => {
    const inp = inputs({ loadTorque: 0.05 });
    const V = inp.duty * inp.vSupply;
    let s: MotorState = ZERO_STATE;
    const start = s;
    const loss = (x: MotorState) => {
      const R = resistance(x.tWinding);
      return x.i * x.i * R + MOTOR.B * x.omega * x.omega + inp.loadTorque * Math.abs(x.omega);
    };
    let eIn = 0;
    let eLoss = 0;
    let prevIn = V * s.i;
    let prevLoss = loss(s);
    for (let k = 0; k < nSteps(0.15); k++) {
      s = stepMotor(s, inp);
      const curIn = V * s.i;
      const curLoss = loss(s);
      eIn += 0.5 * (prevIn + curIn) * DT;
      eLoss += 0.5 * (prevLoss + curLoss) * DT;
      prevIn = curIn;
      prevLoss = curLoss;
    }
    const dMag = 0.5 * MOTOR.L * (s.i * s.i - start.i * start.i);
    const dKin = 0.5 * MOTOR.J * (s.omega * s.omega - start.omega * start.omega);
    const rhs = dMag + dKin + eLoss;
    expect(eIn).toBeGreaterThan(0);
    expect(relErr(eIn, rhs)).toBeLessThan(0.001);
  });

  it('5. field and copper loss: sweep θ with i = +10 A and −10 A', () => {
    const wrapPi = (a: number) => ((a % Math.PI) + Math.PI) % Math.PI;
    const angleDiffPi = (a: number, b: number) => {
      const d = Math.abs(wrapPi(a) - wrapPi(b));
      return Math.min(d, Math.PI - d);
    };
    for (const i of [10, -10]) {
      for (let deg = 0; deg < 360; deg += 5) {
        const theta = (deg * Math.PI) / 180;
        const s: MotorState = { ...ZERO_STATE, i, theta };
        const o = computeOutputs(s);
        const alphaE = MOTOR.polePairs * theta + Math.PI / 2;

        // F2 magnitude 2√3·|i|, phase αe (i > 0) or αe + π (i < 0)
        const mag = Math.hypot(o.f2Re, o.f2Im);
        expect(relErr(mag, 2 * Math.sqrt(3) * Math.abs(i))).toBeLessThan(1e-9);
        const expectedPhase = i > 0 ? alphaE : alphaE + Math.PI;
        const phase = Math.atan2(o.f2Im, o.f2Re);
        const dPhase = Math.atan2(Math.sin(phase - expectedPhase), Math.cos(phase - expectedPhase));
        expect(Math.abs(dPhase)).toBeLessThan(1e-9);

        // mmfAngle = θ + π/4 (i > 0) or θ + 3π/4 (i < 0), mod π
        expect(o.mmfAngle).not.toBeNull();
        const expectedMmf = i > 0 ? theta + Math.PI / 4 : theta + (3 * Math.PI) / 4;
        expect(angleDiffPi(o.mmfAngle as number, expectedMmf)).toBeLessThan(1e-9);

        // Opposite coils carry equal current
        for (let k = 0; k < 3; k++) expect(o.coilCurrents[k + 3]).toBe(o.coilCurrents[k]);
        expect([o.coilCurrents[0], o.coilCurrents[1], o.coilCurrents[2]]).toEqual([o.ia, o.ib, o.ic]);

        // Copper loss (R/2)·(ia² + ib² + ic²) = i²·R
        expect(Math.abs(o.copperLoss - i * i * o.resistance)).toBeLessThan(1e-9);
      }
    }
    // Field hidden for |i| < 0.05 A
    expect(computeOutputs({ ...ZERO_STATE, i: 0.01 }).mmfAngle).toBeNull();
  });

  it('6. load never reverses: load 0.05', () => {
    const load = 0.05;
    const spun = run(nSteps(0.1), ZERO_STATE, inputs({ loadTorque: load }));
    expect(spun.omega).toBeGreaterThan(0);

    // (a) duty 0 for 1 s
    let s = spun;
    const coast = inputs({ duty: 0, loadTorque: load });
    for (let k = 0; k < nSteps(1); k++) {
      s = stepMotor(s, coast);
      expect(s.omega).toBeGreaterThanOrEqual(0);
    }
    expect(s.omega).toBe(0);

    // (b) tripped for 1 s
    s = { ...spun, tripped: true, i: 0 };
    for (let k = 0; k < nSteps(1); k++) {
      s = stepMotor(s, inputs({ loadTorque: load }));
      expect(s.omega).toBeGreaterThanOrEqual(0);
    }
    expect(s.omega).toBe(0);

    // (c) from rest at duty 0.001
    s = ZERO_STATE;
    const tiny = inputs({ duty: 0.001, loadTorque: load });
    for (let k = 0; k < nSteps(1); k++) {
      s = stepMotor(s, tiny);
      expect(s.omega).toBe(0);
    }
  });

  it('7. trip and cool: cold, locked, 24 V; after trip unlock and run 10 s', () => {
    const locked = inputs({ lockedRotor: true });
    let s: MotorState = ZERO_STATE;
    let t = 0;
    let tripTime = -1;
    while (t < 1) {
      s = stepMotor(s, locked);
      t += DT;
      if (s.tripped) {
        tripTime = t;
        break;
      }
    }
    expect(tripTime).toBeGreaterThanOrEqual(0.25);
    expect(tripTime).toBeLessThanOrEqual(0.4);
    expect(s.i).toBe(0);
    expect(computeOutputs(s).torque).toBe(0);

    const free = inputs({ lockedRotor: false });
    let prevTw = s.tWinding;
    for (let k = 0; k < nSteps(10); k++) {
      s = stepMotor(s, free);
      expect(s.i).toBe(0);
      expect(computeOutputs(s).torque).toBe(0);
      expect(s.tWinding).toBeLessThan(prevTw);
      prevTw = s.tWinding;
      expect(s.tripped).toBe(true);
    }
    expect(s.tWinding).toBeLessThan(45);

    // Stays tripped until resetTrip()
    s = resetTrip(s);
    expect(s.tripped).toBe(false);
    s = stepMotor(s, free);
    expect(s.tripped).toBe(false);
  });

  it('8. thermal energy: same run as test 7', () => {
    const locked = inputs({ lockedRotor: true });
    const free = inputs({ lockedRotor: false });
    let s: MotorState = ZERO_STATE;
    const start = s;
    let tripped = false;
    let afterTrip = 0;
    const gen = (x: MotorState) => {
      const i = x.tripped ? 0 : x.i;
      return i * i * resistance(x.tWinding) + MOTOR.kh * MOTOR.B * x.omega * x.omega;
    };
    const leak = (x: MotorState) => (x.tHousing - MOTOR.Tamb) / MOTOR.Rha;
    let eGen = 0;
    let eLeak = 0;
    let pg = gen(s);
    let pl = leak(s);
    while (afterTrip < nSteps(10)) {
      s = stepMotor(s, tripped ? free : locked);
      if (s.tripped) {
        tripped = true;
        afterTrip++;
      }
      const g = gen(s);
      const l = leak(s);
      eGen += 0.5 * (pg + g) * DT;
      eLeak += 0.5 * (pl + l) * DT;
      pg = g;
      pl = l;
    }
    const stored = MOTOR.Cw * (s.tWinding - start.tWinding) + MOTOR.Ch * (s.tHousing - start.tHousing);
    expect(eGen).toBeGreaterThan(0);
    expect(relErr(eGen, stored + eLeak)).toBeLessThan(0.001);
  });

  it('9. continuous rating: steady state at 7.61 A, 16,100 rpm', () => {
    const r = solveSteadyState(7.61, 16100);
    expect(r.state.tWinding).toBeGreaterThanOrEqual(150);
    expect(r.state.tWinding).toBeLessThanOrEqual(155);
    expect(Math.abs(r.dTWinding)).toBeLessThan(1e-9);
    expect(Math.abs(r.dTHousing)).toBeLessThan(1e-9);
  });

  it('10. frame clamp: frame time 5 s, timeScale 1', () => {
    const clock = advanceFrame(createClock(ZERO_STATE), inputs(), 5, 1);
    expect(clock.simTime).toBeLessThanOrEqual(0.05 + DT);
    expect(clock.simTime).toBeGreaterThan(0);
  });
});
