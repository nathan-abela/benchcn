// benchcn.dev · spectrum-analyzer
// A working FFT spectrum analyzer: windowing, power averaging and max hold, a linear or log
// frequency axis, a marker that follows the highest peak or goes where it is put, a peak table,
// and THD, SNR and SINAD read from the bins. Canvas 2D, drawn at device pixel ratio.
import {
  type ComponentProps,
  createContext,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  use,
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { cn } from "@/lib/utils";
import { type CanvasFrame, useCanvas } from "@/registry/benchcn/hooks/use-canvas";
import {
  channelToken,
  INSTRUMENT_FRAME,
  InstrumentLabel,
  Readout as ReadoutCell,
  resolveCssColor,
} from "@/registry/benchcn/lib/instrument";
import {
  createSpectrumProcessor,
  dbToPower,
  estimateTone,
  findPeaks,
  formatFrequencyTick,
  fractionToFrequency,
  type FrequencyScale,
  type FrequencyTick,
  frequencyTicks,
  frequencyToFraction,
  levelAt,
  mainLobeBins,
  measureSpectrum,
  nearestPowerOfTwo,
  noiseBandwidth,
  powerToDb,
  type SpectrumMeasurements,
  type SpectrumProcessor,
  type WindowFunction,
} from "@/registry/benchcn/lib/spectrum-math";
import { formatSi } from "@/registry/benchcn/lib/units";

export type SpectrumData = ArrayLike<number> | (() => ArrayLike<number>);

export type SpectrumChannel = {
  id: string;
  label?: string;
  /** Any CSS colour. Defaults to `--channel-n` from @benchcn/tokens, then `--chart-n`. */
  color?: string;
  /** Unit of the samples. Levels are decibels relative to 1 of it RMS, so volts read in dBV. */
  unit?: string;
  /** Samples, newest last. Pass a function to let the analyzer pull fresh samples every frame. */
  data: SpectrumData;
  sampleRate: number;
  visible?: boolean;
};

export type SpectrumMarker = "off" | "peak" | "manual";

export type SpectrumTone = {
  frequency: number;
  /** Decibels relative to 1 unit RMS. */
  level: number;
};

export type SpectrumSnapshot = {
  /** False until a channel has handed over enough samples for one FFT. */
  ready: boolean;
  measurements: Record<string, SpectrumMeasurements>;
  /** Peaks of the source channel inside the span, strongest first. */
  peaks: SpectrumTone[];
  marker: SpectrumTone | null;
};

export type SpectrumRootProps = ComponentProps<"div"> & {
  channels: SpectrumChannel[];
  /** FFT length in samples. Rounded to a power of two. */
  fftSize?: number;
  window?: WindowFunction;
  /** Sweeps averaged together, as power. 1 turns averaging off. */
  averages?: number;
  /** Draws a second trace that keeps the highest level each bin has reached. */
  maxHold?: boolean;
  frequencyScale?: FrequencyScale;
  /** Left edge of the screen in hertz. */
  minFrequency?: number;
  /** Right edge of the screen in hertz. Defaults to half the sample rate. */
  maxFrequency?: number;
  /** Level at the top of the screen, in decibels. */
  reference?: number;
  dbPerDiv?: number;
  /** Channel id the marker, the peaks and the measurements read. Defaults to the first channel. */
  source?: string;
  /** `peak` follows the highest peak. `manual` is dragged or stepped with the arrow keys. */
  marker?: SpectrumMarker;
  /** How many peaks to number on the screen and list in the peak table. */
  peaks?: number;
  /** Highest harmonic counted into THD. */
  harmonics?: number;
  running?: boolean;
  divisions?: { x: number; y: number };
};

type Span = { min: number; max: number };

type SnapshotStore = {
  get: () => SpectrumSnapshot;
  subscribe: (listener: () => void) => () => void;
  due: (time: number) => boolean;
  publish: (next: SpectrumSnapshot, time: number) => void;
};

type SpectrumContextValue = {
  channels: SpectrumChannel[];
  source: SpectrumChannel | undefined;
  fftSize: number;
  window: WindowFunction;
  averages: number;
  maxHold: boolean;
  frequencyScale: FrequencyScale;
  span: Span;
  reference: number;
  dbPerDiv: number;
  marker: SpectrumMarker;
  markerFrequency: number | null;
  setMarkerFrequency: (frequency: number | null) => void;
  peaks: number;
  harmonics: number;
  running: boolean;
  divisions: { x: number; y: number };
  store: SnapshotStore;
};

const SpectrumContext = createContext<SpectrumContextValue | null>(null);

const EMPTY_SNAPSHOT: SpectrumSnapshot = {
  ready: false,
  measurements: {},
  peaks: [],
  marker: null,
};
const PUBLISH_INTERVAL = 100;
const DEFAULT_DIVISIONS = { x: 10, y: 10 };
const SCREEN_FALLBACK = "oklch(0.17 0.004 80)";
/** Peaks kept for the marker to step between, whatever the table shows. */
const PEAK_SEARCH = 16;
/** Decibels a peak must stand above the average noise, so the grass is never numbered. */
const PEAK_MARGIN = 12;
/** Pixels either side of the marker where a peak goes unnumbered. */
const MARKER_CLEARANCE = 10;
/** One arrow key press, as a fraction of the screen width. */
const MARKER_STEP = 0.005;
const MARKER_KEYS: Record<string, 1 | -1> = {
  ArrowRight: 1,
  ArrowUp: 1,
  ArrowLeft: -1,
  ArrowDown: -1,
};
const WINDOW_NAMES: Record<WindowFunction, string> = {
  rectangular: "Rectangular",
  hann: "Hann",
  hamming: "Hamming",
  "blackman-harris": "Blackman-Harris",
  "flat-top": "Flat top",
};

function useSpectrum(): SpectrumContextValue {
  const context = use(SpectrumContext);
  if (!context) throw new Error("Spectrum parts must be rendered inside <Spectrum.Root>.");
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
    publish(next, time) {
      lastPublish = time;
      snapshot = next;
      for (const listener of listeners) listener();
    },
  };
}

function getSamples(channel: SpectrumChannel): ArrayLike<number> {
  return typeof channel.data === "function" ? channel.data() : channel.data;
}

function channelColor(channel: SpectrumChannel, index: number): string {
  return channel.color ?? channelToken(index + 1);
}

function levelUnit(unit = "V"): string {
  return unit === "V" ? "dBV" : "dB";
}

function formatLevel(level: number, unit?: string): string {
  return `${level.toFixed(1)} ${levelUnit(unit)}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function resolveSpan(
  source: SpectrumChannel | undefined,
  fftSize: number,
  scale: FrequencyScale,
  minFrequency: number | undefined,
  maxFrequency: number | undefined,
): Span {
  const sampleRate = source?.sampleRate ?? 1;
  const resolution = sampleRate / fftSize;
  const nyquist = sampleRate / 2;
  // A log axis has no zero, so it starts at the first bin.
  const floor = scale === "log" ? resolution : 0;
  const max = clamp(maxFrequency ?? nyquist, floor + resolution, nyquist);
  return { min: clamp(minFrequency ?? floor, floor, max - resolution), max };
}

/** The peaks the table lists and the screen numbers: the strongest few, in order of frequency. */
function listedPeaks(peaks: SpectrumTone[], count: number): SpectrumTone[] {
  return peaks.slice(0, Math.max(0, count)).sort((a, b) => a.frequency - b.frequency);
}

function Root({
  channels,
  fftSize = 4096,
  window: windowFunction = "hann",
  averages = 1,
  maxHold = false,
  frequencyScale = "linear",
  minFrequency,
  maxFrequency,
  reference = 0,
  dbPerDiv = 10,
  source: sourceId,
  marker = "off",
  peaks = 0,
  harmonics = 10,
  running = true,
  divisions = DEFAULT_DIVISIONS,
  className,
  ...props
}: SpectrumRootProps): ReactElement {
  const store = useMemo(() => createSnapshotStore(), []);
  const [markerFrequency, setMarkerFrequency] = useState<number | null>(null);
  const size = nearestPowerOfTwo(fftSize);
  const source = channels.find((c) => c.id === sourceId) ?? channels[0];
  const span = useMemo(
    () => resolveSpan(source, size, frequencyScale, minFrequency, maxFrequency),
    [source, size, frequencyScale, minFrequency, maxFrequency],
  );
  const value = useMemo<SpectrumContextValue>(
    () => ({
      channels,
      source,
      fftSize: size,
      window: windowFunction,
      averages,
      maxHold,
      frequencyScale,
      span,
      reference,
      dbPerDiv,
      marker,
      markerFrequency,
      setMarkerFrequency,
      peaks,
      harmonics,
      running,
      divisions,
      store,
    }),
    [
      channels,
      source,
      size,
      windowFunction,
      averages,
      maxHold,
      frequencyScale,
      span,
      reference,
      dbPerDiv,
      marker,
      markerFrequency,
      peaks,
      harmonics,
      running,
      divisions,
      store,
    ],
  );

  return (
    <SpectrumContext value={value}>
      <div data-slot="spectrum" className={cn("flex flex-col gap-3", className)} {...props} />
    </SpectrumContext>
  );
}

function drawGrid(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  ticks: FrequencyTick[],
  toX: (frequency: number) => number,
  rows: number,
): void {
  const column = (tick: FrequencyTick) => {
    const x = Math.round(toX(tick.frequency)) + 0.5;
    ctx.moveTo(x, 0);
    ctx.lineTo(x, height);
  };
  ctx.save();
  ctx.lineWidth = 1;

  ctx.strokeStyle = "rgb(255 255 255 / 0.07)";
  ctx.setLineDash([1, 3]);
  ctx.beginPath();
  for (const tick of ticks) if (!tick.major) column(tick);
  for (let i = 1; i < rows; i += 1) {
    const y = Math.round((i * height) / rows) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(width, y);
  }
  ctx.stroke();

  ctx.setLineDash([]);
  ctx.strokeStyle = "rgb(255 255 255 / 0.12)";
  ctx.beginPath();
  for (const tick of ticks) if (tick.major) column(tick);
  ctx.stroke();
  ctx.restore();
}

function drawLabels(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  ticks: FrequencyTick[],
  toX: (frequency: number) => number,
  levels: { rows: number; reference: number; dbPerDiv: number; unit: string },
): void {
  ctx.save();
  ctx.fillStyle = "rgb(255 255 255 / 0.5)";
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  for (let i = 2; i < levels.rows; i += 2) {
    const level = Number((levels.reference - i * levels.dbPerDiv).toFixed(2));
    // The first label carries the unit for the rest.
    const text = i === 2 ? `${level} ${levels.unit}` : String(level);
    ctx.fillText(text, 6, (i * height) / levels.rows + 4);
  }

  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  for (const tick of ticks) {
    const x = toX(tick.frequency);
    // Labels that would run off the screen or into the level scale are left out.
    if (!tick.labelled || x < 40 || x > width - 16) continue;
    ctx.fillText(formatFrequencyTick(tick.frequency), x, height - 6);
  }
  ctx.restore();
}

/**
 * One point per pixel column, at the highest level that lands in it: the positive peak detector
 * of a bench analyzer, so a narrow tone keeps its height however many bins share its column.
 */
function tracePath(
  levels: ArrayLike<number>,
  from: number,
  to: number,
  binToX: (bin: number) => number,
  toY: (level: number) => number,
  height: number,
): Path2D {
  const path = new Path2D();
  let column = Number.NaN;
  let top = 0;
  let started = false;
  const flush = () => {
    if (Number.isNaN(column)) return;
    if (started) path.lineTo(column + 0.5, top);
    else path.moveTo(column + 0.5, top);
    started = true;
  };

  for (let k = from; k <= to; k += 1) {
    const x = Math.floor(binToX(k));
    const y = clamp(toY(levels[k]), -2, height + 2);
    if (x === column) {
      top = Math.min(top, y);
      continue;
    }
    flush();
    column = x;
    top = y;
  }
  flush();
  return path;
}

function drawTrace(
  ctx: CanvasRenderingContext2D,
  line: Path2D,
  color: string,
  edges: { left: number; right: number; bottom: number },
): void {
  const area = new Path2D(line);
  area.lineTo(edges.right, edges.bottom);
  area.lineTo(edges.left, edges.bottom);
  area.closePath();

  ctx.save();
  ctx.lineJoin = "round";
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.1;
  ctx.fill(area);
  ctx.globalCompositeOperation = "lighter";
  ctx.globalAlpha = 0.2;
  ctx.lineWidth = 4;
  ctx.stroke(line);
  ctx.globalCompositeOperation = "source-over";
  ctx.globalAlpha = 1;
  ctx.lineWidth = 1.4;
  ctx.stroke(line);
  ctx.restore();
}

function drawHeldTrace(ctx: CanvasRenderingContext2D, line: Path2D, color: string): void {
  ctx.save();
  ctx.lineJoin = "round";
  ctx.strokeStyle = color;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 1;
  ctx.stroke(line);
  ctx.restore();
}

function drawPeakFlag(ctx: CanvasRenderingContext2D, x: number, y: number, text: string): void {
  const tip = Math.max(18, y - 8);
  ctx.save();
  ctx.fillStyle = "rgb(255 255 255 / 0.85)";
  ctx.beginPath();
  ctx.moveTo(x, tip);
  ctx.lineTo(x - 3.5, tip - 5);
  ctx.lineTo(x + 3.5, tip - 5);
  ctx.closePath();
  ctx.fill();
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.fillText(text, x, tip - 7);
  ctx.restore();
}

function drawMarkerPoint(ctx: CanvasRenderingContext2D, x: number, y: number): void {
  ctx.save();
  ctx.fillStyle = "white";
  ctx.strokeStyle = "rgb(0 0 0 / 0.6)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x, y - 4.5);
  ctx.lineTo(x + 4.5, y);
  ctx.lineTo(x, y + 4.5);
  ctx.lineTo(x - 4.5, y);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.restore();
}

type ChannelProcessor = { key: string; processor: SpectrumProcessor };

function processorFor(
  processors: Map<string, ChannelProcessor>,
  channel: SpectrumChannel,
  fftSize: number,
  windowFunction: WindowFunction,
): SpectrumProcessor {
  // A different size, window or sample rate makes the running average meaningless: start again.
  const key = `${fftSize}:${windowFunction}:${channel.sampleRate}`;
  const current = processors.get(channel.id);
  if (current?.key === key) return current.processor;
  const processor = createSpectrumProcessor(fftSize, windowFunction);
  processors.set(channel.id, { key, processor });
  return processor;
}

function searchPeaks(
  processor: SpectrumProcessor,
  measurements: SpectrumMeasurements | undefined,
  search: { resolution: number; span: Span; bottom: number; window: WindowFunction },
): SpectrumTone[] {
  const floor = measurements?.noiseFloor ?? null;
  const noisePerBin = floor === null ? 0 : dbToPower(floor);
  return findPeaks(processor.levels, {
    count: PEAK_SEARCH,
    threshold: Math.max(search.bottom, floor === null ? search.bottom : floor + PEAK_MARGIN),
    from: Math.max(mainLobeBins(search.window) + 1, search.span.min / search.resolution),
    to: search.span.max / search.resolution,
  }).map((peak) => {
    const tone = estimateTone(processor.power, peak.bin, search.window, noisePerBin);
    return { frequency: tone.bin * search.resolution, level: powerToDb(tone.power) };
  });
}

function nextPeak(
  peaks: SpectrumTone[],
  frequency: number,
  direction: 1 | -1,
  margin: number,
): number | undefined {
  const beyond = peaks
    .map((peak) => peak.frequency)
    .filter((f) => (f - frequency) * direction > margin)
    .sort((a, b) => (a - b) * direction);
  return beyond[0];
}

function MarkerLine({ ref }: { ref: RefObject<HTMLDivElement | null> }): ReactElement | null {
  const {
    source,
    fftSize,
    frequencyScale,
    span,
    marker,
    markerFrequency,
    setMarkerFrequency,
    store,
  } = useSpectrum();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  const tone = snapshot.marker;
  // While it is being moved the line follows the hand, not the ten readings a second.
  const placed = marker === "manual" && markerFrequency !== null ? markerFrequency : null;
  const frequency = placed ?? tone?.frequency ?? null;
  if (marker === "off" || frequency === null) return null;

  const fraction = clamp(frequencyToFraction(frequency, span.min, span.max, frequencyScale), 0, 1);
  const style = { left: `${fraction * 100}%` };
  const className =
    "group/marker pointer-events-none absolute inset-y-0 z-10 flex w-6 -translate-x-1/2 justify-center select-none";
  const mark = (
    <>
      <span
        aria-hidden
        className="h-full border-l border-dashed border-white/55 group-focus-visible/marker:border-white"
      />
      <span
        aria-hidden
        className="absolute top-1.5 rounded-[3px] bg-white/85 px-1 font-mono text-[9px] leading-[14px] font-semibold text-black group-focus-visible/marker:bg-white group-focus-visible/marker:ring-2 group-focus-visible/marker:ring-white/50"
      >
        M
      </span>
    </>
  );

  if (marker === "peak") {
    return (
      <div data-slot="spectrum-marker" aria-hidden className={className} style={style}>
        {mark}
      </div>
    );
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const direction = MARKER_KEYS[event.key];
    const resolution = (source?.sampleRate ?? 1) / fftSize;
    let next: number | null | undefined;
    if (direction !== undefined && event.shiftKey) {
      next = nextPeak(snapshot.peaks, frequency, direction, resolution);
    } else if (direction !== undefined) {
      const stepped = clamp(fraction + direction * MARKER_STEP, 0, 1);
      next = fractionToFrequency(stepped, span.min, span.max, frequencyScale);
    } else if (event.key === "Home") next = span.min;
    else if (event.key === "End") next = span.max;
    else if (event.key === "Enter") next = null;
    else return;
    event.preventDefault();
    if (next !== undefined) setMarkerFrequency(next);
  };

  return (
    <div
      ref={ref}
      // A native range input cannot be a full-height line dragged across the screen.
      // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
      role="slider"
      tabIndex={0}
      data-slot="spectrum-marker"
      aria-label="Marker"
      aria-orientation="horizontal"
      aria-valuemin={Math.round(span.min)}
      aria-valuemax={Math.round(span.max)}
      aria-valuenow={Math.round(frequency)}
      aria-valuetext={
        tone
          ? `${formatSi(frequency, "Hz")}, ${formatLevel(tone.level, source?.unit)}`
          : formatSi(frequency, "Hz")
      }
      className={cn(className, "outline-none")}
      style={style}
      onKeyDown={onKeyDown}
    >
      {mark}
    </div>
  );
}

export type SpectrumScreenProps = ComponentProps<"div">;

function Screen({ className, ...props }: SpectrumScreenProps): ReactElement {
  const {
    channels,
    source,
    fftSize,
    window: windowFunction,
    averages,
    maxHold,
    frequencyScale,
    span,
    reference,
    dbPerDiv,
    marker,
    markerFrequency,
    setMarkerFrequency,
    peaks,
    harmonics,
    running,
    divisions,
    store,
  } = useSpectrum();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const markerRef = useRef<HTMLDivElement>(null);
  const processors = useRef(new Map<string, ChannelProcessor>());

  const draw = useCallback(
    ({ ctx, width, height, time }: CanvasFrame) => {
      const styles = getComputedStyle(ctx.canvas);
      const bottom = reference - dbPerDiv * divisions.y;
      const toX = (frequency: number) =>
        frequencyToFraction(frequency, span.min, span.max, frequencyScale) * width;
      const toY = (level: number) => ((reference - level) / (reference - bottom)) * height;
      const ticks = frequencyTicks(span.min, span.max, frequencyScale, divisions.x);

      ctx.fillStyle = styles.getPropertyValue("--scope-screen").trim() || SCREEN_FALLBACK;
      ctx.fillRect(0, 0, width, height);
      ctx.font = `10px ${styles.fontFamily || "sans-serif"}`;
      drawGrid(ctx, width, height, ticks, toX, divisions.y);
      drawLabels(ctx, width, height, ticks, toX, {
        rows: divisions.y,
        reference,
        dbPerDiv,
        unit: levelUnit(source?.unit),
      });

      const live = processors.current;
      for (const id of live.keys()) {
        if (!channels.some((channel) => channel.id === id)) live.delete(id);
      }
      // Readings are refreshed ten times a second while running, and on every redraw when stopped.
      const refresh = !running || store.due(time);
      const measurements: Record<string, SpectrumMeasurements> = {};
      channels.forEach((channel, index) => {
        if (channel.visible === false) return;
        const processor = processorFor(live, channel, fftSize, windowFunction);
        // Stopped, the analyzer keeps what it last measured. It only reads once more when it
        // has nothing to show.
        if (running || processor.sweeps === 0) {
          processor.process(getSamples(channel), { averages, maxHold });
        }
        if (processor.sweeps === 0) return;

        const resolution = channel.sampleRate / fftSize;
        const from = Math.max(0, Math.ceil(span.min / resolution));
        const to = Math.min(processor.bins - 1, Math.floor(span.max / resolution));
        const binToX = (bin: number) => toX(bin * resolution);
        const color = resolveCssColor(styles, channelColor(channel, index));
        if (maxHold) {
          drawHeldTrace(ctx, tracePath(processor.held, from, to, binToX, toY, height), color);
        }
        drawTrace(ctx, tracePath(processor.levels, from, to, binToX, toY, height), color, {
          left: Math.floor(binToX(from)) + 0.5,
          right: Math.floor(binToX(to)) + 0.5,
          bottom: height,
        });
        if (!refresh) return;
        measurements[channel.id] = measureSpectrum(processor.power, {
          sampleRate: channel.sampleRate,
          size: fftSize,
          window: windowFunction,
          harmonics,
        });
      });

      const processor = source ? live.get(source.id)?.processor : undefined;
      if (!source || !processor || processor.sweeps === 0) {
        if (store.get().ready) store.publish(EMPTY_SNAPSHOT, time);
        return;
      }
      const resolution = source.sampleRate / fftSize;
      const found = refresh
        ? searchPeaks(processor, measurements[source.id], {
            resolution,
            span,
            bottom,
            window: windowFunction,
          })
        : store.get().peaks;

      let tone: SpectrumTone | null = null;
      if (marker === "manual" && markerFrequency !== null) {
        const frequency = clamp(markerFrequency, span.min, span.max);
        // Within a bin of a peak the marker reads the peak, so it agrees with the peak table
        // instead of reading low by the scalloping loss of the bin it happens to sit on.
        tone = found.find((peak) => Math.abs(peak.frequency - frequency) <= resolution) ?? {
          frequency,
          level: levelAt(processor.levels, frequency / resolution),
        };
      } else if (marker !== "off" && found[0]) {
        tone = found[0];
      } else if (marker === "manual") {
        const frequency = fractionToFrequency(0.5, span.min, span.max, frequencyScale);
        tone = { frequency, level: levelAt(processor.levels, frequency / resolution) };
      }
      const markerX = tone ? toX(tone.frequency) : null;
      listedPeaks(found, peaks).forEach((peak, index) => {
        const x = toX(peak.frequency);
        // The marker already points at the peak it sits on, and its label would cover the number.
        if (markerX !== null && Math.abs(x - markerX) < MARKER_CLEARANCE) return;
        drawPeakFlag(ctx, x, toY(peak.level), String(index + 1));
      });
      if (tone && markerX !== null) {
        drawMarkerPoint(ctx, markerX, clamp(toY(tone.level), 0, height));
      }

      if (refresh) store.publish({ ready: true, measurements, peaks: found, marker: tone }, time);
    },
    [
      channels,
      source,
      fftSize,
      windowFunction,
      averages,
      maxHold,
      frequencyScale,
      span,
      reference,
      dbPerDiv,
      marker,
      markerFrequency,
      peaks,
      harmonics,
      running,
      divisions,
      store,
    ],
  );

  useCanvas(canvasRef, { draw, running });

  const manual = marker === "manual";
  const placeMarker = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    const fraction = clamp((event.clientX - rect.left) / rect.width, 0, 1);
    setMarkerFrequency(fractionToFrequency(fraction, span.min, span.max, frequencyScale));
  };

  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);

  return (
    <div
      data-slot="spectrum-screen"
      // `dark` because the screen is emissive in both themes: traces take the bright channel values.
      className={cn(
        "dark relative isolate aspect-[5/4] w-full overflow-hidden rounded-lg border border-black/40 bg-[var(--scope-screen,oklch(0.17_0.004_80))] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04),inset_0_2px_12px_rgb(0_0_0/0.5)]",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-[radial-gradient(ellipse_at_center,transparent_55%,rgb(0_0_0/0.38)_100%)]",
        // Horizontal drags move the marker. Vertical ones still scroll the page on a phone.
        manual && "cursor-ew-resize touch-pan-y select-none",
        className,
      )}
      onPointerDown={(event) => {
        if (!manual) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        placeMarker(event);
      }}
      onPointerMove={(event) => {
        if (manual && event.currentTarget.hasPointerCapture(event.pointerId)) placeMarker(event);
      }}
      // Focus lands on the marker once the drag is over, so the arrow keys can finish the job.
      onPointerUp={() => {
        if (manual) markerRef.current?.focus({ preventScroll: true });
      }}
      {...props}
    >
      <canvas ref={canvasRef} aria-hidden className="block h-full w-full" />
      <MarkerLine ref={markerRef} />
      <p className="sr-only">{describe(channels, snapshot)}</p>
    </div>
  );
}

function describe(channels: SpectrumChannel[], snapshot: SpectrumSnapshot): string {
  const parts = channels.map((channel, index) => {
    const name = channel.label ?? `channel ${index + 1}`;
    const m = snapshot.measurements[channel.id];
    if (!m || m.frequency === null || m.level === null) return `${name}: no tone found`;
    const level = formatLevel(20 * Math.log10(m.level), channel.unit);
    return `${name}: strongest tone ${formatSi(m.frequency, "Hz")} at ${level}`;
  });
  return `Spectrum analyzer. ${parts.join(". ")}.`;
}

function Setting({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <span className="inline-flex items-center gap-1.5 tabular-nums">
      <span className="text-muted-foreground">{label}</span>
      <span>{children}</span>
    </span>
  );
}

export type SpectrumReadoutProps = ComponentProps<"div">;

function Readout({ className, ...props }: SpectrumReadoutProps): ReactElement {
  const {
    channels,
    source,
    fftSize,
    window: windowFunction,
    averages,
    span,
    reference,
    dbPerDiv,
  } = useSpectrum();
  const bandwidth = ((source?.sampleRate ?? 0) / fftSize) * noiseBandwidth(windowFunction);
  return (
    <div
      data-slot="spectrum-readout"
      className={cn(
        "flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs tabular-nums",
        className,
      )}
      {...props}
    >
      {channels.map((channel, index) => (
        <span key={channel.id} className="inline-flex items-center gap-1.5">
          <span
            aria-hidden
            className="size-2 rounded-[2px]"
            style={{ background: channelColor(channel, index) }}
          />
          <span className="text-muted-foreground">{channel.label ?? `CH${index + 1}`}</span>
        </span>
      ))}
      <Setting label="Span">
        {formatSi(span.min, "Hz")} to {formatSi(span.max, "Hz")}
      </Setting>
      <Setting label="RBW">{formatSi(bandwidth, "Hz")}</Setting>
      <Setting label="Ref">
        {reference} {levelUnit(source?.unit)}
      </Setting>
      <span>{dbPerDiv} dB/div</span>
      <Setting label="Window">{WINDOW_NAMES[windowFunction]}</Setting>
      <Setting label="Avg">{averages > 1 ? averages : "off"}</Setting>
    </div>
  );
}

export type SpectrumMeasurementKey = "frequency" | "level" | "thd" | "snr" | "sinad" | "noiseFloor";

const MEASUREMENT_LABELS: Record<SpectrumMeasurementKey, string> = {
  frequency: "Freq",
  level: "Level",
  thd: "THD",
  snr: "SNR",
  sinad: "SINAD",
  noiseFloor: "Floor",
};

const DEFAULT_MEASUREMENTS: SpectrumMeasurementKey[] = [
  "frequency",
  "level",
  "thd",
  "snr",
  "sinad",
];

function formatMeasurement(
  key: SpectrumMeasurementKey,
  m: SpectrumMeasurements | undefined,
  unit: string | undefined,
): string {
  const value = m?.[key] ?? null;
  if (value === null) return "--";
  switch (key) {
    case "frequency":
      return formatSi(value, "Hz");
    case "level":
      return formatLevel(20 * Math.log10(value), unit);
    case "thd":
      return `${(value * 100).toFixed(value < 0.1 ? 2 : 1)} %`;
    case "snr":
    case "sinad":
      return `${value.toFixed(1)} dB`;
    case "noiseFloor":
      return formatLevel(value, unit);
  }
}

export type SpectrumMeasurementsProps = ComponentProps<"div"> & {
  /** Channel id. Defaults to the source channel. */
  channel?: string;
  items?: SpectrumMeasurementKey[];
};

function Measurements({
  channel: channelId,
  items = DEFAULT_MEASUREMENTS,
  className,
  ...props
}: SpectrumMeasurementsProps): ReactElement {
  const { channels, source, store } = useSpectrum();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  const channel = channels.find((c) => c.id === channelId) ?? source;
  const m = channel ? snapshot.measurements[channel.id] : undefined;

  return (
    <div
      data-slot="spectrum-measurements"
      className={cn("grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-5", className)}
      {...props}
    >
      {items.map((key) => (
        <ReadoutCell
          key={key}
          label={MEASUREMENT_LABELS[key]}
          value={formatMeasurement(key, m, channel?.unit)}
        />
      ))}
    </div>
  );
}

export type SpectrumMarkerProps = ComponentProps<"div">;

function Marker({ className, ...props }: SpectrumMarkerProps): ReactElement | null {
  const { source, marker, store } = useSpectrum();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  if (marker === "off") return null;
  const tone = snapshot.marker;
  const carrier = snapshot.peaks[0];

  return (
    <div
      data-slot="spectrum-marker-readout"
      className={cn("grid grid-cols-3 gap-x-4 gap-y-3 sm:grid-cols-5", className)}
      {...props}
    >
      <ReadoutCell label="Marker" value={tone ? formatSi(tone.frequency, "Hz", 4) : "--"} />
      <ReadoutCell
        label="Marker level"
        value={tone ? formatLevel(tone.level, source?.unit) : "--"}
      />
      <ReadoutCell
        label="To carrier"
        value={tone && carrier ? `${(tone.level - carrier.level).toFixed(1)} dBc` : "--"}
      />
    </div>
  );
}

export type SpectrumPeaksProps = ComponentProps<"table">;

function Peaks({ className, ...props }: SpectrumPeaksProps): ReactElement | null {
  const { source, peaks, store } = useSpectrum();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  if (peaks <= 0) return null;
  const carrier = snapshot.peaks[0];
  const listed = listedPeaks(snapshot.peaks, peaks);
  // Always as many rows as were asked for, so the table does not change height as peaks come and go.
  const rows = Array.from({ length: peaks }, (_, index) => ({
    number: index + 1,
    tone: listed[index],
  }));

  return (
    <table
      data-slot="spectrum-peaks"
      className={cn("w-full text-sm tabular-nums", className)}
      {...props}
    >
      <caption className="sr-only">Highest peaks, in order of frequency</caption>
      <thead>
        <tr className="text-muted-foreground text-xs [&>th]:pb-1.5 [&>th]:font-normal">
          <th scope="col" className="w-12 text-left">
            Peak
          </th>
          <th scope="col" className="text-right">
            Frequency
          </th>
          <th scope="col" className="text-right">
            Level
          </th>
          <th scope="col" className="text-right">
            To carrier
          </th>
        </tr>
      </thead>
      <tbody>
        {rows.map(({ number, tone }) => (
          <tr key={number} className="border-t [&>td]:py-1.5 [&>td]:text-right [&>td]:font-medium">
            <th scope="row" className="text-muted-foreground py-1.5 text-left font-normal">
              {number}
            </th>
            <td>{tone ? formatSi(tone.frequency, "Hz", 4) : "--"}</td>
            <td>{tone ? formatLevel(tone.level, source?.unit) : "--"}</td>
            <td>{tone && carrier ? `${(tone.level - carrier.level).toFixed(1)} dBc` : "--"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Status({ className, ...props }: ComponentProps<"span">): ReactElement {
  const { running, store } = useSpectrum();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  const text = !running ? "Stop" : snapshot.ready ? "Live" : "Waiting";
  return (
    <span
      data-slot="spectrum-status"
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

export const Spectrum = { Root, Screen, Readout, Measurements, Marker, Peaks, Status };

export type SpectrumAnalyzerProps = SpectrumRootProps & {
  title?: ReactNode;
  measurements?: SpectrumMeasurementKey[] | false;
};

export function SpectrumAnalyzer({
  title = "Spectrum analyzer",
  measurements = DEFAULT_MEASUREMENTS,
  className,
  children,
  ...props
}: SpectrumAnalyzerProps): ReactElement {
  return (
    <Root className={cn(INSTRUMENT_FRAME, className)} {...props}>
      <div className="flex items-center justify-between">
        <InstrumentLabel>{title}</InstrumentLabel>
        <Status />
      </div>
      <Screen />
      <Readout />
      {measurements ? <Measurements items={measurements} /> : null}
      <Marker />
      <Peaks />
      {children}
    </Root>
  );
}
