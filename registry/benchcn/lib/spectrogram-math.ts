// benchcn.dev · spectrogram
// The waterfall behind the spectrogram: how many rows it keeps, when the next one is due, the
// sweeps it remembers, and how a row of levels becomes a row of pixels. No DOM, so it is tested
// on its own.
import { colorIndex } from "@/registry/benchcn/lib/color-maps";
import {
  fractionToFrequency,
  type FrequencyScale,
  type FrequencySpan,
  levelAt,
} from "@/registry/benchcn/lib/spectrum-math";

const ROWS_PER_SECOND = 60;
const MAX_ROWS = 512;
/** Levels kept across the whole history: 8 MB of them, so a long FFT gets fewer rows. */
const MAX_CELLS = 2 ** 21;
const TICK_STEPS = [1, 2, 5, 10];

/** Rows kept for a screen that holds `seconds`: one per frame at 60 Hz, and no more than 512. */
export function historyRows(seconds: number, bins: number): number {
  const affordable = Math.floor(MAX_CELLS / bins);
  return Math.max(1, Math.min(MAX_ROWS, affordable, Math.round(seconds * ROWS_PER_SECOND)));
}

/**
 * Rows that came due between two times in milliseconds. They sit on a grid of `interval`, so a
 * late frame is made up by the next one and the waterfall keeps time.
 */
export function rowsDue(last: number, now: number, interval: number): number {
  return Math.max(0, Math.floor(now / interval) - Math.floor(last / interval));
}

export type SpectrogramHistory = {
  readonly rows: number;
  readonly bins: number;
  /** Rows added so far, up to `rows`. */
  readonly length: number;
  /** Adds `count` rows on top, all with the same levels. `null` adds rows nothing was measured in. */
  push(levels: ArrayLike<number> | null, count?: number): void;
  /** The row `age` rows under the newest. Null where nothing was measured or nothing is kept. */
  row(age: number): Float32Array | null;
};

/** The last `rows` sweeps, newest first, in one block of memory that is never reallocated. */
export function createSpectrogramHistory(rows: number, bins: number): SpectrogramHistory {
  const levels = new Float32Array(rows * bins);
  const measured = new Uint8Array(rows);
  let newest = 0;
  let length = 0;

  return {
    rows,
    bins,
    get length() {
      return length;
    },
    push(row, count = 1) {
      for (let i = 0; i < Math.min(count, rows); i += 1) {
        newest = (newest + rows - 1) % rows;
        measured[newest] = row ? 1 : 0;
        if (row) levels.set(row, newest * bins);
        length = Math.min(rows, length + 1);
      }
    },
    row(age) {
      if (age < 0 || age >= length) return null;
      const index = (newest + age) % rows;
      return measured[index] ? levels.subarray(index * bins, (index + 1) * bins) : null;
    },
  };
}

/**
 * The fractional bin at each edge of the screen's pixel columns, one more than there are columns,
 * for a span on a linear or log axis.
 */
export function columnEdges(
  columns: number,
  span: FrequencySpan,
  scale: FrequencyScale,
  resolution: number,
  bins: number,
): Float64Array {
  const edges = new Float64Array(columns + 1);
  for (let edge = 0; edge <= columns; edge += 1) {
    const frequency = fractionToFrequency(edge / columns, span.min, span.max, scale);
    edges[edge] = Math.min(bins - 1, Math.max(0, frequency / resolution));
  }
  return edges;
}

/**
 * The level one column shows: the highest point of the spectrum between its two edges, as the
 * positive peak detector of a bench analyzer reads it, so a narrow tone keeps its colour however
 * many bins share the column. The spectrum between two bins is the straight line through them.
 */
export function columnLevel(
  levels: ArrayLike<number>,
  edges: Float64Array,
  column: number,
): number {
  const from = edges[column];
  const to = edges[column + 1];
  let highest = Math.max(levelAt(levels, from), levelAt(levels, to));
  for (let bin = Math.ceil(from); bin <= to; bin += 1) highest = Math.max(highest, levels[bin]);
  return highest;
}

/**
 * Paints one row as RGBA into `pixels`, starting at `offset`. `lut` is a table from
 * `createColorLut`, read from `floor` decibels up over `range`. A row nothing was measured in is
 * left transparent.
 */
export function paintRow(
  pixels: Uint8ClampedArray,
  offset: number,
  levels: ArrayLike<number> | null,
  edges: Float64Array,
  lut: Uint8ClampedArray,
  floor: number,
  range: number,
): void {
  const count = edges.length - 1;
  if (!levels) {
    pixels.fill(0, offset, offset + count * 4);
    return;
  }
  for (let column = 0; column < count; column += 1) {
    const from = colorIndex(columnLevel(levels, edges, column), floor, range) * 4;
    const to = offset + column * 4;
    pixels[to] = lut[from];
    pixels[to + 1] = lut[from + 1];
    pixels[to + 2] = lut[from + 2];
    pixels[to + 3] = lut[from + 3];
  }
}

export type SpectrogramOrientation = "vertical" | "horizontal";

/** Fractions of the span from low to high, and of the history from newest to oldest. */
export type HistoryPoint = { frequency: number; age: number };

/** Fractions of the screen from the left and from the top. */
export type ScreenPoint = { x: number; y: number };

/**
 * Where a point of the history sits on the screen. Vertical runs frequency across with the newest
 * row on top. Horizontal runs time across with the newest on the right and frequency up the side.
 */
export function toScreen(point: HistoryPoint, orientation: SpectrogramOrientation): ScreenPoint {
  return orientation === "horizontal"
    ? { x: 1 - point.age, y: 1 - point.frequency }
    : { x: point.frequency, y: point.age };
}

export function fromScreen(point: ScreenPoint, orientation: SpectrogramOrientation): HistoryPoint {
  return orientation === "horizontal"
    ? { frequency: 1 - point.y, age: 1 - point.x }
    : { frequency: point.x, age: point.y };
}

/** Seconds to label along the time axis: steps of 1, 2 or 5, at most `count` of them, ends left out. */
export function timeTicks(seconds: number, count = 6): number[] {
  const raw = seconds / count;
  const decade = 10 ** Math.floor(Math.log10(raw));
  const step = (TICK_STEPS.find((m) => m * decade >= raw * (1 - 1e-9)) ?? 10) * decade;
  const ticks: number[] = [];
  for (let i = 1; i * step < seconds * (1 - 1e-9); i += 1) {
    ticks.push(Number((i * step).toPrecision(12)));
  }
  return ticks;
}
