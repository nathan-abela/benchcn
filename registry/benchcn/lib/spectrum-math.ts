// benchcn.dev · spectrum-math
// The maths behind the spectrum analyzer and the spectrogram: window functions, a radix-2 FFT,
// power averaging, peak search, the tone measurements (THD, SNR, SINAD) and the frequency axis.
// No DOM, so it is tested on its own.
//
// Window coefficients, each checked against the document named.
// Hamming and the 4-term, -92 dB Blackman-Harris: F. J. Harris, "On the use of windows for
// harmonic analysis with the discrete Fourier transform", Proc. IEEE vol. 66 no. 1, January 1978,
// eq. 30b on p. 62 and the table on p. 65. https://doi.org/10.1109/PROC.1978.10837
// Flat top: scipy.signal.windows.flattop and MATLAB flattopwin, which print the same five values
// and credit D'Antona and Ferrero, "Digital Signal Processing for Measurement Systems", Springer
// 2006, p. 70. The book itself was not consulted.
export type WindowFunction = "rectangular" | "hann" | "hamming" | "blackman-harris" | "flat-top";

/** Cosine-sum terms: `w[n] = a0 - a1 cos(2πn/N) + a2 cos(4πn/N) - ...` */
const WINDOW_TERMS: Record<WindowFunction, number[]> = {
  rectangular: [1],
  hann: [0.5, 0.5],
  hamming: [0.54, 0.46],
  "blackman-harris": [0.35875, 0.48829, 0.14128, 0.01168],
  "flat-top": [0.21557895, 0.41663158, 0.277263158, 0.083578947, 0.006947368],
};

const TAU = Math.PI * 2;
const MIN_FFT_SIZE = 64;
const MAX_FFT_SIZE = 65_536;
/** Stands in for zero power, so silence reads -300 dB instead of minus infinity. */
const POWER_FLOOR = 1e-30;
/** A bin must stand this far above the average noise to count as a tone and not as noise. */
const TONE_MARGIN = 10 ** 1.2;

/** The periodic form, which is the one that suits spectral analysis. */
export function windowCoefficients(kind: WindowFunction, size: number): Float64Array {
  const terms = WINDOW_TERMS[kind];
  const out = new Float64Array(size);
  for (let n = 0; n < size; n += 1) {
    let value = 0;
    for (let k = 0; k < terms.length; k += 1) {
      value += (k % 2 === 0 ? 1 : -1) * terms[k] * Math.cos((TAU * k * n) / size);
    }
    out[n] = value;
  }
  return out;
}

/** Bins from the centre of a tone to the edge of its main lobe. */
export function mainLobeBins(kind: WindowFunction): number {
  return WINDOW_TERMS[kind].length;
}

/**
 * Equivalent noise bandwidth in bins: how much wider than one bin the window makes each filter.
 * Multiply by `sampleRate / size` for the resolution bandwidth in hertz.
 */
export function noiseBandwidth(kind: WindowFunction): number {
  const [a0, ...rest] = WINDOW_TERMS[kind];
  const squares = rest.reduce((sum, a) => sum + a * a, 0);
  return (a0 * a0 + squares / 2) / (a0 * a0);
}

export function nearestPowerOfTwo(size: number): number {
  const safe = Number.isFinite(size) ? size : MIN_FFT_SIZE;
  const clamped = Math.min(MAX_FFT_SIZE, Math.max(MIN_FFT_SIZE, safe));
  return 2 ** Math.round(Math.log2(clamped));
}

export type Fft = {
  readonly size: number;
  /** Forward transform in place. */
  transform(re: Float64Array, im: Float64Array): void;
};

/** An iterative radix-2 FFT with its bit-reversal and twiddle tables built once. */
export function createFft(size: number): Fft {
  if (!Number.isInteger(size) || size < 2 || (size & (size - 1)) !== 0) {
    throw new RangeError("FFT size must be a power of two.");
  }
  const bits = Math.round(Math.log2(size));
  const reversed = new Uint32Array(size);
  for (let i = 0; i < size; i += 1) {
    let r = 0;
    for (let b = 0; b < bits; b += 1) r |= ((i >> b) & 1) << (bits - 1 - b);
    reversed[i] = r;
  }
  const cos = new Float64Array(size / 2);
  const sin = new Float64Array(size / 2);
  for (let k = 0; k < size / 2; k += 1) {
    cos[k] = Math.cos((TAU * k) / size);
    sin[k] = Math.sin((TAU * k) / size);
  }

  return {
    size,
    transform(re, im) {
      for (let i = 0; i < size; i += 1) {
        const j = reversed[i];
        if (j <= i) continue;
        const r = re[i];
        re[i] = re[j];
        re[j] = r;
        const m = im[i];
        im[i] = im[j];
        im[j] = m;
      }
      for (let half = 1; half < size; half *= 2) {
        const stride = size / (half * 2);
        for (let start = 0; start < size; start += half * 2) {
          for (let k = 0; k < half; k += 1) {
            const wr = cos[k * stride];
            const wi = -sin[k * stride];
            const a = start + k;
            const b = a + half;
            const tr = re[b] * wr - im[b] * wi;
            const ti = re[b] * wi + im[b] * wr;
            re[b] = re[a] - tr;
            im[b] = im[a] - ti;
            re[a] += tr;
            im[a] += ti;
          }
        }
      }
    },
  };
}

export function powerToDb(power: number): number {
  return 10 * Math.log10(Math.max(power, POWER_FLOOR));
}

export function dbToPower(db: number): number {
  return 10 ** (db / 10);
}

export type SweepOptions = {
  /** Sweeps averaged together, as power. 1 turns averaging off. */
  averages?: number;
  /** Keep the highest level each bin has reached in `held`. */
  maxHold?: boolean;
};

export type SpectrumProcessor = {
  readonly size: number;
  /** `size / 2 + 1`: DC up to and including Nyquist. */
  readonly bins: number;
  /** Mean square per bin, scaled so a tone reads its own RMS squared whatever the window. */
  readonly power: Float32Array;
  /** `power` in decibels. */
  readonly levels: Float32Array;
  /** The highest `levels` have been since max hold was switched on. */
  readonly held: Float32Array;
  /** Sweeps taken since the last reset. */
  readonly sweeps: number;
  /**
   * Takes the newest `size` samples. Returns false, and changes nothing, when there are fewer or
   * when they are the ones it took last time, so a source that has stopped is not swept again.
   */
  process(samples: ArrayLike<number>, options?: SweepOptions): boolean;
  reset(): void;
};

/** Windows, transforms and averages one channel, reusing its buffers from sweep to sweep. */
export function createSpectrumProcessor(
  size: number,
  window: WindowFunction = "hann",
): SpectrumProcessor {
  const fft = createFft(size);
  const coefficients = windowCoefficients(window, size);
  const gain = coefficients.reduce((sum, w) => sum + w, 0);
  const bins = size / 2 + 1;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const taken = new Float64Array(size);
  const power = new Float32Array(bins);
  const levels = new Float32Array(bins);
  const held = new Float32Array(bins);
  let sweeps = 0;
  let holding = false;

  return {
    size,
    bins,
    power,
    levels,
    held,
    get sweeps() {
      return sweeps;
    },
    process(samples, { averages = 1, maxHold = false } = {}) {
      if (samples.length < size) return false;
      const offset = samples.length - size;
      let fresh = sweeps === 0;
      let last = 0;
      for (let i = 0; i < size; i += 1) {
        // One sample that is not a number would spread to every bin and never leave the average.
        // It reads as the sample before it.
        const sample = samples[offset + i];
        if (Number.isFinite(sample)) last = sample;
        if (taken[i] !== last) fresh = true;
        taken[i] = last;
      }
      if (!fresh) return false;
      for (let i = 0; i < size; i += 1) {
        re[i] = taken[i] * coefficients[i];
        im[i] = 0;
      }
      fft.transform(re, im);

      sweeps += 1;
      const weight = 1 / Math.min(sweeps, Math.max(1, Math.round(averages)));
      for (let k = 0; k < bins; k += 1) {
        // Every bin but DC and Nyquist also carries the energy of its negative-frequency twin.
        const sides = k === 0 || k === bins - 1 ? 1 : 2;
        const instant = (sides * (re[k] * re[k] + im[k] * im[k])) / (gain * gain);
        power[k] += (instant - power[k]) * weight;
        levels[k] = powerToDb(power[k]);
        held[k] = maxHold && holding ? Math.max(held[k], levels[k]) : levels[k];
      }
      holding = maxHold;
      return true;
    },
    reset() {
      sweeps = 0;
      holding = false;
      power.fill(0);
      levels.fill(0);
      held.fill(0);
    },
  };
}

export type Tone = {
  /** Fractional bin, so `bin * sampleRate / size` is the frequency. */
  bin: number;
  /** Mean square of the tone: its RMS amplitude squared. */
  power: number;
};

/**
 * The bins a tone occupies: its main lobe, then down each skirt for as long as the level keeps
 * falling. Without the skirts a tone between two bins would have its own leakage counted as noise.
 */
function toneSpan(
  power: ArrayLike<number>,
  bin: number,
  window: WindowFunction,
): [from: number, to: number] {
  const half = mainLobeBins(window);
  let from = Math.max(1, bin - half);
  let to = Math.min(power.length - 1, bin + half);
  while (from > 1 && power[from - 1] < power[from]) from -= 1;
  while (to < power.length - 1 && power[to + 1] < power[to]) to += 1;
  return [from, to];
}

/**
 * Reads one tone out of the bins around `bin`. A windowed tone spreads over several bins, so their
 * centroid gives the frequency between bins and their sum, over the noise bandwidth, gives the
 * power with no scalloping loss. `noisePerBin` is taken off first so a weak tone is not flattered
 * by the noise under it.
 */
export function estimateTone(
  power: ArrayLike<number>,
  bin: number,
  window: WindowFunction,
  noisePerBin = 0,
): Tone {
  const [from, to] = toneSpan(power, bin, window);
  let sum = 0;
  let moment = 0;
  for (let k = from; k <= to; k += 1) {
    sum += power[k];
    moment += k * power[k];
  }
  if (!(sum > 0)) return { bin, power: 0 };
  return {
    bin: moment / sum,
    power: Math.max(0, sum - noisePerBin * (to - from + 1)) / noiseBandwidth(window),
  };
}

export type SpectrumMeasurements = {
  /** Frequency of the strongest tone in hertz, or null when nothing stands out of the noise. */
  frequency: number | null;
  /** RMS amplitude of that tone, in the unit of the samples. */
  level: number | null;
  /** Harmonic distortion as a ratio of the fundamental. Null when no harmonic fits below Nyquist. */
  thd: number | null;
  /** Signal to noise in decibels. */
  snr: number | null;
  /** Signal to noise and distortion in decibels. */
  sinad: number | null;
  /** Average noise in one bin, in decibels. */
  noiseFloor: number | null;
};

export type MeasureOptions = {
  sampleRate: number;
  size: number;
  window?: WindowFunction;
  /** Highest harmonic counted into THD. Harmonics above Nyquist are left out, not folded back. */
  harmonics?: number;
};

const NO_MEASUREMENTS: SpectrumMeasurements = {
  frequency: null,
  level: null,
  thd: null,
  snr: null,
  sinad: null,
  noiseFloor: null,
};

const FREE = 0;
const TAKEN = 1;

/**
 * Finds the strongest tone, sets its harmonics and DC aside, and calls everything left noise.
 * The noise in the bins that were set aside is assumed to match the average of the rest.
 */
export function measureSpectrum(
  power: ArrayLike<number>,
  options: MeasureOptions,
): SpectrumMeasurements {
  const { sampleRate, size, window = "hann", harmonics = 10 } = options;
  const bins = power.length;
  const half = mainLobeBins(window);
  const first = half + 1;

  let peak = -1;
  let peakPower = 0;
  for (let k = first; k < bins - 1; k += 1) {
    if (power[k] > peakPower) {
      peakPower = power[k];
      peak = k;
    }
  }
  if (peak < 0) return NO_MEASUREMENTS;

  const owner = new Uint8Array(bins);
  const claim = (centre: number) => {
    const [from, to] = toneSpan(power, centre, window);
    owner.fill(TAKEN, from, to + 1);
  };
  claim(peak);
  const fundamentalBin = estimateTone(power, peak, window).bin;
  const harmonicBins: number[] = [];
  for (let h = 2; h <= harmonics; h += 1) {
    const centre = Math.round(h * fundamentalBin);
    if (centre + half >= bins - 1) break;
    harmonicBins.push(centre);
    claim(centre);
  }

  let noiseSum = 0;
  let noiseCount = 0;
  for (let k = first; k < bins - 1; k += 1) {
    if (owner[k] !== FREE) continue;
    noiseSum += power[k];
    noiseCount += 1;
  }
  const noisePerBin = noiseCount > 0 ? noiseSum / noiseCount : 0;
  const noiseFloor = powerToDb(noisePerBin);
  if (peakPower < noisePerBin * TONE_MARGIN) return { ...NO_MEASUREMENTS, noiseFloor };

  const fundamental = estimateTone(power, peak, window, noisePerBin);
  if (!(fundamental.power > 0)) return { ...NO_MEASUREMENTS, noiseFloor };
  const distortion = harmonicBins.reduce(
    (sum, centre) => sum + estimateTone(power, centre, window, noisePerBin).power,
    0,
  );
  const noise = (noisePerBin * (bins - 1 - first)) / noiseBandwidth(window);

  return {
    frequency: (fundamental.bin * sampleRate) / size,
    level: Math.sqrt(fundamental.power),
    thd: harmonicBins.length > 0 ? Math.sqrt(distortion / fundamental.power) : null,
    snr: noise > 0 ? 10 * Math.log10(fundamental.power / noise) : null,
    sinad:
      noise + distortion > 0 ? 10 * Math.log10(fundamental.power / (noise + distortion)) : null,
    noiseFloor,
  };
}

export type SpectrumPeak = {
  bin: number;
  /** Level of that bin in decibels. */
  level: number;
};

export type PeakOptions = {
  count?: number;
  /** Peaks below this level are ignored. */
  threshold?: number;
  /** A peak must fall away by this many decibels on both sides before anything higher appears. */
  excursion?: number;
  from?: number;
  to?: number;
};

/** Local maxima of `levels` that pass the excursion test, strongest first. */
export function findPeaks(levels: ArrayLike<number>, options: PeakOptions = {}): SpectrumPeak[] {
  const {
    count = 8,
    threshold = Number.NEGATIVE_INFINITY,
    excursion = 6,
    from = 1,
    to = levels.length - 2,
  } = options;
  const first = Math.max(1, Math.ceil(from));
  const last = Math.min(levels.length - 2, Math.floor(to));
  const peaks: SpectrumPeak[] = [];

  for (let k = first; k <= last; k += 1) {
    const level = levels[k];
    if (level < threshold || level <= levels[k - 1] || level < levels[k + 1]) continue;
    if (!fallsAway(levels, k, -1, excursion) || !fallsAway(levels, k, 1, excursion)) continue;
    peaks.push({ bin: k, level });
  }

  return peaks.sort((a, b) => b.level - a.level).slice(0, count);
}

function fallsAway(
  levels: ArrayLike<number>,
  peak: number,
  direction: 1 | -1,
  excursion: number,
): boolean {
  for (let k = peak + direction; k >= 0 && k < levels.length; k += direction) {
    if (levels[k] > levels[peak]) return false;
    if (levels[k] <= levels[peak] - excursion) return true;
  }
  return true;
}

/** Level at a fractional bin, read off the straight line between its two neighbours. */
export function levelAt(levels: ArrayLike<number>, bin: number): number {
  const clamped = Math.min(levels.length - 1, Math.max(0, bin));
  const below = Math.floor(clamped);
  const above = Math.min(levels.length - 1, below + 1);
  return levels[below] + (levels[above] - levels[below]) * (clamped - below);
}

export type FrequencyScale = "linear" | "log";

/** Where a frequency sits across the screen, 0 at the left edge and 1 at the right. */
export function frequencyToFraction(
  frequency: number,
  min: number,
  max: number,
  scale: FrequencyScale,
): number {
  if (scale === "log") return Math.log(frequency / min) / Math.log(max / min);
  return (frequency - min) / (max - min);
}

export function fractionToFrequency(
  fraction: number,
  min: number,
  max: number,
  scale: FrequencyScale,
): number {
  if (scale === "log") return min * (max / min) ** fraction;
  return min + (max - min) * fraction;
}

export type FrequencySpan = { min: number; max: number };

/**
 * The span a screen shows when nothing is zoomed: `minFrequency` to `maxFrequency`, cut back to
 * what the FFT resolves and kept at least one bin wide.
 */
export function resolveSpan(
  sampleRate: number,
  fftSize: number,
  scale: FrequencyScale,
  minFrequency?: number,
  maxFrequency?: number,
): FrequencySpan {
  const resolution = sampleRate / fftSize;
  const nyquist = sampleRate / 2;
  // A log axis has no zero, so it starts at the first bin.
  const floor = scale === "log" ? resolution : 0;
  const max = Math.min(nyquist, Math.max(floor + resolution, maxFrequency ?? nyquist));
  return { min: Math.min(max - resolution, Math.max(floor, minFrequency ?? floor)), max };
}

/**
 * Stretches a span about one of its frequencies, which keeps its place on the screen. A factor
 * under 1 zooms in. The result can run past the ends of the axis: pass it through `clampSpan`.
 */
export function zoomSpan(
  span: FrequencySpan,
  factor: number,
  anchor: number,
  scale: FrequencyScale,
): FrequencySpan {
  const at = Math.min(1, Math.max(0, frequencyToFraction(anchor, span.min, span.max, scale)));
  return {
    min: fractionToFrequency(at - at * factor, span.min, span.max, scale),
    max: fractionToFrequency(at + (1 - at) * factor, span.min, span.max, scale),
  };
}

/**
 * Slides a span along the axis by `fraction` of its own width, a negative one towards the low
 * end. It stops at the limits and takes up the same share of the axis as before.
 */
export function panSpan(
  span: FrequencySpan,
  limits: FrequencySpan,
  fraction: number,
  scale: FrequencyScale,
): FrequencySpan {
  const from = frequencyToFraction(span.min, limits.min, limits.max, scale);
  const to = frequencyToFraction(span.max, limits.min, limits.max, scale);
  const shift = Math.min(1 - to, Math.max(-from, (to - from) * fraction));
  return {
    min: fractionToFrequency(from + shift, limits.min, limits.max, scale),
    max: fractionToFrequency(to + shift, limits.min, limits.max, scale),
  };
}

/** Cuts a span back to the limits of the axis, and widens it about its middle to `minWidth`. */
export function clampSpan(
  span: FrequencySpan,
  limits: FrequencySpan,
  minWidth: number,
): FrequencySpan {
  const min = Math.max(limits.min, Math.min(span.min, span.max));
  const max = Math.min(limits.max, Math.max(span.min, span.max));
  const width = Math.min(minWidth, limits.max - limits.min);
  if (max - min >= width) return { min, max };
  const start = Math.min(limits.max - width, Math.max(limits.min, (min + max) / 2 - width / 2));
  return { min: start, max: start + width };
}

export type FrequencyTick = { frequency: number; major: boolean; labelled: boolean };

const ROUND_STEPS = [1, 2, 2.5, 5, 10];
/** A log span narrower than this ratio has too few 1 to 9 lines to read, so it gets round steps. */
const LOG_TICK_RATIO = 3;

function roundStep(raw: number): number {
  const decade = 10 ** Math.floor(Math.log10(raw));
  return (ROUND_STEPS.find((m) => m * decade >= raw * (1 - 1e-9)) ?? 10) * decade;
}

/**
 * Grid lines for the frequency axis. Linear spans get a line at every round step, about
 * `divisions` of them, with every second one labelled, so a zoomed span still reads in round
 * numbers. Log spans get a line at 1 to 9 in every decade, labelled at the decades, and at 2 and 5
 * as well when fewer than two decades are on screen.
 */
export function frequencyTicks(
  min: number,
  max: number,
  scale: FrequencyScale,
  divisions = 10,
): FrequencyTick[] {
  const ticks: FrequencyTick[] = [];
  if (scale === "linear" || max / min < LOG_TICK_RATIO) {
    const step = roundStep((max - min) / divisions);
    for (let i = Math.floor(min / step) + 1; i * step < max; i += 1) {
      const frequency = Number((i * step).toPrecision(12));
      ticks.push({ frequency, major: false, labelled: i % 2 === 0 });
    }
    return ticks;
  }

  const decades = Math.log10(max / min);
  for (let exponent = Math.floor(Math.log10(min)); 10 ** exponent < max; exponent += 1) {
    for (let digit = 1; digit <= 9; digit += 1) {
      const frequency = Number((digit * 10 ** exponent).toPrecision(1));
      if (frequency <= min || frequency >= max) continue;
      const major = digit === 1;
      ticks.push({
        frequency,
        major,
        labelled: major || (decades < 2 && (digit === 2 || digit === 5)),
      });
    }
  }
  return ticks;
}

/** A short axis label: 500, 2.5k, 1M. Six digits, so the steps of a zoomed span stay apart. */
export function formatFrequencyTick(frequency: number): string {
  const trim = (value: number) => String(Number(value.toPrecision(6)));
  if (frequency >= 1e6) return `${trim(frequency / 1e6)}M`;
  if (frequency >= 1e3) return `${trim(frequency / 1e3)}k`;
  return trim(frequency);
}
