import { describe, expect, it } from "vitest";

import { createRandom } from "./mock-device";
import {
  clampSpan,
  createFft,
  createSpectrumProcessor,
  estimateTone,
  findPeaks,
  formatFrequencyTick,
  fractionToFrequency,
  frequencyTicks,
  frequencyToFraction,
  levelAt,
  measureSpectrum,
  nearestPowerOfTwo,
  noiseBandwidth,
  panSpan,
  powerToDb,
  resolveSpan,
  type WindowFunction,
  windowCoefficients,
  zoomSpan,
} from "./spectrum-math";

const SIZE = 4096;
const SAMPLE_RATE = 48_000;
const WINDOWS: WindowFunction[] = ["rectangular", "hann", "hamming", "blackman-harris", "flat-top"];

type Partial = { bin: number; amplitude: number };

/** A sum of cosines, each `bin` cycles long over `SIZE` samples. */
function tones(partials: Partial[], length = SIZE): Float64Array {
  const out = new Float64Array(length);
  for (let i = 0; i < length; i += 1) {
    for (const { bin, amplitude } of partials) {
      out[i] += amplitude * Math.cos((2 * Math.PI * bin * i) / SIZE + 0.4);
    }
  }
  return out;
}

function whiteNoise(amplitude: number, seed = 3): Float64Array {
  const random = createRandom(seed);
  return Float64Array.from({ length: SIZE }, () => (random() * 2 - 1) * amplitude);
}

function add(a: Float64Array, b: Float64Array): Float64Array {
  return a.map((value, i) => value + b[i]);
}

function directDft(input: Float64Array): { re: number[]; im: number[] } {
  const n = input.length;
  const re: number[] = [];
  const im: number[] = [];
  for (let k = 0; k < n; k += 1) {
    let sumRe = 0;
    let sumIm = 0;
    for (let i = 0; i < n; i += 1) {
      sumRe += input[i] * Math.cos((2 * Math.PI * k * i) / n);
      sumIm -= input[i] * Math.sin((2 * Math.PI * k * i) / n);
    }
    re.push(sumRe);
    im.push(sumIm);
  }
  return { re, im };
}

describe("windowCoefficients", () => {
  it("should start a Hann window at zero", () => {
    const window = windowCoefficients("hann", 64);

    expect(window[0]).toBeCloseTo(0, 12);
  });

  it("should peak a Hann window at one in the middle", () => {
    const window = windowCoefficients("hann", 64);

    expect(window[32]).toBeCloseTo(1, 12);
  });
});

describe("noiseBandwidth", () => {
  it("should be one and a half bins for Hann", () => {
    expect(noiseBandwidth("hann")).toBeCloseTo(1.5, 12);
  });

  it.each(WINDOWS)("should match the bandwidth summed from the %s coefficients", (kind) => {
    const window = windowCoefficients(kind, 256);
    const sum = window.reduce((total, w) => total + w, 0);
    const squares = window.reduce((total, w) => total + w * w, 0);

    const bandwidth = noiseBandwidth(kind);

    expect(bandwidth).toBeCloseTo((256 * squares) / (sum * sum), 9);
  });
});

describe("nearestPowerOfTwo", () => {
  it("should round to the nearest power of two", () => {
    expect(nearestPowerOfTwo(1000)).toBe(1024);
  });

  it("should not go below the smallest size", () => {
    expect(nearestPowerOfTwo(3)).toBe(64);
  });

  it("should fall back to the smallest size for a value that is not a number", () => {
    expect(nearestPowerOfTwo(Number.NaN)).toBe(64);
  });
});

describe("createFft", () => {
  it("should refuse a size that is not a power of two", () => {
    expect(() => createFft(1000)).toThrow(RangeError);
  });

  it("should agree with a direct Fourier sum", () => {
    const random = createRandom(11);
    const input = Float64Array.from({ length: 64 }, () => random() - 0.5);
    const expected = directDft(input);
    const re = Float64Array.from(input);
    const im = new Float64Array(64);

    createFft(64).transform(re, im);

    const worst = Math.max(
      ...expected.re.map((value, k) => Math.abs(value - re[k])),
      ...expected.im.map((value, k) => Math.abs(value - im[k])),
    );
    expect(worst).toBeLessThan(1e-9);
  });
});

describe("createSpectrumProcessor", () => {
  it.each(WINDOWS)("should read a tone at its RMS squared through a %s window", (kind) => {
    // A 2 V peak tone centred on bin 200
    const processor = createSpectrumProcessor(SIZE, kind);

    processor.process(tones([{ bin: 200, amplitude: 2 }]));

    expect(processor.power[200]).toBeCloseTo(2, 4);
  });

  it("should change nothing when there are fewer samples than the FFT needs", () => {
    const processor = createSpectrumProcessor(SIZE);

    const done = processor.process(new Float64Array(SIZE - 1));

    expect([done, processor.sweeps]).toEqual([false, 0]);
  });

  it("should read the newest samples of a longer buffer", () => {
    // Silence followed by a tone
    const processor = createSpectrumProcessor(SIZE);
    const buffer = new Float64Array(SIZE * 2);
    buffer.set(tones([{ bin: 200, amplitude: 2 }]), SIZE);

    processor.process(buffer);

    expect(processor.power[200]).toBeCloseTo(2, 4);
  });

  it("should read a tone between two bins within 0.02 dB through a flat top window", () => {
    const processor = createSpectrumProcessor(SIZE, "flat-top");

    processor.process(tones([{ bin: 200.5, amplitude: 2 }]));

    expect(Math.abs(processor.levels[200] - powerToDb(2))).toBeLessThan(0.02);
  });

  it("should keep Blackman-Harris leakage 90 dB under a tone between two bins", () => {
    const processor = createSpectrumProcessor(SIZE, "blackman-harris");

    processor.process(tones([{ bin: 200.5, amplitude: 2 }]));

    expect(processor.levels[200] - processor.levels[220]).toBeGreaterThan(90);
  });

  it("should average sweeps as power", () => {
    // A tone of power 2, then silence
    const processor = createSpectrumProcessor(SIZE);
    processor.process(tones([{ bin: 200, amplitude: 2 }]), { averages: 2 });

    processor.process(new Float64Array(SIZE), { averages: 2 });

    expect(processor.power[200]).toBeCloseTo(1, 4);
  });

  it("should replace the last sweep when averaging is off", () => {
    const processor = createSpectrumProcessor(SIZE);
    processor.process(tones([{ bin: 200, amplitude: 2 }]));

    processor.process(new Float64Array(SIZE));

    expect(processor.power[200]).toBeCloseTo(0, 6);
  });

  it("should hold the highest level a bin has reached", () => {
    const processor = createSpectrumProcessor(SIZE);
    processor.process(tones([{ bin: 200, amplitude: 2 }]), { maxHold: true });

    // The tone goes away
    processor.process(new Float64Array(SIZE), { maxHold: true });

    expect(processor.held[200]).toBeCloseTo(powerToDb(2), 3);
  });

  it("should read a sample that is not a number as the one before it", () => {
    const clean = tones([{ bin: 200, amplitude: 2 }]);
    const held = Float64Array.from(clean);
    held[100] = held[99];
    const broken = Float64Array.from(clean);
    broken[100] = Number.NaN;
    const expected = createSpectrumProcessor(SIZE);
    expected.process(held);
    const processor = createSpectrumProcessor(SIZE);

    processor.process(broken);

    expect([...processor.levels]).toEqual([...expected.levels]);
  });

  it("should recover once a sample that is not a number has left the capture", () => {
    const processor = createSpectrumProcessor(SIZE);
    const broken = tones([{ bin: 200, amplitude: 2 }]);
    broken[100] = Number.POSITIVE_INFINITY;
    processor.process(broken, { averages: 4, maxHold: true });

    processor.process(tones([{ bin: 300, amplitude: 2 }]), { averages: 4, maxHold: true });

    expect([...processor.power, ...processor.held].every(Number.isFinite)).toBe(true);
  });

  it("should not sweep the same samples twice", () => {
    const processor = createSpectrumProcessor(SIZE);
    const samples = tones([{ bin: 200, amplitude: 2 }]);
    processor.process(samples);

    const done = processor.process(Float64Array.from(samples));

    expect({ done, sweeps: processor.sweeps }).toEqual({ done: false, sweeps: 1 });
  });

  it("should sweep the same samples again after a reset", () => {
    const processor = createSpectrumProcessor(SIZE);
    const samples = tones([{ bin: 200, amplitude: 2 }]);
    processor.process(samples);
    processor.reset();

    const done = processor.process(samples);

    expect(done).toBe(true);
  });

  it("should start again after a reset", () => {
    const processor = createSpectrumProcessor(SIZE);
    processor.process(tones([{ bin: 200, amplitude: 2 }]));

    processor.reset();

    expect([processor.sweeps, processor.power[200]]).toEqual([0, 0]);
  });
});

describe("estimateTone", () => {
  it("should place a tone between two bins", () => {
    const processor = createSpectrumProcessor(SIZE);
    processor.process(tones([{ bin: 200.3, amplitude: 2 }]));

    const tone = estimateTone(processor.power, 200, "hann");

    expect(Math.abs(tone.bin - 200.3)).toBeLessThan(0.02);
  });

  it("should read the power of a tone between two bins without scalloping loss", () => {
    const processor = createSpectrumProcessor(SIZE);
    processor.process(tones([{ bin: 200.5, amplitude: 2 }]));

    const tone = estimateTone(processor.power, 200, "hann");

    expect(Math.abs(tone.power - 2)).toBeLessThan(0.02);
  });

  it("should report no power for silence", () => {
    const tone = estimateTone(new Float32Array(64), 20, "hann");

    expect(tone).toEqual({ bin: 20, power: 0 });
  });
});

describe("measureSpectrum", () => {
  const options = { sampleRate: SAMPLE_RATE, size: SIZE };

  function measured(samples: Float64Array): ReturnType<typeof measureSpectrum> {
    const processor = createSpectrumProcessor(SIZE);
    processor.process(samples);
    return measureSpectrum(processor.power, options);
  }

  it("should find the frequency of a tone between two bins", () => {
    const { frequency } = measured(tones([{ bin: 200.3, amplitude: 1 }]));

    // Within a fiftieth of a bin
    expect(Math.abs((frequency ?? 0) - (200.3 * SAMPLE_RATE) / SIZE)).toBeLessThan(0.25);
  });

  it("should read the level as RMS", () => {
    const { level } = measured(tones([{ bin: 200.3, amplitude: 1 }]));

    expect(level).toBeCloseTo(Math.SQRT1_2, 2);
  });

  it("should add harmonics into THD as a root sum of squares", () => {
    // A second harmonic at 10 % and a third at 5 %
    const samples = tones([
      { bin: 100.3, amplitude: 1 },
      { bin: 200.6, amplitude: 0.1 },
      { bin: 300.9, amplitude: 0.05 },
    ]);

    const { thd } = measured(samples);

    expect(thd).toBeCloseTo(Math.hypot(0.1, 0.05), 3);
  });

  it("should leave THD empty when no harmonic fits below Nyquist", () => {
    // A tone above a quarter of the sample rate
    const samples = tones([{ bin: 1300, amplitude: 1 }]);

    const { thd } = measured(samples);

    expect(thd).toBeNull();
  });

  it("should measure signal to noise against white noise", () => {
    // A 1 V tone in uniform noise of ±0.1 V, whose variance is 0.1² / 3
    const samples = add(tones([{ bin: 200.3, amplitude: 1 }]), whiteNoise(0.1));
    const expected = 10 * Math.log10(0.5 / (0.01 / 3));

    const { snr } = measured(samples);

    expect(Math.abs((snr ?? 0) - expected)).toBeLessThan(0.5);
  });

  it("should not count the leakage of a tone between two bins as noise", () => {
    // Noise 30 dB under the Hann sidelobes of the tone, which peak near -31 dB
    const samples = add(tones([{ bin: 200.5, amplitude: 1 }]), whiteNoise(1e-3));
    const expected = 10 * Math.log10(0.5 / (1e-6 / 3));

    const { snr } = measured(samples);

    expect(Math.abs((snr ?? 0) - expected)).toBeLessThan(1);
  });

  it("should not let noise pass as distortion", () => {
    const samples = add(tones([{ bin: 200.3, amplitude: 1 }]), whiteNoise(0.1));

    const { thd } = measured(samples);

    expect(thd).toBeLessThan(0.02);
  });

  it("should find no tone in noise alone", () => {
    const { frequency } = measured(whiteNoise(0.1));

    expect(frequency).toBeNull();
  });

  it("should still report the noise floor of noise alone", () => {
    // Noise whose power spreads evenly over half the FFT size in bins
    const expected = powerToDb((((0.01 / 3) * 2) / SIZE) * noiseBandwidth("hann"));

    const { noiseFloor } = measured(whiteNoise(0.1));

    expect(Math.abs((noiseFloor ?? 0) - expected)).toBeLessThan(0.5);
  });

  it("should measure nothing in silence", () => {
    const { noiseFloor } = measured(new Float64Array(SIZE));

    expect(noiseFloor).toBeNull();
  });
});

describe("findPeaks", () => {
  it("should list peaks strongest first", () => {
    const levels = [-80, -80, -40, -80, -80, -20, -80, -80];

    const peaks = findPeaks(levels);

    expect(peaks.map((p) => p.bin)).toEqual([5, 2]);
  });

  it("should ignore a ripple smaller than the excursion", () => {
    // A second bump only 2 dB above the dip beside the main peak
    const levels = [-80, -30, -33, -31, -80];

    const peaks = findPeaks(levels, { excursion: 6 });

    expect(peaks.map((p) => p.bin)).toEqual([1]);
  });

  it("should ignore peaks under the threshold", () => {
    const levels = [-80, -80, -40, -80, -80, -20, -80, -80];

    const peaks = findPeaks(levels, { threshold: -30 });

    expect(peaks.map((p) => p.bin)).toEqual([5]);
  });

  it("should return no more peaks than asked for", () => {
    const levels = [-80, -80, -40, -80, -80, -20, -80, -80];

    const peaks = findPeaks(levels, { count: 1 });

    expect(peaks).toHaveLength(1);
  });

  it("should find nothing in a flat spectrum", () => {
    expect(findPeaks([-60, -60, -60, -60])).toEqual([]);
  });
});

describe("levelAt", () => {
  it("should read halfway between two bins", () => {
    expect(levelAt([-40, -20], 0.5)).toBe(-30);
  });

  it("should stay on the last bin past the end", () => {
    expect(levelAt([-40, -20], 5)).toBe(-20);
  });
});

describe("frequency scale", () => {
  it("should put the middle of a linear span halfway across", () => {
    expect(frequencyToFraction(5000, 0, 10_000, "linear")).toBe(0.5);
  });

  it("should put the geometric middle of a log span halfway across", () => {
    expect(frequencyToFraction(1000, 100, 10_000, "log")).toBeCloseTo(0.5, 12);
  });

  it.each(["linear", "log"] as const)("should invert the %s scale", (scale) => {
    const fraction = frequencyToFraction(440, 20, 20_000, scale);

    const frequency = fractionToFrequency(fraction, 20, 20_000, scale);

    expect(frequency).toBeCloseTo(440, 9);
  });
});

describe("resolveSpan", () => {
  it("should run from 0 Hz to half the sample rate when nothing is asked for", () => {
    expect(resolveSpan(48_000, 4096, "linear")).toEqual({ min: 0, max: 24_000 });
  });

  it("should start a log axis at the first bin", () => {
    expect(resolveSpan(48_000, 4800, "log").min).toBe(10);
  });

  it("should keep the frequencies it is given", () => {
    expect(resolveSpan(48_000, 4096, "log", 20, 20_000)).toEqual({ min: 20, max: 20_000 });
  });

  it("should cut a span back to half the sample rate", () => {
    expect(resolveSpan(48_000, 4096, "linear", 0, 96_000).max).toBe(24_000);
  });

  it("should stay one bin wide when the frequencies are the wrong way round", () => {
    expect(resolveSpan(48_000, 4800, "linear", 5000, 1000)).toEqual({ min: 990, max: 1000 });
  });
});

describe("zoomSpan", () => {
  it("should halve a linear span about its middle", () => {
    const span = zoomSpan({ min: 0, max: 20_000 }, 0.5, 10_000, "linear");

    expect(span).toEqual({ min: 5000, max: 15_000 });
  });

  it.each(["linear", "log"] as const)(
    "should keep the anchor where it was on a %s axis",
    (scale) => {
      const before = { min: 100, max: 10_000 };
      const place = frequencyToFraction(440, before.min, before.max, scale);

      const after = zoomSpan(before, 0.25, 440, scale);

      expect(frequencyToFraction(440, after.min, after.max, scale)).toBeCloseTo(place, 9);
    },
  );

  it("should narrow a log span by the same ratio at both ends", () => {
    const span = zoomSpan({ min: 100, max: 10_000 }, 0.5, 1000, "log");

    expect(span.max / span.min).toBeCloseTo(10, 9);
  });

  it("should return to the span it started from when zoomed in and back out", () => {
    const start = { min: 2000, max: 6000 };

    const back = zoomSpan(zoomSpan(start, 0.5, 3000, "linear"), 2, 3000, "linear");

    expect(back.max - back.min).toBeCloseTo(4000, 9);
  });

  it("should treat an anchor off the screen as the nearest edge", () => {
    const span = zoomSpan({ min: 1000, max: 2000 }, 0.5, 9000, "linear");

    expect(span).toEqual({ min: 1500, max: 2000 });
  });
});

describe("panSpan", () => {
  const LIMITS = { min: 0, max: 25_000 };

  it("should slide a linear span by a share of its width", () => {
    const span = panSpan({ min: 4000, max: 8000 }, LIMITS, 0.5, "linear");

    expect(span).toEqual({ min: 6000, max: 10_000 });
  });

  it("should slide towards the low end for a negative share", () => {
    const span = panSpan({ min: 4000, max: 8000 }, LIMITS, -0.5, "linear");

    expect(span).toEqual({ min: 2000, max: 6000 });
  });

  it("should stop at the low limit and keep its width", () => {
    const span = panSpan({ min: 1000, max: 5000 }, LIMITS, -0.5, "linear");

    expect(span).toEqual({ min: 0, max: 4000 });
  });

  it("should stop at the high limit and keep its width", () => {
    const span = panSpan({ min: 20_000, max: 24_000 }, LIMITS, 0.5, "linear");

    expect([span.min, span.max]).toEqual([expect.closeTo(21_000, 6), expect.closeTo(25_000, 6)]);
  });

  it("should keep the same ratio from end to end on a log axis", () => {
    const span = panSpan({ min: 100, max: 1000 }, { min: 10, max: 20_000 }, 0.5, "log");

    expect([span.min, span.max / span.min]).toEqual([
      expect.closeTo(100 * Math.sqrt(10), 6),
      expect.closeTo(10, 6),
    ]);
  });
});

describe("clampSpan", () => {
  const LIMITS = { min: 0, max: 25_000 };

  it("should leave a span inside the limits alone", () => {
    expect(clampSpan({ min: 2000, max: 6000 }, LIMITS, 200)).toEqual({ min: 2000, max: 6000 });
  });

  it("should cut a span back to the limits", () => {
    expect(clampSpan({ min: -4000, max: 30_000 }, LIMITS, 200)).toEqual(LIMITS);
  });

  it("should order a span dragged from right to left", () => {
    expect(clampSpan({ min: 6000, max: 2000 }, LIMITS, 200)).toEqual({ min: 2000, max: 6000 });
  });

  it("should widen a span that is too narrow about its middle", () => {
    expect(clampSpan({ min: 4990, max: 5010 }, LIMITS, 200)).toEqual({ min: 4900, max: 5100 });
  });

  it("should keep a widened span inside the limits", () => {
    expect(clampSpan({ min: 24_990, max: 25_000 }, LIMITS, 200)).toEqual({
      min: 24_800,
      max: 25_000,
    });
  });

  it("should never ask for more than the limits hold", () => {
    expect(clampSpan({ min: 100, max: 200 }, { min: 0, max: 150 }, 1000)).toEqual({
      min: 0,
      max: 150,
    });
  });
});

describe("frequencyTicks", () => {
  it("should cut a linear span at round steps", () => {
    const ticks = frequencyTicks(0, 25_000, "linear", 10);

    expect(ticks.map((t) => t.frequency)).toEqual([
      2500, 5000, 7500, 10_000, 12_500, 15_000, 17_500, 20_000, 22_500,
    ]);
  });

  it("should keep to round numbers on a span that starts and ends anywhere", () => {
    const ticks = frequencyTicks(2270, 5750, "linear", 10);

    expect(ticks.map((t) => t.frequency)).toEqual([2500, 3000, 3500, 4000, 4500, 5000, 5500]);
  });

  it("should label the even steps of a span that starts and ends anywhere", () => {
    const ticks = frequencyTicks(2270, 5750, "linear", 10);

    expect(ticks.filter((t) => t.labelled).map((t) => t.frequency)).toEqual([3000, 4000, 5000]);
  });

  it("should give a narrow log span round steps", () => {
    const ticks = frequencyTicks(4900, 5100, "log", 10);

    expect(ticks.map((t) => t.frequency)).toEqual([
      4920, 4940, 4960, 4980, 5000, 5020, 5040, 5060, 5080,
    ]);
  });

  it("should label every second linear division", () => {
    const ticks = frequencyTicks(0, 25_000, "linear", 10);

    expect(ticks.filter((t) => t.labelled).map((t) => t.frequency)).toEqual([
      5000, 10_000, 15_000, 20_000,
    ]);
  });

  it("should mark the decades of a log span as major", () => {
    const ticks = frequencyTicks(10, 100_000, "log");

    expect(ticks.filter((t) => t.major).map((t) => t.frequency)).toEqual([100, 1000, 10_000]);
  });

  it("should label 2 and 5 as well when a log span is short", () => {
    const ticks = frequencyTicks(100, 2000, "log");

    expect(ticks.filter((t) => t.labelled).map((t) => t.frequency)).toEqual([200, 500, 1000]);
  });
});

describe("formatFrequencyTick", () => {
  it.each([
    [500, "500"],
    [2500, "2.5k"],
    [12_500, "12.5k"],
    [20_020, "20.02k"],
    [1_000_000, "1M"],
  ])("should write %d as %s", (frequency, text) => {
    expect(formatFrequencyTick(frequency)).toBe(text);
  });
});
