import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { DEFAULT_RING_CAPACITY, RingBuffer } from './ringBuffer';

export interface CurrentPlotHandle {
  pushSample: (screenTime: number, currentA: number) => void;
  reset: () => void;
  dispose: () => void;
}

/**
 * Phase 3 current plot using uPlot backed by a 300-sample (10 s @ 30 Hz) ring buffer.
 * X-axis is labeled as screen time per blueprint section 5.
 */
export function createCurrentPlot(container: HTMLElement): CurrentPlotHandle {
  const buffer = new RingBuffer(1, DEFAULT_RING_CAPACITY);
  const initialWidth = Math.max(container.clientWidth || 320, 220);
  const plotHeight = 165;

  const opts: uPlot.Options = {
    width: initialWidth,
    height: plotHeight,
    cursor: {
      drag: { x: false, y: false },
    },
    legend: {
      show: false,
    },
    scales: {
      x: {
        time: false,
        range: (_u, min, max) => {
          if (!Number.isFinite(min) || !Number.isFinite(max)) {
            return [0, 10];
          }
          const span = Math.max(max - min, 10);
          return [Math.max(0, max - span), Math.max(10, max)];
        },
      },
      y: {
        auto: true,
        range: (_u, min, max) => {
          if (!Number.isFinite(min) || !Number.isFinite(max)) {
            return [-5, 10];
          }
          const lo = Math.min(min, 0);
          const hi = Math.max(max, 5);
          const pad = Math.max((hi - lo) * 0.12, 1);
          return [lo - (lo < 0 ? pad : 0), hi + pad];
        },
      },
    },
    axes: [
      {
        label: 'Screen time (s)',
        labelSize: 18,
        labelFont: '11px system-ui, -apple-system, sans-serif',
        font: '11px system-ui, -apple-system, sans-serif',
        stroke: '#9fb0c0',
        grid: { stroke: 'rgba(159, 176, 192, 0.14)', width: 1 },
        ticks: { stroke: 'rgba(159, 176, 192, 0.25)', width: 1 },
        values: (_u, vals) => vals.map((v) => `${v.toFixed(0)}s`),
      },
      {
        label: 'Current (A)',
        labelSize: 20,
        labelFont: '11px system-ui, -apple-system, sans-serif',
        font: '11px system-ui, -apple-system, sans-serif',
        stroke: '#9fb0c0',
        size: 52,
        grid: { stroke: 'rgba(159, 176, 192, 0.14)', width: 1 },
        ticks: { stroke: 'rgba(159, 176, 192, 0.25)', width: 1 },
        values: (_u, vals) => vals.map((v) => (Math.abs(v) >= 100 ? v.toFixed(0) : v.toFixed(1))),
      },
    ],
    series: [
      { label: 'Screen time (s)' },
      {
        label: 'Current (A)',
        stroke: '#38bdf8',
        width: 2,
        fill: 'rgba(56, 189, 248, 0.14)',
      },
    ],
  };

  const chart = new uPlot(opts, [[], []], container);

  const resizeObserver = new ResizeObserver(() => {
    const w = Math.max(container.clientWidth || 320, 220);
    chart.setSize({ width: w, height: plotHeight });
  });
  resizeObserver.observe(container);

  const pushSample = (screenTime: number, currentA: number): void => {
    buffer.push(screenTime, currentA);
    chart.setData(buffer.toUPlotData() as unknown as uPlot.AlignedData);
  };

  const reset = (): void => {
    buffer.clear();
    chart.setData([[], []]);
  };

  const dispose = (): void => {
    resizeObserver.disconnect();
    chart.destroy();
  };

  return { pushSample, reset, dispose };
}
