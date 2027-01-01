/** Default ring buffer size: 300 samples = 10 s of screen time at 30 Hz (blueprint section 5). */
export const DEFAULT_RING_CAPACITY = 300;
export const PLOT_SAMPLE_HZ = 30;
export const PLOT_SAMPLE_INTERVAL = 1 / PLOT_SAMPLE_HZ;

/**
 * Fixed-capacity ring buffer for time-series plotting.
 * Pre-allocates backing storage and scratch output arrays to avoid per-frame GC churn.
 */
export class RingBuffer {
  readonly capacity: number;
  readonly seriesCount: number;

  private readonly timeBuf: Float64Array;
  private readonly seriesBufs: Float64Array[];
  private readonly outTime: Float64Array;
  private readonly outSeries: Float64Array[];

  private head = 0;
  private count = 0;

  constructor(seriesCount: number, capacity = DEFAULT_RING_CAPACITY) {
    if (capacity < 1 || !Number.isInteger(capacity)) {
      throw new Error('RingBuffer capacity must be a positive integer');
    }
    if (seriesCount < 1 || !Number.isInteger(seriesCount)) {
      throw new Error('RingBuffer seriesCount must be a positive integer');
    }
    this.capacity = capacity;
    this.seriesCount = seriesCount;
    this.timeBuf = new Float64Array(capacity);
    this.outTime = new Float64Array(capacity);
    this.seriesBufs = [];
    this.outSeries = [];
    for (let s = 0; s < seriesCount; s++) {
      this.seriesBufs.push(new Float64Array(capacity));
      this.outSeries.push(new Float64Array(capacity));
    }
  }

  get length(): number {
    return this.count;
  }

  push(time: number, ...values: number[]): void {
    const idx = this.head;
    this.timeBuf[idx] = time;
    for (let s = 0; s < this.seriesCount; s++) {
      this.seriesBufs[s][idx] = values[s] ?? 0;
    }
    this.head = (idx + 1) % this.capacity;
    if (this.count < this.capacity) {
      this.count++;
    }
  }

  clear(): void {
    this.head = 0;
    this.count = 0;
  }

  /**
   * Returns chronological [time, series0, series1, ...] views for uPlot.
   * Reuses internal scratch buffers via subarray(0, count).
   */
  toUPlotData(): Float64Array[] {
    const n = this.count;
    const start = n < this.capacity ? 0 : this.head;

    if (n === 0) {
      const empty: Float64Array[] = [this.outTime.subarray(0, 0)];
      for (let s = 0; s < this.seriesCount; s++) {
        empty.push(this.outSeries[s].subarray(0, 0));
      }
      return empty;
    }

    const firstPart = Math.min(n, this.capacity - start);
    const secondPart = n - firstPart;

    this.outTime.set(this.timeBuf.subarray(start, start + firstPart), 0);
    if (secondPart > 0) {
      this.outTime.set(this.timeBuf.subarray(0, secondPart), firstPart);
    }

    const result: Float64Array[] = [this.outTime.subarray(0, n)];
    for (let s = 0; s < this.seriesCount; s++) {
      const src = this.seriesBufs[s];
      const dst = this.outSeries[s];
      dst.set(src.subarray(start, start + firstPart), 0);
      if (secondPart > 0) {
        dst.set(src.subarray(0, secondPart), firstPart);
      }
      result.push(dst.subarray(0, n));
    }

    return result;
  }
}
