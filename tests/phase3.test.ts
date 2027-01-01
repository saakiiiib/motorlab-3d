import { describe, expect, it } from 'vitest';
import {
  ALIASING_THRESHOLD_RAD,
  DT,
  STALL_DEMO_INPUTS,
  ZERO_STATE,
  advanceFrame,
  createClock,
  getSpeedPreset,
  interpolatedTheta,
  isAliased,
} from '../src/physics';
import { DEFAULT_RING_CAPACITY, PLOT_SAMPLE_HZ, RingBuffer } from '../src/plots/ringBuffer';

describe('RingBuffer', () => {
  it('defaults to 300 samples (10 s at 30 Hz)', () => {
    const rb = new RingBuffer(1);
    expect(rb.capacity).toBe(300);
    expect(DEFAULT_RING_CAPACITY / PLOT_SAMPLE_HZ).toBe(10);
    expect(rb.length).toBe(0);
    const [t, y] = rb.toUPlotData();
    expect(t.length).toBe(0);
    expect(y.length).toBe(0);
  });

  it('preserves chronological order across wraparound and clears cleanly', () => {
    const rb = new RingBuffer(1, 4);
    for (let k = 0; k < 6; k++) {
      rb.push(k * 0.5, k * 10);
    }
    expect(rb.length).toBe(4);
    const [t, y] = rb.toUPlotData();
    expect(Array.from(t)).toEqual([1.0, 1.5, 2.0, 2.5]);
    expect(Array.from(y)).toEqual([20, 30, 40, 50]);

    rb.clear();
    expect(rb.length).toBe(0);
    expect(rb.toUPlotData()[0].length).toBe(0);
  });
});

describe('Phase 3 frame helpers & Stall demo timing', () => {
  it('interpolates theta smoothly between previous and current states', () => {
    const base = createClock({ ...ZERO_STATE, theta: 1.0 });
    const clock = {
      ...base,
      previous: { ...ZERO_STATE, theta: 1.0 },
      state: { ...ZERO_STATE, theta: 2.0 },
      accumulator: DT * 0.25,
    };
    expect(interpolatedTheta(clock)).toBeCloseTo(1.25, 10);
  });

  it('flags aliasing strictly above 30 degrees per rendered frame', () => {
    expect(isAliased(ALIASING_THRESHOLD_RAD)).toBe(false);
    expect(isAliased(ALIASING_THRESHOLD_RAD + 1e-4)).toBe(true);
    expect(isAliased(-(ALIASING_THRESHOLD_RAD + 1e-4))).toBe(true);
  });

  it('Stall demo trips in ~3 s of real time at Stall preset (1/10x)', () => {
    const stallPreset = getSpeedPreset('stall');
    expect(stallPreset.timeScale).toBeCloseTo(0.1, 12);

    let clock = createClock({ ...ZERO_STATE });
    const frameDt = 1 / 60;
    let realTime = 0;

    while (!clock.state.tripped && realTime < 10) {
      clock = advanceFrame(clock, STALL_DEMO_INPUTS, frameDt, stallPreset.timeScale);
      realTime += frameDt;
    }

    expect(clock.state.tripped).toBe(true);
    // Simulated trip time is ~0.318 s -> at 1/10x real time is ~3.18 s (within 2.5..4.0 s).
    expect(clock.simTime).toBeGreaterThanOrEqual(0.25);
    expect(clock.simTime).toBeLessThanOrEqual(0.40);
    expect(realTime).toBeGreaterThanOrEqual(2.5);
    expect(realTime).toBeLessThanOrEqual(4.0);
  });
});
