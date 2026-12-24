import { describe, expect, it } from "vitest";

import { createRateEstimator, RingBuffer } from "./ring-buffer";

function filled(capacity: number, count: number): RingBuffer {
  const buffer = new RingBuffer({ capacity });
  for (let i = 1; i <= count; i += 1) buffer.push(i, i * 10);
  return buffer;
}

describe("RingBuffer", () => {
  describe("constructor", () => {
    it("should reject a non-positive capacity", () => {
      expect(() => new RingBuffer({ capacity: 0 })).toThrow(RangeError);
    });
  });

  describe("push", () => {
    it("should keep insertion order before wrapping", () => {
      const buffer = filled(4, 2);

      expect(Array.from(buffer.tail().values)).toEqual([10, 20]);
    });

    it("should expose the newest sample as latest", () => {
      const buffer = filled(4, 2);

      expect(buffer.latest).toEqual({ time: 2, value: 20 });
    });

    it("should overwrite the oldest samples after wrapping", () => {
      // A capacity of 3 and five pushes
      const buffer = filled(3, 5);

      expect(Array.from(buffer.tail().times)).toEqual([3, 4, 5]);
    });

    it("should index logically after wrapping", () => {
      const buffer = filled(3, 5);

      expect([buffer.timeAt(0), buffer.valueAt(2)]).toEqual([3, 50]);
    });
  });

  describe("pushBlock", () => {
    it("should space samples by the sample rate", () => {
      const buffer = new RingBuffer({ capacity: 10 });

      // 3 samples at 1 kHz starting at t=1000 ms
      buffer.pushBlock(1000, [1, 2, 3], 1000);

      expect(Array.from(buffer.tail().times)).toEqual([1000, 1001, 1002]);
    });
  });

  describe("tail", () => {
    it("should return the last n values", () => {
      const buffer = filled(3, 5);

      expect(Array.from(buffer.tail(2).values)).toEqual([40, 50]);
    });
  });

  describe("since", () => {
    const buffer = new RingBuffer({ capacity: 8 });
    for (let t = 0; t < 8; t += 1) buffer.push(t * 100, t);

    it("should return samples at or after the cutoff", () => {
      expect(Array.from(buffer.since(350).values)).toEqual([4, 5, 6, 7]);
    });

    it("should return nothing when the cutoff is in the future", () => {
      expect(buffer.since(10_000).values).toHaveLength(0);
    });

    it("should return everything when the cutoff precedes all samples", () => {
      expect(buffer.since(-1).values).toHaveLength(8);
    });
  });

  describe("extent", () => {
    it("should return min and max over all samples", () => {
      const buffer = new RingBuffer({ capacity: 5, precision: "f32" });
      [5, -2, 9, 1].forEach((v, i) => buffer.push(i, v));

      expect(buffer.extent()).toEqual({ min: -2, max: 9 });
    });

    it("should limit the extent to the tail", () => {
      const buffer = new RingBuffer({ capacity: 5 });
      [5, -2, 9, 1].forEach((v, i) => buffer.push(i, v));

      expect(buffer.extent(2)).toEqual({ min: 1, max: 9 });
    });

    it("should be undefined when empty", () => {
      expect(new RingBuffer({ capacity: 2 }).extent()).toBeUndefined();
    });
  });

  describe("clear", () => {
    it("should empty the buffer", () => {
      const buffer = filled(2, 1);

      buffer.clear();

      expect({ empty: buffer.isEmpty, latest: buffer.latest }).toEqual({
        empty: true,
        latest: undefined,
      });
    });
  });

  describe("forEach", () => {
    it("should visit samples oldest-first after wrapping", () => {
      const buffer = new RingBuffer({ capacity: 3 });
      for (let i = 0; i < 4; i += 1) buffer.push(i, i);

      const seen: number[] = [];
      buffer.forEach((_, v) => seen.push(v));

      expect(seen).toEqual([1, 2, 3]);
    });
  });
});

describe("createRateEstimator", () => {
  it("should read 0 until two samples are apart in time", () => {
    const estimator = createRateEstimator();

    const rates = [estimator.push(1000), estimator.push(1000)];

    expect(rates).toEqual([0, 0]);
  });

  it("should read the rate of evenly spaced samples", () => {
    const estimator = createRateEstimator();

    for (let i = 0; i < 10; i += 1) estimator.push(i * 10);

    expect(estimator.rate).toBeCloseTo(100, 9);
  });

  it("should hold one rate while the spacing jitters", () => {
    const estimator = createRateEstimator();
    const jitter = [0, 3, -2, 1, -3, 2];
    const rates = new Set<number>();

    for (let i = 0; i < 1000; i += 1) {
      const rate = estimator.push(i * 10 + jitter[i % jitter.length]);
      if (i >= 256) rates.add(rate);
    }

    expect({ count: rates.size, near: Math.abs(estimator.rate - 100) < 2 }).toEqual({
      count: 1,
      near: true,
    });
  });

  it("should follow a rate that really changes", () => {
    const estimator = createRateEstimator();
    for (let i = 0; i < 40; i += 1) estimator.push(i * 10);

    for (let i = 0; i < 300; i += 1) estimator.push(400 + i * 20);

    expect(Math.abs(estimator.rate - 50)).toBeLessThan(1);
  });

  it("should count samples that share a timestamp", () => {
    const estimator = createRateEstimator();

    for (let i = 0; i <= 30; i += 1) estimator.push(Math.floor(i / 10) * 1000);

    expect(estimator.rate).toBeCloseTo(10, 9);
  });

  it("should start again when the clock steps back", () => {
    const estimator = createRateEstimator();
    for (let i = 0; i < 10; i += 1) estimator.push(5000 + i * 10);

    for (let i = 0; i < 10; i += 1) estimator.push(i * 100);

    expect(estimator.rate).toBeCloseTo(10, 9);
  });
});
