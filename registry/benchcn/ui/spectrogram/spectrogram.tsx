// benchcn.dev · spectrogram
// A working spectrogram: FFT sweeps painted through a colour map, as a waterfall with the newest
// on top or with time running across, with a linear or log frequency axis, a time axis, a colour
// scale in decibels and a cursor that reads frequency, time and level. Canvas 2D, drawn at device
// pixel ratio.
import {
  type ComponentProps,
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { cn } from "@/lib/utils";
import { type CanvasFrame, useCanvas } from "@/registry/benchcn/hooks/use-canvas";
import { type ColorMap, colorMapStops, createColorLut } from "@/registry/benchcn/lib/color-maps";
import {
  INSTRUMENT_FRAME,
  InstrumentLabel,
  Readout as ReadoutCell,
} from "@/registry/benchcn/lib/instrument";
import {
  columnEdges,
  createSpectrogramHistory,
  fromScreen,
  historyRows,
  paintRow,
  rowsDue,
  type SpectrogramHistory,
  type SpectrogramOrientation,
  timeTicks,
  toScreen,
} from "@/registry/benchcn/lib/spectrogram-math";
import {
  createSpectrumProcessor,
  estimateTone,
  formatFrequencyTick,
  fractionToFrequency,
  type FrequencyScale,
  type FrequencySpan,
  frequencyTicks,
  frequencyToFraction,
  levelAt,
  mainLobeBins,
  nearestPowerOfTwo,
  noiseBandwidth,
  powerToDb,
  resolveSpan,
  type SpectrumProcessor,
  type WindowFunction,
} from "@/registry/benchcn/lib/spectrum-math";
import { formatSi } from "@/registry/benchcn/lib/units";

export type { SpectrogramOrientation };

export type SpectrogramData = ArrayLike<number> | (() => ArrayLike<number>);

export type SpectrogramReading = {
  frequency: number;
  /** Seconds before the newest row. */
  age: number;
  /** Decibels relative to 1 unit RMS. Null where nothing was measured. */
  level: number | null;
};

export type SpectrogramSnapshot = {
  /**
   * False until the signal has handed over enough samples for one FFT, and again once it has
   * gone two seconds without a new sample.
   */
  ready: boolean;
  /** The strongest tone of the newest row, inside the span. */
  peak: SpectrogramReading | null;
  /** What the cursor reads, once it has been placed. */
  cursor: SpectrogramReading | null;
};

export type WaterfallRootProps = ComponentProps<"div"> & {
  /** Samples, newest last. Pass a function to let the spectrogram pull fresh samples for every row. */
  data: SpectrogramData;
  sampleRate: number;
  /** Unit of the samples. Levels are decibels relative to 1 of it RMS, so volts read in dBV. */
  unit?: string;
  /** FFT length in samples. Rounded to a power of two. */
  fftSize?: number;
  window?: WindowFunction;
  frequencyScale?: FrequencyScale;
  /** Low end of the frequency axis in hertz. */
  minFrequency?: number;
  /** High end of the frequency axis in hertz. Defaults to half the sample rate. */
  maxFrequency?: number;
  /** Level at the top of the colour map, in decibels. */
  reference?: number;
  /** Decibels the colour map covers below `reference`. */
  range?: number;
  /** Seconds of history the screen holds. */
  seconds?: number;
  /**
   * `vertical` is a waterfall: frequency across, newest row on top. `horizontal` runs time
   * across, newest on the right, with frequency up the side.
   */
  orientation?: SpectrogramOrientation;
  /** `inferno`, `viridis`, or your own `#rrggbb` stops from the lowest level to the highest. */
  colorMap?: ColorMap;
  running?: boolean;
};

type CursorPosition = { frequency: number; age: number };

type SnapshotStore = {
  get: () => SpectrogramSnapshot;
  subscribe: (listener: () => void) => () => void;
  due: (time: number) => boolean;
  /** Makes the next frame due, for a reading someone is waiting on. */
  hurry: () => void;
  publish: (next: SpectrogramSnapshot, time: number) => void;
};

type WaterfallContextValue = {
  data: SpectrogramData;
  sampleRate: number;
  unit: string;
  fftSize: number;
  window: WindowFunction;
  frequencyScale: FrequencyScale;
  span: FrequencySpan;
  reference: number;
  range: number;
  seconds: number;
  orientation: SpectrogramOrientation;
  /** The stops of the colour map, as a CSS gradient lists them. */
  colors: string;
  running: boolean;
  cursor: CursorPosition | null;
  setCursor: (cursor: CursorPosition | null) => void;
  store: SnapshotStore;
};

const WaterfallContext = createContext<WaterfallContextValue | null>(null);

const EMPTY_SNAPSHOT: SpectrogramSnapshot = { ready: false, peak: null, cursor: null };
const PUBLISH_INTERVAL = 100;
/** Milliseconds the samples may stay the same before the source counts as stopped. */
const STALE_AFTER = 2000;
const DEFAULT_SECONDS = 10;
const DEFAULT_RANGE = 80;
const SCREEN_FALLBACK = "oklch(0.17 0.004 80)";
/** Room round the waterfall for the axis labels on the left and below. */
const PLOT = { left: 40, top: 10, right: 10, bottom: 22 };
/**
 * Pixels of axis for each frequency tick, every second one labelled, and the most there are.
 * Labels stack closer up the side than they sit across the bottom.
 */
const FREQUENCY_TICK_SPACING = { across: 27, up: 16 };
const MAX_FREQUENCY_TICKS = 10;
/** Pixels of axis for each time label, and the most there are. */
const TIME_LABEL_SPACING = 32;
const MAX_TIME_LABELS = 6;
/**
 * Milliseconds one sweep may stand in for the rows since the last. Past that the rows stay
 * empty, so a pause reads as a gap and not as a signal that held still.
 */
const MAX_HOLD = 500;
/** One arrow key press, as a fraction of the screen. */
const CURSOR_STEP = 0.005;
const CURSOR_KEYS: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};
const WINDOW_NAMES: Record<WindowFunction, string> = {
  rectangular: "Rectangular",
  hann: "Hann",
  hamming: "Hamming",
  "blackman-harris": "Blackman-Harris",
  "flat-top": "Flat top",
};

function useWaterfall(): WaterfallContextValue {
  const context = use(WaterfallContext);
  if (!context) throw new Error("Waterfall parts must be rendered inside <Waterfall.Root>.");
  return context;
}

function createSnapshotStore(): SnapshotStore {
  let snapshot = EMPTY_SNAPSHOT;
  let lastPublish = Number.NEGATIVE_INFINITY;
  const listeners = new Set<() => void>();
  return {
    get: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    due: (time) => time - lastPublish >= PUBLISH_INTERVAL,
    hurry() {
      lastPublish = Number.NEGATIVE_INFINITY;
    },
    publish(next, time) {
      lastPublish = time;
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

function getSamples(data: SpectrogramData): ArrayLike<number> {
  return typeof data === "function" ? data() : data;
}

function levelUnit(unit: string): string {
  return unit === "V" ? "dBV" : "dB";
}

function formatLevel(level: number | null | undefined, unit: string): string {
  return level === null || level === undefined ? "--" : `${level.toFixed(1)} ${levelUnit(unit)}`;
}

function formatAge(age: number): string {
  return age < 0.005 ? "now" : `-${age.toFixed(2)} s`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function Root({
  data,
  sampleRate,
  unit = "V",
  fftSize = 2048,
  window: windowFunction = "hann",
  frequencyScale = "linear",
  minFrequency,
  maxFrequency,
  reference = 0,
  range = DEFAULT_RANGE,
  seconds = DEFAULT_SECONDS,
  orientation = "vertical",
  colorMap = "inferno",
  running = true,
  className,
  ...props
}: WaterfallRootProps): ReactElement {
  const store = useMemo(() => createSnapshotStore(), []);
  const [cursor, setCursor] = useState<CursorPosition | null>(null);
  const size = nearestPowerOfTwo(fftSize);
  // A source that has not reported its rate yet draws an empty screen, not a broken one.
  const rate = sampleRate > 0 ? sampleRate : 1;
  const span = useMemo(
    () => resolveSpan(rate, size, frequencyScale, minFrequency, maxFrequency),
    [rate, size, frequencyScale, minFrequency, maxFrequency],
  );
  const colors = colorMapStops(colorMap).join(", ");
  const value = useMemo<WaterfallContextValue>(
    () => ({
      data,
      sampleRate: rate,
      unit,
      fftSize: size,
      window: windowFunction,
      frequencyScale,
      span,
      reference,
      range: range > 0 ? range : DEFAULT_RANGE,
      seconds: seconds > 0 ? seconds : DEFAULT_SECONDS,
      orientation,
      colors,
      running,
      cursor,
      setCursor,
      store,
    }),
    [
      data,
      rate,
      unit,
      size,
      windowFunction,
      frequencyScale,
      span,
      reference,
      range,
      seconds,
      orientation,
      colors,
      running,
      cursor,
      store,
    ],
  );

  return (
    <WaterfallContext value={value}>
      <div data-slot="spectrogram" className={cn("flex flex-col gap-3", className)} {...props} />
    </WaterfallContext>
  );
}

type Acquisition = {
  key: string;
  processor: SpectrumProcessor;
  history: SpectrogramHistory;
  /** Frame time of the newest row. Null until there is one. */
  lastRow: number | null;
};

/**
 * The waterfall as pixels, one per pixel of the frequency axis across and one per row of history
 * down, whichever way the screen shows it.
 */
type Picture = {
  key: string;
  history: SpectrogramHistory;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  edges: Float64Array;
  lut: Uint8ClampedArray;
};

type Rect = { x: number; y: number; width: number; height: number };

function plotRect(width: number, height: number): Rect {
  return {
    x: PLOT.left,
    y: PLOT.top,
    width: Math.max(1, width - PLOT.left - PLOT.right),
    height: Math.max(1, height - PLOT.top - PLOT.bottom),
  };
}

/** Paints the newest `count` rows of the history into the top of the picture. */
function paintRows(picture: Picture, count: number, floor: number, range: number): void {
  const width = picture.canvas.width;
  const image = picture.ctx.createImageData(width, count);
  for (let row = 0; row < count; row += 1) {
    const levels = picture.history.row(row);
    paintRow(image.data, row * width * 4, levels, picture.edges, picture.lut, floor, range);
  }
  picture.ctx.putImageData(image, 0, 0);
}

function scrollDown(picture: Picture, rows: number): void {
  // `copy` so that the rows a gap leaves empty replace what they move over.
  picture.ctx.globalCompositeOperation = "copy";
  picture.ctx.drawImage(picture.canvas, 0, rows);
  picture.ctx.globalCompositeOperation = "source-over";
}

function drawAxes(
  ctx: CanvasRenderingContext2D,
  plot: Rect,
  width: number,
  span: FrequencySpan,
  scale: FrequencyScale,
  seconds: number,
  orientation: SpectrogramOrientation,
): void {
  const horizontal = orientation === "horizontal";
  const bottom = plot.y + plot.height;
  ctx.save();
  ctx.fillStyle = "rgb(255 255 255 / 0.5)";
  ctx.strokeStyle = "rgb(255 255 255 / 0.25)";
  ctx.lineWidth = 1;
  ctx.beginPath();

  const markBelow = (at: number, length: number, label?: string) => {
    const x = Math.round(at) + 0.5;
    ctx.moveTo(x, bottom);
    ctx.lineTo(x, bottom + length);
    ctx.textAlign = "center";
    ctx.textBaseline = "top";
    // A label that would run off the screen is left out.
    if (label && at < width - 14) ctx.fillText(label, at, bottom + 7);
  };
  const markBeside = (at: number, length: number, label?: string) => {
    const y = Math.round(at) + 0.5;
    ctx.moveTo(plot.x - length, y);
    ctx.lineTo(plot.x, y);
    ctx.textAlign = "right";
    ctx.textBaseline = "middle";
    if (label) ctx.fillText(label, plot.x - 7, at);
  };

  const divisions = clamp(
    Math.round(
      horizontal
        ? plot.height / FREQUENCY_TICK_SPACING.up
        : plot.width / FREQUENCY_TICK_SPACING.across,
    ),
    2,
    MAX_FREQUENCY_TICKS,
  );
  for (const tick of frequencyTicks(span.min, span.max, scale, divisions)) {
    const fraction = frequencyToFraction(tick.frequency, span.min, span.max, scale);
    const length = tick.labelled ? 4 : 2;
    const label = tick.labelled ? formatFrequencyTick(tick.frequency) : undefined;
    if (horizontal) markBeside(bottom - fraction * plot.height, length, label);
    else markBelow(plot.x + fraction * plot.width, length, label);
  }

  const timeAxis = horizontal ? plot.width : plot.height;
  const labels = clamp(Math.floor(timeAxis / TIME_LABEL_SPACING), 2, MAX_TIME_LABELS);
  for (const tick of timeTicks(seconds, labels)) {
    const fraction = tick / seconds;
    if (horizontal) markBelow(plot.x + (1 - fraction) * plot.width, 4, `-${tick} s`);
    else markBeside(plot.y + fraction * plot.height, 4, `-${tick} s`);
  }
  ctx.textAlign = "right";
  ctx.textBaseline = "top";
  ctx.fillText("Hz", plot.x - 7, bottom + 7);
  ctx.stroke();
  ctx.restore();
}

/** The highest bin of the newest sweep inside the span, read as a tone between bins. */
function strongestTone(
  processor: SpectrumProcessor,
  windowFunction: WindowFunction,
  resolution: number,
  span: FrequencySpan,
): SpectrogramReading | null {
  const from = Math.max(mainLobeBins(windowFunction) + 1, Math.ceil(span.min / resolution));
  const to = Math.min(processor.bins - 2, Math.floor(span.max / resolution));
  let peak = -1;
  for (let bin = from; bin <= to; bin += 1) {
    if (peak < 0 || processor.levels[bin] > processor.levels[peak]) peak = bin;
  }
  if (peak < 0) return null;
  const tone = estimateTone(processor.power, peak, windowFunction);
  return { frequency: tone.bin * resolution, age: 0, level: powerToDb(tone.power) };
}

export type WaterfallScreenProps = ComponentProps<"div">;

function Screen({ className, ...props }: WaterfallScreenProps): ReactElement {
  const {
    data,
    sampleRate,
    unit,
    fftSize,
    window: windowFunction,
    frequencyScale,
    span,
    reference,
    range,
    seconds,
    orientation,
    colors,
    running,
    cursor,
    setCursor,
    store,
  } = useWaterfall();
  const horizontal = orientation === "horizontal";
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const acquisition = useRef<Acquisition | null>(null);
  const picture = useRef<Picture | null>(null);

  const draw = useCallback(
    ({ ctx, width, height, dpr, time }: CanvasFrame) => {
      const styles = getComputedStyle(ctx.canvas);
      ctx.fillStyle = styles.getPropertyValue("--scope-screen").trim() || SCREEN_FALLBACK;
      ctx.fillRect(0, 0, width, height);
      ctx.font = `10px ${styles.fontFamily || "sans-serif"}`;
      const plot = plotRect(width, height);
      ctx.fillStyle = "rgb(0 0 0 / 0.3)";
      ctx.fillRect(plot.x, plot.y, plot.width, plot.height);
      drawAxes(ctx, plot, width, span, frequencyScale, seconds, orientation);

      const bins = fftSize / 2 + 1;
      const rows = historyRows(seconds, bins);
      const interval = (seconds * 1000) / rows;
      const resolution = sampleRate / fftSize;
      const floor = reference - range;

      // A different size, window, sample rate or length of history cannot share rows with the
      // old one: start again. The key holds the seconds and not the rows, since a long history
      // and a longer one can both stop at the most rows there are.
      const acquisitionKey = `${fftSize}:${windowFunction}:${sampleRate}:${seconds}`;
      if (acquisition.current?.key !== acquisitionKey) {
        acquisition.current = {
          key: acquisitionKey,
          processor: createSpectrumProcessor(fftSize, windowFunction),
          history: createSpectrogramHistory(rows, bins),
          lastRow: null,
        };
      }
      const { processor, history } = acquisition.current;

      // Stopped, the waterfall keeps what it has. It only sweeps once more when it has nothing
      // to show.
      let added = 0;
      if (running || history.length === 0) {
        const last = acquisition.current.lastRow;
        const due = last === null ? 1 : rowsDue(last, time, interval);
        if (due > 0 && processor.process(getSamples(data))) {
          const held = due * interval <= MAX_HOLD ? due : 1;
          history.push(null, due - held);
          history.push(processor.levels, held);
          acquisition.current.lastRow = time;
          added = Math.min(due, rows);
        }
      }

      const columns = Math.max(1, Math.round((horizontal ? plot.height : plot.width) * dpr));
      const pictureKey = [
        columns,
        span.min,
        span.max,
        frequencyScale,
        colors,
        reference,
        range,
      ].join("|");
      let current = picture.current;
      if (!current || current.key !== pictureKey || current.history !== history) {
        const canvas = current?.canvas ?? ctx.canvas.ownerDocument.createElement("canvas");
        canvas.width = columns;
        canvas.height = rows;
        const pictureCtx = canvas.getContext("2d");
        if (!pictureCtx) return;
        current = {
          key: pictureKey,
          history,
          canvas,
          ctx: pictureCtx,
          edges: columnEdges(columns, span, frequencyScale, resolution, bins),
          lut: createColorLut(colors.split(", ")),
        };
        picture.current = current;
        paintRows(current, rows, floor, range);
      } else if (added > 0) {
        scrollDown(current, added);
        paintRows(current, added, floor, range);
      }
      ctx.imageSmoothingQuality = "high";
      if (horizontal) {
        // Turned so that the picture's columns run up the screen from the bottom and its rows
        // run left from the right edge.
        ctx.save();
        ctx.transform(
          0,
          -plot.height / columns,
          -plot.width / rows,
          0,
          plot.x + plot.width,
          plot.y + plot.height,
        );
        ctx.drawImage(current.canvas, 0, 0);
        ctx.restore();
      } else {
        ctx.drawImage(current.canvas, plot.x, plot.y, plot.width, plot.height);
      }

      if (history.length === 0) {
        if (store.get().ready) store.publish(EMPTY_SNAPSHOT, time);
        return;
      }
      // Readings are refreshed ten times a second while running, and on every redraw when stopped.
      if (running && !store.due(time)) return;
      let reading: SpectrogramReading | null = null;
      if (cursor) {
        const frequency = clamp(cursor.frequency, span.min, span.max);
        const age = clamp(cursor.age, 0, seconds);
        const levels = history.row(Math.min(rows - 1, Math.floor((age * 1000) / interval)));
        reading = {
          frequency,
          age,
          level: levels ? levelAt(levels, frequency / resolution) : null,
        };
      }
      // Stop holds a picture on purpose, so only a running waterfall can lose its source. A row
      // that takes longer than the limit to come due is not a stopped source.
      const swept = acquisition.current.lastRow ?? Number.NEGATIVE_INFINITY;
      store.publish(
        {
          ready: !running || time - swept <= Math.max(STALE_AFTER, interval * 2),
          peak: strongestTone(processor, windowFunction, resolution, span),
          cursor: reading,
        },
        time,
      );
    },
    [
      data,
      sampleRate,
      fftSize,
      windowFunction,
      frequencyScale,
      span,
      reference,
      range,
      seconds,
      orientation,
      horizontal,
      colors,
      running,
      cursor,
      store,
    ],
  );

  const { redraw } = useCanvas(canvasRef, { draw, running });
  // A cursor that moved is read on the next frame, not when the readings are next due or when a
  // loop slowed by reduced motion comes round.
  useEffect(() => {
    store.hurry();
    redraw();
  }, [cursor, store, redraw]);
  const beforePress = useRef(cursor);

  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  const middle = fractionToFrequency(0.5, span.min, span.max, frequencyScale);
  const placed =
    cursor &&
    toScreen(
      {
        frequency: clamp(
          frequencyToFraction(cursor.frequency, span.min, span.max, frequencyScale),
          0,
          1,
        ),
        age: clamp(cursor.age / seconds, 0, 1),
      },
      orientation,
    );
  const moveTo = (x: number, y: number) => {
    const point = fromScreen({ x: clamp(x, 0, 1), y: clamp(y, 0, 1) }, orientation);
    setCursor({
      frequency: fractionToFrequency(point.frequency, span.min, span.max, frequencyScale),
      age: point.age * seconds,
    });
  };

  const place = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    moveTo((event.clientX - rect.left) / rect.width, (event.clientY - rect.top) / rect.height);
  };
  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    beforePress.current = cursor;
    place(event);
  };
  // The browser cancels a press it takes over to scroll the page, and the cursor goes back.
  const onPointerCancel = () => setCursor(beforePress.current);
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) place(event);
  };
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const from = placed ?? toScreen({ frequency: 0.5, age: 0 }, orientation);
    const step = CURSOR_KEYS[event.key];
    if (step) moveTo(from.x + step.x * CURSOR_STEP, from.y + step.y * CURSOR_STEP);
    else if (event.key === "Home") setCursor({ frequency: span.min, age: cursor?.age ?? 0 });
    else if (event.key === "End") setCursor({ frequency: span.max, age: cursor?.age ?? 0 });
    else if (event.key === "Escape") setCursor(null);
    else return;
    event.preventDefault();
  };

  return (
    <div
      data-slot="spectrogram-screen"
      // `dark` because the screen is emissive in both themes.
      className={cn(
        "dark relative isolate aspect-[5/4] w-full overflow-hidden rounded-lg border border-black/40 bg-[var(--scope-screen,oklch(0.17_0.004_80))] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04),inset_0_2px_12px_rgb(0_0_0/0.5)]",
        className,
      )}
      {...props}
    >
      <canvas ref={canvasRef} aria-hidden className="block h-full w-full" />
      <div
        // A native range input moves along one line. This cursor moves along the frequency axis
        // and the time axis.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="slider"
        tabIndex={0}
        data-slot="spectrogram-cursor"
        aria-label="Cursor"
        aria-orientation={horizontal ? "vertical" : "horizontal"}
        aria-valuemin={Math.round(span.min)}
        aria-valuemax={Math.round(span.max)}
        aria-valuenow={Math.round(cursor?.frequency ?? middle)}
        // Where it stands and not what it reads there: a level that moves ten times a second
        // would have a screen reader talk for as long as the cursor has the focus.
        aria-valuetext={
          snapshot.cursor
            ? `${formatSi(snapshot.cursor.frequency, "Hz")}, ${snapshot.cursor.age.toFixed(2)} s ago`
            : "Not placed"
        }
        // Horizontal drags belong to the cursor. Vertical ones still scroll the page on a phone.
        className="absolute cursor-crosshair touch-pan-y rounded-[1px] select-none focus-visible:ring-2 focus-visible:ring-white/70 focus-visible:outline-hidden"
        style={PLOT}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerCancel={onPointerCancel}
        onKeyDown={onKeyDown}
      >
        {placed ? (
          <>
            <span
              aria-hidden
              className="pointer-events-none absolute inset-y-0 w-px -translate-x-1/2 bg-white/85 shadow-[0_0_0_1px_rgb(0_0_0/0.3)]"
              style={{ left: `${placed.x * 100}%` }}
            />
            <span
              aria-hidden
              className="pointer-events-none absolute inset-x-0 h-px -translate-y-1/2 bg-white/85 shadow-[0_0_0_1px_rgb(0_0_0/0.3)]"
              style={{ top: `${placed.y * 100}%` }}
            />
          </>
        ) : null}
      </div>
      <p className="sr-only">{describe(seconds, horizontal, unit, snapshot)}</p>
    </div>
  );
}

function describe(
  seconds: number,
  horizontal: boolean,
  unit: string,
  snapshot: SpectrogramSnapshot,
): string {
  const { peak } = snapshot;
  const strongest = peak
    ? `Strongest tone now ${formatSi(peak.frequency, "Hz")} at ${formatLevel(peak.level, unit)}`
    : "No signal yet";
  return `Spectrogram of the last ${seconds} seconds, newest on ${horizontal ? "the right" : "top"}. ${strongest}.`;
}

function Setting({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <span className="inline-flex items-center gap-1.5 tabular-nums">
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </span>
  );
}

export type WaterfallReadoutProps = ComponentProps<"div">;

function Readout({ className, ...props }: WaterfallReadoutProps): ReactElement {
  const { sampleRate, fftSize, window: windowFunction, span } = useWaterfall();
  const bandwidth = (sampleRate / fftSize) * noiseBandwidth(windowFunction);
  return (
    <div
      data-slot="spectrogram-readout"
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums",
        className,
      )}
      {...props}
    >
      <Setting label="Span">
        {formatSi(span.min, "Hz")} to {formatSi(span.max, "Hz")}
      </Setting>
      <Setting label="RBW">{formatSi(bandwidth, "Hz")}</Setting>
      <Setting label="Capture">{formatSi(fftSize / sampleRate, "s")}</Setting>
      <Setting label="Window">{WINDOW_NAMES[windowFunction]}</Setting>
    </div>
  );
}

export type WaterfallLegendProps = ComponentProps<"div">;

function Legend({ className, ...props }: WaterfallLegendProps): ReactElement {
  const { colors, reference, range, unit } = useWaterfall();
  return (
    <div
      data-slot="spectrogram-legend"
      className={cn("flex items-center gap-2 text-xs tabular-nums", className)}
      {...props}
    >
      <span className="text-muted-foreground">{Number((reference - range).toFixed(2))}</span>
      <span className="sr-only">to</span>
      <span
        aria-hidden
        className="h-2 min-w-0 flex-1 rounded-full"
        style={{ background: `linear-gradient(to right, ${colors})` }}
      />
      <span className="text-muted-foreground">
        {Number(reference.toFixed(2))} {levelUnit(unit)}
      </span>
    </div>
  );
}

export type WaterfallCursorProps = ComponentProps<"div">;

function Cursor({ className, ...props }: WaterfallCursorProps): ReactElement {
  const { unit, store } = useWaterfall();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  // Until the cursor is placed the readout follows the strongest tone of the newest row.
  const reading = snapshot.cursor ?? snapshot.peak;

  return (
    <div
      data-slot="spectrogram-cursor-readout"
      className={cn("grid grid-cols-3 gap-x-4 gap-y-3", className)}
      {...props}
    >
      <ReadoutCell
        label={snapshot.cursor ? "Cursor" : "Peak"}
        value={reading ? formatSi(reading.frequency, "Hz", 4) : "--"}
      />
      <ReadoutCell label="Level" value={formatLevel(reading?.level, unit)} />
      <ReadoutCell label="Time" value={reading ? formatAge(reading.age) : "--"} />
    </div>
  );
}

function Status({ className, ...props }: ComponentProps<"span">): ReactElement {
  const { running, store } = useWaterfall();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  const text = !running ? "Stop" : snapshot.ready ? "Live" : "Waiting";
  return (
    <span
      data-slot="spectrogram-status"
      className={cn("inline-flex items-center gap-1.5 text-xs", className)}
      {...props}
    >
      <span
        aria-hidden
        className={cn(
          "size-1.5 rounded-full",
          !running ? "bg-destructive" : snapshot.ready ? "bg-success" : "bg-warning",
        )}
      />
      {text}
    </span>
  );
}

export const Waterfall = { Root, Screen, Legend, Readout, Cursor, Status };

export type SpectrogramProps = WaterfallRootProps & {
  title?: ReactNode;
};

export function Spectrogram({
  title = "Spectrogram",
  className,
  children,
  ...props
}: SpectrogramProps): ReactElement {
  return (
    <Root className={cn(INSTRUMENT_FRAME, className)} {...props}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <InstrumentLabel>{title}</InstrumentLabel>
        <Status />
      </div>
      <Screen />
      <Legend />
      <Readout />
      <Cursor />
      {children}
    </Root>
  );
}
