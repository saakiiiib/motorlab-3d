import uPlot from 'uplot';
import 'uplot/dist/uPlot.min.css';
import { DEFAULT_RING_CAPACITY, RingBuffer } from './ringBuffer';

export interface CurrentPlotHandle {
  pushSample: (screenTime: number, currentA: number) => void;
  markTrip: (screenTime: number) => void;
  reset: () => void;
  dispose: () => void;
}

/**
 * Oscilloscope-style current trace using uPlot backed by a 300-sample (10 s @ 30 Hz) ring buffer.
 * Features even 2 s x-axis ticks, gradient fill, clean y-axis bounds, and a trip-event marker.
 */
export function createCurrentPlot(container: HTMLElement): CurrentPlotHandle {
  const buffer = new RingBuffer(1, DEFAULT_RING_CAPACITY);
  let tripScreenTime: number | null = null;

  const getHeight = (): number => (container.clientWidth >= 600 ? 195 : 172);
  const initialWidth = Math.max(container.clientWidth || 320, 220);

  const opts: uPlot.Options = {
    width: initialWidth,
    height: getHeight(),
    padding: [10, 14, 0, 4],
    cursor: {
      drag: { x: false, y: false },
      points: {
        size: 6,
        fill: '#4da3ff',
        stroke: '#090b0f',
        width: 1.5,
      },
    },
    legend: {
      show: false,
    },
    scales: {
      x: {
        time: false,
        range: (_u, min, max) => {
          if (!Number.isFinite(min) || !Number.isFinite(max) || max <= 10) {
            return [0, 10];
          }
          const right = Math.ceil(max / 2) * 2;
          return [right - 10, right];
        },
      },
      y: {
        auto: true,
        range: (_u, min, max) => {
          if (!Number.isFinite(min) || !Number.isFinite(max)) {
            return [0, 50];
          }
          const lo = min < 0 ? Math.floor(min / 25) * 25 : 0;
          const peak = Math.max(max, 10);
          let hi = 50;
          if (peak > 200) hi = 250;
          else if (peak > 150) hi = 200;
          else if (peak > 100) hi = 150;
          else if (peak > 50) hi = 100;
          else if (peak > 25) hi = 50;
          else hi = 25;
          return [lo, hi];
        },
      },
    },
    axes: [
      {
        label: 'Screen time (s)',
        size: 28,
        labelSize: 16,
        labelGap: 2,
        labelFont: '500 11px system-ui, -apple-system, sans-serif',
        font: '11px ui-monospace, "SF Mono", Menlo, monospace',
        stroke: '#7c8798',
        grid: { stroke: 'rgba(255, 255, 255, 0.06)', width: 1 },
        ticks: { stroke: 'rgba(255, 255, 255, 0.14)', width: 1, size: 5 },
        splits: (_u, _axisIdx, scaleMin, scaleMax) => {
          const start = Math.ceil(scaleMin / 2) * 2;
          const out: number[] = [];
          for (let t = start; t <= scaleMax + 1e-6; t += 2) {
            out.push(Number(t.toFixed(1)));
          }
          return out;
        },
        values: (_u, vals) => vals.map((v) => `${v}s`),
      },
      {
        label: 'Current (A)',
        labelSize: 18,
        labelGap: 4,
        labelFont: '500 11px system-ui, -apple-system, sans-serif',
        font: '11px ui-monospace, "SF Mono", Menlo, monospace',
        stroke: '#7c8798',
        size: 46,
        grid: { stroke: 'rgba(255, 255, 255, 0.06)', width: 1 },
        ticks: { stroke: 'rgba(255, 255, 255, 0.14)', width: 1, size: 5 },
        values: (_u, vals) => vals.map((v) => v.toFixed(0)),
      },
    ],
    series: [
      { label: 'Screen time (s)' },
      {
        label: 'Current (A)',
        stroke: '#4da3ff',
        width: 1.75,
        fill: (u) => {
          const top = u.bbox.top;
          const bottom = u.bbox.top + u.bbox.height;
          if (!Number.isFinite(top) || !Number.isFinite(bottom) || bottom <= top) {
            return 'rgba(77, 163, 255, 0.12)';
          }
          const grad = u.ctx.createLinearGradient(0, top, 0, bottom);
          grad.addColorStop(0, 'rgba(77, 163, 255, 0.24)');
          grad.addColorStop(1, 'rgba(77, 163, 255, 0.01)');
          return grad;
        },
      },
    ],
    hooks: {
      draw: [
        (u) => {
          if (tripScreenTime === null) return;
          const xMin = u.scales.x.min ?? 0;
          const xMax = u.scales.x.max ?? 10;
          if (tripScreenTime < xMin || tripScreenTime > xMax) return;

          const xPos = u.valToPos(tripScreenTime, 'x', true);
          const { top, height } = u.bbox;
          const ctx = u.ctx;

          ctx.save();
          ctx.strokeStyle = 'rgba(229, 72, 77, 0.85)';
          ctx.lineWidth = Math.max(1, window.devicePixelRatio || 1);
          ctx.setLineDash([4 * (window.devicePixelRatio || 1), 3 * (window.devicePixelRatio || 1)]);
          ctx.beginPath();
          ctx.moveTo(xPos, top);
          ctx.lineTo(xPos, top + height);
          ctx.stroke();

          ctx.setLineDash([]);
          const dpr = window.devicePixelRatio || 1;
          ctx.font = `600 ${10 * dpr}px ui-monospace, "SF Mono", Menlo, monospace`;
          const label = 'TRIP 155°C';
          const textW = ctx.measureText(label).width;
          const padX = 5 * dpr;
          const padY = 3 * dpr;
          const boxW = textW + padX * 2;
          const boxH = 14 * dpr + padY;
          const margin = 8 * dpr;
          const fitsRight = xPos + margin + boxW <= u.bbox.left + u.bbox.width;
          const boxX = fitsRight ? xPos + margin : xPos - margin - boxW;
          const boxY = top + 6 * dpr;
          ctx.fillStyle = 'rgba(16, 19, 26, 0.9)';
          ctx.fillRect(boxX, boxY, boxW, boxH);
          ctx.strokeStyle = 'rgba(229, 72, 77, 0.55)';
          ctx.lineWidth = 1 * dpr;
          ctx.strokeRect(boxX, boxY, boxW, boxH);
          ctx.fillStyle = '#ff6b70';
          ctx.textAlign = 'left';
          ctx.textBaseline = 'middle';
          ctx.fillText(label, boxX + padX, boxY + boxH / 2);
          ctx.restore();
        },
      ],
    },
  };

  const chart = new uPlot(opts, [[], []], container);

  const resizeObserver = new ResizeObserver(() => {
    const w = Math.max(container.clientWidth || 320, 220);
    chart.setSize({ width: w, height: getHeight() });
  });
  resizeObserver.observe(container);

  const pushSample = (screenTime: number, currentA: number): void => {
    buffer.push(screenTime, currentA);
    chart.setData(buffer.toUPlotData() as unknown as uPlot.AlignedData);
  };

  const markTrip = (screenTime: number): void => {
    tripScreenTime = screenTime;
    chart.redraw();
  };

  const reset = (): void => {
    tripScreenTime = null;
    buffer.clear();
    chart.setData([[], []]);
  };

  const dispose = (): void => {
    resizeObserver.disconnect();
    chart.destroy();
  };

  return { pushSample, markTrip, reset, dispose };
}
