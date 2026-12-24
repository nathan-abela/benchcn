// benchcn.dev · thermal-grid
// The numbers behind the thermal grid: what a frame holds, the range its colours cover, which cell
// sits under a point, and how a coarse frame is blended into a smooth picture. No DOM, so it is
// tested on its own.
import { colorIndex } from "@/registry/benchcn/lib/color-maps";

/** A cell of the grid, counted from 0 at the top left. */
export type ThermalCell = { row: number; column: number };

export type ThermalStats = {
  min: number;
  max: number;
  mean: number;
  /** Index into the frame of the hottest cell. */
  hottest: number;
};

export type ThermalRange = { min: number; max: number };

/** The narrowest range the colours cover, so a frame at one temperature is not all noise. */
const MIN_SPAN = 1;
/** Pixels along the longer side of the picture a smooth frame is blended up to. */
const SMOOTH_PIXELS = 256;

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

/**
 * Copies the first `cells` values of a frame into `out` and returns whether any of them changed.
 * A cell that is not a number becomes one with no reading. Written straight into a typed array,
 * the `null` JSON sends for a missing value would read as 0.
 */
export function copyFrame(
  frame: ArrayLike<number | null>,
  cells: number,
  out: Float32Array,
): boolean {
  let changed = false;
  for (let i = 0; i < cells; i += 1) {
    const value = frame[i];
    const next = typeof value === "number" ? Math.fround(value) : Number.NaN;
    if (!Object.is(next, out[i])) changed = true;
    out[i] = next;
  }
  return changed;
}

/**
 * Minimum, maximum, mean and hottest cell of the first `cells` values. A cell that is not a
 * finite number, which is how a dead pixel arrives, is left out. Null when no cell has a reading.
 */
export function frameStats(frame: ArrayLike<number>, cells: number): ThermalStats | null {
  let min = Number.POSITIVE_INFINITY;
  let max = Number.NEGATIVE_INFINITY;
  let sum = 0;
  let count = 0;
  let hottest = -1;
  for (let i = 0; i < cells; i += 1) {
    const value = frame[i];
    if (!Number.isFinite(value)) continue;
    if (value < min) min = value;
    if (value > max) {
      max = value;
      hottest = i;
    }
    sum += value;
    count += 1;
  }
  return count === 0 ? null : { min, max, mean: sum / count, hottest };
}

/**
 * The range the colour map covers. An end that is not given follows the frame, and a range
 * narrower than one unit is widened about its middle.
 */
export function colorRange(stats: ThermalStats | null, min?: number, max?: number): ThermalRange {
  const low = min ?? stats?.min ?? 0;
  const high = max ?? stats?.max ?? low;
  if (high - low >= MIN_SPAN) return { min: low, max: high };
  const middle = (low + high) / 2;
  return { min: middle - MIN_SPAN / 2, max: middle + MIN_SPAN / 2 };
}

export function cellIndex(cell: ThermalCell, columns: number): number {
  return cell.row * columns + cell.column;
}

export function cellOf(index: number, columns: number): ThermalCell {
  return { row: Math.floor(index / columns), column: index % columns };
}

/** The cell under a point of the screen, `x` and `y` running from 0 at the top left to 1. */
export function cellAt(x: number, y: number, rows: number, columns: number): ThermalCell {
  return {
    row: clamp(Math.floor(y * rows), 0, rows - 1),
    column: clamp(Math.floor(x * columns), 0, columns - 1),
  };
}

/** The cell `step` away, stopping at the edges of the grid. */
export function moveCell(
  cell: ThermalCell,
  step: { x: number; y: number },
  rows: number,
  columns: number,
): ThermalCell {
  return {
    row: clamp(cell.row + step.y, 0, rows - 1),
    column: clamp(cell.column + step.x, 0, columns - 1),
  };
}

/**
 * Copies a frame into `out` the way the screen shows it: `mirror` swaps left and right, `flip`
 * swaps top and bottom, and both together turn it half a turn.
 */
export function orientFrame(
  frame: ArrayLike<number>,
  rows: number,
  columns: number,
  mirror: boolean,
  flip: boolean,
  out: Float32Array,
): Float32Array {
  for (let row = 0; row < rows; row += 1) {
    const from = (flip ? rows - 1 - row : row) * columns;
    for (let column = 0; column < columns; column += 1) {
      out[row * columns + column] = frame[from + (mirror ? columns - 1 - column : column)];
    }
  }
  return out;
}

/** How many pixels a smooth picture gives each cell along one side. */
export function smoothScale(rows: number, columns: number): number {
  return Math.max(1, Math.floor(SMOOTH_PIXELS / Math.max(rows, columns)));
}

/**
 * Blends a frame up to `scale` values per cell each way, in a straight line between the middles
 * of neighbouring cells. Values are blended, not colours, so a point between a cold cell and a
 * hot one passes through every colour of the map on the way. A cell with no reading stays empty
 * and takes no part in its neighbours.
 */
export function upsample(
  frame: ArrayLike<number>,
  rows: number,
  columns: number,
  scale: number,
  out: Float32Array,
): Float32Array {
  const width = columns * scale;
  const height = rows * scale;
  for (let y = 0; y < height; y += 1) {
    const sourceY = clamp((y + 0.5) / scale - 0.5, 0, rows - 1);
    const top = Math.max(0, Math.min(rows - 2, Math.floor(sourceY)));
    const down = sourceY - top;
    for (let x = 0; x < width; x += 1) {
      const sourceX = clamp((x + 0.5) / scale - 0.5, 0, columns - 1);
      const left = Math.max(0, Math.min(columns - 2, Math.floor(sourceX)));
      const across = sourceX - left;
      const nearest = frame[Math.round(sourceY) * columns + Math.round(sourceX)];
      let sum = 0;
      let weight = 0;
      for (let corner = 0; corner < 4; corner += 1) {
        const right = corner % 2;
        const below = corner >> 1;
        const share = (right ? across : 1 - across) * (below ? down : 1 - down);
        if (share === 0) continue;
        const value = frame[(top + below) * columns + left + right];
        if (!Number.isFinite(value)) continue;
        sum += value * share;
        weight += share;
      }
      out[y * width + x] = Number.isFinite(nearest) ? sum / weight : Number.NaN;
    }
  }
  return out;
}

/**
 * Paints `count` values as RGBA through the lookup table. A value with no reading is left
 * transparent, so the screen shows through.
 */
export function paintFrame(
  pixels: Uint8ClampedArray,
  values: ArrayLike<number>,
  count: number,
  lut: Uint8ClampedArray,
  range: ThermalRange,
): void {
  const span = range.max - range.min;
  for (let i = 0; i < count; i += 1) {
    const value = values[i];
    const at = i * 4;
    if (!Number.isFinite(value)) {
      pixels[at + 3] = 0;
      continue;
    }
    const entry = colorIndex(value, range.min, span) * 4;
    pixels[at] = lut[entry];
    pixels[at + 1] = lut[entry + 1];
    pixels[at + 2] = lut[entry + 2];
    pixels[at + 3] = 255;
  }
}
