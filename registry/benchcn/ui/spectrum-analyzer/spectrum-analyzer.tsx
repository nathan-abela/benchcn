// benchcn.dev · spectrum-analyzer
// A working FFT spectrum analyzer: windowing, power averaging and max hold, a linear or log
// frequency axis that zooms into a dragged band, a marker that follows the highest peak or goes
// where it is put, a peak table, and THD, SNR and SINAD read from the bins. Canvas 2D, drawn at
// device pixel ratio.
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
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { type CanvasFrame, useCanvas } from "@/registry/benchcn/hooks/use-canvas";
import {
  channelToken,
  FOCUSABLE_DISABLED,
  TOUCH_TARGET,
  INSTRUMENT_FRAME,
  Readout as ReadoutCell,
  resolveCssColor,
  InstrumentTitle,
} from "@/registry/benchcn/lib/instrument";
import {
  clampSpan,
  createSpectrumProcessor,
  dbToPower,
  estimateTone,
  findPeaks,
  formatFrequencyTick,
  fractionToFrequency,
  type FrequencyScale,
  type FrequencySpan,
  type FrequencyTick,
  frequencyTicks,
  frequencyToFraction,
  levelAt,
  mainLobeBins,
  measureSpectrum,
  nearestPowerOfTwo,
  noiseBandwidth,
  panSpan,
  powerToDb,
  resolveSpan,
  type SpectrumMeasurements,
  type SpectrumProcessor,
  type WindowFunction,
  zoomSpan,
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
  /**
   * False until the source channel has handed over enough samples for one FFT, and again once it
   * has gone two seconds without a new sample.
   */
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
  /** Left edge of the screen in hertz, and as far left as it zooms out. */
  minFrequency?: number;
  /** Right edge of the screen in hertz, and as far right as it zooms out. Defaults to half the sample rate. */
  maxFrequency?: number;
  /** A drag across the screen zooms into that band, and a double-click shows the full span again. */
  zoomable?: boolean;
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

type SnapshotStore = {
  get: () => SpectrumSnapshot;
  subscribe: (listener: () => void) => () => void;
  due: (time: number) => boolean;
  /** Makes the next frame due, for a reading someone is waiting on. */
  hurry: () => void;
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
  /** What the screen shows. */
  span: FrequencySpan;
  /** The full span, which `span` zooms inside. */
  limits: FrequencySpan;
  /** `null` shows the full span. */
  setSpan: (span: FrequencySpan | null) => void;
  zoomable: boolean;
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
/** Milliseconds the samples may stay the same before the source counts as stopped. */
const STALE_AFTER = 2000;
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
/** The closest the screen zooms in. Fewer bins than this and the trace is a few straight lines. */
const MIN_BINS_ON_SCREEN = 16;
const ZOOM_STEP = 2;
/** One press of a pan button, as a share of the screen, so each view keeps half of the last. */
const PAN_STEP = 0.5;
/** Pixels a press must travel before it is a drag, so a click still places the marker. */
const DRAG_THRESHOLD = 4;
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

function getSamples(channel: SpectrumChannel): ArrayLike<number> {
  return typeof channel.data === "function" ? channel.data() : channel.data;
}

/**
 * A line style for each channel beside its hue, so two traces can be told apart without colour.
 * The first stays solid.
 */
const CHANNEL_DASHES: number[][] = [[], [6, 3], [2, 3], [8, 3, 2, 3]];

function channelDash(index: number): number[] {
  return CHANNEL_DASHES[index % CHANNEL_DASHES.length];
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

function narrowestSpan(sampleRate: number, fftSize: number): number {
  return (MIN_BINS_ON_SCREEN * sampleRate) / fftSize;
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
  zoomable = true,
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
  const sampleRate = source?.sampleRate ?? 1;
  const limits = useMemo(
    () => resolveSpan(sampleRate, size, frequencyScale, minFrequency, maxFrequency),
    [sampleRate, size, frequencyScale, minFrequency, maxFrequency],
  );
  // A zoom belongs to the limits it was made inside. New limits show the full span again.
  const [zoom, setZoom] = useState<{ limits: FrequencySpan; span: FrequencySpan } | null>(null);
  const span = zoom && zoom.limits === limits ? zoom.span : limits;
  const setSpan = useCallback(
    (next: FrequencySpan | null) => {
      const clamped = next && clampSpan(next, limits, narrowestSpan(sampleRate, size));
      const full = !clamped || (clamped.min <= limits.min && clamped.max >= limits.max);
      setZoom(full ? null : { limits, span: clamped });
    },
    [limits, sampleRate, size],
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
      limits,
      setSpan,
      zoomable,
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
      limits,
      setSpan,
      zoomable,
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
  dash: number[],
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
  ctx.setLineDash(dash);
  ctx.stroke(line);
  ctx.restore();
}

function drawHeldTrace(
  ctx: CanvasRenderingContext2D,
  line: Path2D,
  color: string,
  dash: number[],
): void {
  ctx.save();
  ctx.setLineDash(dash);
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

type ChannelProcessor = {
  key: string;
  processor: SpectrumProcessor;
  /** Frame time of the last sweep that had new samples. */
  sweptAt: number;
};

function processorFor(
  processors: Map<string, ChannelProcessor>,
  channel: SpectrumChannel,
  fftSize: number,
  windowFunction: WindowFunction,
): ChannelProcessor {
  // A different size, window or sample rate makes the running average meaningless: start again.
  const key = `${fftSize}:${windowFunction}:${channel.sampleRate}`;
  const current = processors.get(channel.id);
  if (current?.key === key) return current;
  const created = {
    key,
    processor: createSpectrumProcessor(fftSize, windowFunction),
    sweptAt: Number.NEGATIVE_INFINITY,
  };
  processors.set(channel.id, created);
  return created;
}

function searchPeaks(
  processor: SpectrumProcessor,
  measurements: SpectrumMeasurements | undefined,
  search: { resolution: number; span: FrequencySpan; bottom: number; window: WindowFunction },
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
  // A marker left outside a zoomed span waits at the nearest edge.
  const placed =
    marker === "manual" && markerFrequency !== null
      ? clamp(markerFrequency, span.min, span.max)
      : null;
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
      // Where it stands and not what it reads there: a level that moves ten times a second
      // would have a screen reader talk for as long as the marker has the focus.
      aria-valuetext={formatSi(frequency, "Hz")}
      // The line is its own handle: a press on it drags the marker, a press beside it does not.
      className={cn(
        className,
        "pointer-events-auto cursor-ew-resize focus-visible:outline-hidden pointer-coarse:w-11",
      )}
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
    setSpan,
    zoomable,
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
  const press = useRef<{ x: number; from: number; mode: "pending" | "marker" | "band" } | null>(
    null,
  );
  const [band, setBand] = useState<{ from: number; to: number } | null>(null);
  /** Where the marker was before each of the last two presses, for a double-click to put back. */
  const beforePress = useRef<[number | null, number | null]>([null, null]);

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

      // A hidden channel is not swept, so what it last measured goes with it. Kept, a hidden
      // source would go on feeding the marker and the peak table a spectrum that no longer moves.
      const live = processors.current;
      for (const id of live.keys()) {
        if (!channels.some((channel) => channel.id === id && channel.visible !== false)) {
          live.delete(id);
        }
      }
      // Readings are refreshed ten times a second while running, and on every redraw when stopped.
      const refresh = !running || store.due(time);
      const measurements: Record<string, SpectrumMeasurements> = {};
      channels.forEach((channel, index) => {
        if (channel.visible === false) return;
        const entry = processorFor(live, channel, fftSize, windowFunction);
        const { processor } = entry;
        // Stopped, the analyzer keeps what it last measured. It only reads once more when it
        // has nothing to show.
        if (running || processor.sweeps === 0) {
          if (processor.process(getSamples(channel), { averages, maxHold })) entry.sweptAt = time;
        }
        if (processor.sweeps === 0) return;

        const resolution = channel.sampleRate / fftSize;
        // One bin past each edge, so a zoomed trace runs off the screen instead of stopping
        // short of it. A log axis has no place for the bin at 0 Hz.
        const first = frequencyScale === "log" ? 1 : 0;
        const from = Math.max(first, Math.floor(span.min / resolution));
        const to = Math.min(processor.bins - 1, Math.ceil(span.max / resolution));
        const binToX = (bin: number) => toX(bin * resolution);
        const color = resolveCssColor(styles, channelColor(channel, index));
        const dash = channelDash(index);
        if (maxHold) {
          drawHeldTrace(ctx, tracePath(processor.held, from, to, binToX, toY, height), color, dash);
        }
        drawTrace(ctx, tracePath(processor.levels, from, to, binToX, toY, height), color, dash, {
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

      const entry = source ? live.get(source.id) : undefined;
      const processor = entry?.processor;
      if (!source || !entry || !processor || processor.sweeps === 0) {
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

      if (refresh) {
        // Stop holds a reading on purpose, so only a running analyzer can lose its source.
        const ready = !running || time - entry.sweptAt <= STALE_AFTER;
        store.publish({ ready, measurements, peaks: found, marker: tone }, time);
      }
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

  const { redraw } = useCanvas(canvasRef, { draw, running });
  // A marker or a span that moved is read on the next frame, not when the readings are next due
  // or when a loop slowed by reduced motion comes round.
  useEffect(() => {
    store.hurry();
    redraw();
  }, [markerFrequency, span, store, redraw]);

  const manual = marker === "manual";
  const fractionAt = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    return clamp((event.clientX - rect.left) / rect.width, 0, 1);
  };
  const frequencyAt = (fraction: number) =>
    fractionToFrequency(fraction, span.min, span.max, frequencyScale);

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (!manual && !zoomable)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    beforePress.current = [beforePress.current[1], markerFrequency];
    const from = fractionAt(event);
    // With zoom off the whole screen moves the marker. With it on only the marker line does,
    // and the rest of the screen waits to see whether the press is a click or a drag.
    if (manual && !zoomable) {
      press.current = { x: event.clientX, from, mode: "marker" };
      setMarkerFrequency(frequencyAt(from));
      return;
    }
    const onMarker = manual && markerRef.current?.contains(event.target as Node);
    press.current = { x: event.clientX, from, mode: onMarker ? "marker" : "pending" };
  };
  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = press.current;
    if (!current || !event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const moved = Math.abs(event.clientX - current.x) >= DRAG_THRESHOLD;
    if (current.mode === "pending" && moved) current.mode = "band";
    if (current.mode === "marker") setMarkerFrequency(frequencyAt(fractionAt(event)));
    if (current.mode === "band") setBand({ from: current.from, to: fractionAt(event) });
  };
  const onPointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    const current = press.current;
    press.current = null;
    setBand(null);
    if (!current) return;
    const to = fractionAt(event);
    if (current.mode === "band") {
      setSpan({ min: frequencyAt(current.from), max: frequencyAt(to) });
      return;
    }
    if (current.mode === "pending" && manual) setMarkerFrequency(frequencyAt(to));
    // Focus lands on the marker once the pointer is done, so the arrow keys can finish the job.
    if (manual) markerRef.current?.focus({ preventScroll: true });
  };
  const onPointerCancel = () => {
    press.current = null;
    setBand(null);
  };

  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);

  return (
    <div
      data-slot="spectrum-screen"
      // `dark` because the screen is emissive in both themes: traces take the bright channel values.
      className={cn(
        "dark relative isolate aspect-[5/4] w-full overflow-hidden rounded-lg border border-black/40 bg-[var(--scope-screen,oklch(0.17_0.004_80))] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04),inset_0_2px_12px_rgb(0_0_0/0.5)]",
        "after:pointer-events-none after:absolute after:inset-0 after:rounded-[inherit] after:bg-[radial-gradient(ellipse_at_center,transparent_55%,rgb(0_0_0/0.38)_100%)]",
        // Horizontal drags belong to the screen. Vertical ones still scroll the page on a phone.
        (manual || zoomable) && "touch-pan-y select-none",
        zoomable ? "cursor-crosshair" : manual && "cursor-ew-resize",
        className,
      )}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={onPointerCancel}
      onDoubleClick={() => {
        if (!zoomable) return;
        setSpan(null);
        // Its two clicks each placed the marker. It goes back to where it was before them.
        if (manual) setMarkerFrequency(beforePress.current[0]);
      }}
      {...props}
    >
      <canvas ref={canvasRef} aria-hidden className="block h-full w-full" />
      {band ? (
        <div
          aria-hidden
          data-slot="spectrum-zoom-band"
          className="pointer-events-none absolute inset-y-0 border-x border-white/60 bg-white/10"
          style={{
            left: `${Math.min(band.from, band.to) * 100}%`,
            width: `${Math.abs(band.to - band.from) * 100}%`,
          }}
        />
      ) : null}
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

/** The fundamental, wherever the screen is looking: a zoomed span still reads dBc against it. */
function carrierLevel(
  snapshot: SpectrumSnapshot,
  source: SpectrumChannel | undefined,
): number | null {
  const level = source ? snapshot.measurements[source.id]?.level : null;
  if (level) return 20 * Math.log10(level);
  return snapshot.peaks[0]?.level ?? null;
}

function formatToCarrier(tone: SpectrumTone | undefined | null, carrier: number | null): string {
  return tone && carrier !== null ? `${(tone.level - carrier).toFixed(1)} dBc` : "--";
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
          <svg aria-hidden width="14" height="8" className="shrink-0">
            <line
              x1="0"
              y1="4"
              x2="14"
              y2="4"
              stroke={channelColor(channel, index)}
              strokeWidth="2"
              strokeDasharray={channelDash(index).join(" ") || undefined}
            />
          </svg>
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
        value={formatToCarrier(tone, carrierLevel(snapshot, source))}
      />
    </div>
  );
}

export type SpectrumPeaksProps = ComponentProps<"table">;

function Peaks({ className, ...props }: SpectrumPeaksProps): ReactElement | null {
  const { source, peaks, store } = useSpectrum();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  if (peaks <= 0) return null;
  const carrier = carrierLevel(snapshot, source);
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
            <td>{formatToCarrier(tone, carrier)}</td>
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

export type SpectrumZoomProps = ComponentProps<"div">;

function Zoom({ className, ...props }: SpectrumZoomProps): ReactElement | null {
  const { source, fftSize, frequencyScale, span, limits, setSpan, zoomable, store } = useSpectrum();
  // The span is only said once a button here has changed it, not when the analyzer mounts.
  const [used, setUsed] = useState(false);
  if (!zoomable) return null;
  const zoomed = span !== limits;
  const slack = (span.max - span.min) * 1e-6;
  const change = (next: FrequencySpan | null) => {
    setUsed(true);
    setSpan(next);
  };
  const narrowest = narrowestSpan(source?.sampleRate ?? 1, fftSize);
  // About the marker when there is one, so what is being read stays where it is on the screen.
  const zoomBy = (factor: number) => {
    const middle = fractionToFrequency(0.5, span.min, span.max, frequencyScale);
    const anchor = store.get().marker?.frequency ?? middle;
    change(zoomSpan(span, factor, anchor, frequencyScale));
  };
  const panBy = (fraction: number) => change(panSpan(span, limits, fraction, frequencyScale));

  return (
    <div
      data-slot="spectrum-zoom"
      className={cn("flex items-center gap-1 pointer-coarse:gap-5", className)}
      {...props}
    >
      <Button
        variant="outline"
        size="icon-xs"
        aria-label="Zoom out"
        disabled={!zoomed}
        focusableWhenDisabled
        className={cn(FOCUSABLE_DISABLED, TOUCH_TARGET)}
        onClick={() => zoomBy(ZOOM_STEP)}
      >
        −
      </Button>
      <Button
        variant="outline"
        size="icon-xs"
        aria-label="Zoom in"
        disabled={span.max - span.min <= narrowest * 1.001}
        focusableWhenDisabled
        className={cn(FOCUSABLE_DISABLED, TOUCH_TARGET)}
        onClick={() => zoomBy(1 / ZOOM_STEP)}
      >
        +
      </Button>
      <Button
        variant="outline"
        size="icon-xs"
        aria-label="Pan to lower frequencies"
        disabled={span.min - limits.min <= slack}
        focusableWhenDisabled
        className={cn(FOCUSABLE_DISABLED, TOUCH_TARGET)}
        onClick={() => panBy(-PAN_STEP)}
      >
        ‹
      </Button>
      <Button
        variant="outline"
        size="icon-xs"
        aria-label="Pan to higher frequencies"
        disabled={limits.max - span.max <= slack}
        focusableWhenDisabled
        className={cn(FOCUSABLE_DISABLED, TOUCH_TARGET)}
        onClick={() => panBy(PAN_STEP)}
      >
        ›
      </Button>
      <Button
        variant="outline"
        size="xs"
        aria-label="Full span"
        disabled={!zoomed}
        focusableWhenDisabled
        className={cn(FOCUSABLE_DISABLED, TOUCH_TARGET)}
        onClick={() => change(null)}
      >
        Full
      </Button>
      <output className="sr-only">
        {used ? `Span ${formatSi(span.min, "Hz")} to ${formatSi(span.max, "Hz")}` : ""}
      </output>
    </div>
  );
}

export const Spectrum = { Root, Screen, Readout, Measurements, Marker, Peaks, Status, Zoom };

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
      <div className="flex flex-wrap items-center justify-between gap-2">
        <InstrumentTitle>{title}</InstrumentTitle>
        {/* Five buttons at touch spacing do not fit beside the status on a narrow phone. */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <Status />
          <Zoom />
        </div>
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
