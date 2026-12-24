// benchcn.dev · thermal-grid
// A live heatmap of a thermal array sensor: every cell painted through a colour map, as hard
// cells or blended smooth, with a colour scale, minimum, maximum and mean readouts, a mark on the
// hottest cell and a cursor that reads any cell. Canvas 2D, drawn at device pixel ratio.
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
  cellAt,
  cellIndex,
  cellOf,
  colorRange,
  copyFrame,
  frameStats,
  moveCell,
  orientFrame,
  paintFrame,
  smoothScale,
  type ThermalCell,
  type ThermalRange,
  upsample,
} from "@/registry/benchcn/lib/thermal-math";

export type { ThermalCell, ThermalRange };

/** One value per cell. `null` and `NaN` are cells with no reading. */
export type ThermalFrame = ArrayLike<number | null>;

export type ThermalData = ThermalFrame | (() => ThermalFrame);

export type ThermalReading = ThermalCell & {
  /** Null where the cell has no reading. */
  value: number | null;
};

export type ThermalSnapshot = {
  /**
   * False until a frame with a value for every cell has arrived, and again once the frame has
   * gone five seconds without changing.
   */
  ready: boolean;
  min: number | null;
  max: number | null;
  mean: number | null;
  /** What the colour map covers. */
  range: ThermalRange | null;
  hottest: ThermalReading | null;
  /** What the cursor reads, once it has been placed. */
  cursor: ThermalReading | null;
};

export type ThermalRootProps = ComponentProps<"div"> & {
  /**
   * One value per cell, row by row from the top left. Pass a function to let the grid pull a
   * fresh frame every time it draws.
   */
  data: ThermalData;
  rows: number;
  columns: number;
  /** Value painted in the first colour of the map. Follows the coldest cell when left out. */
  min?: number;
  /** Value painted in the last colour of the map. Follows the hottest cell when left out. */
  max?: number;
  unit?: string;
  /** `inferno`, `viridis`, or your own `#rrggbb` stops from the lowest value to the highest. */
  colorMap?: ColorMap;
  /** Blends from one cell to the next. Off paints every cell as a hard square. */
  smooth?: boolean;
  /** Swaps left and right, for a sensor that faces the person looking at the screen. */
  mirror?: boolean;
  /** Swaps top and bottom, for a sensor mounted upside down. */
  flip?: boolean;
  running?: boolean;
};

type SnapshotStore = {
  get: () => ThermalSnapshot;
  subscribe: (listener: () => void) => () => void;
  due: (time: number) => boolean;
  /** Makes the next frame due, for a reading someone is waiting on. */
  hurry: () => void;
  publish: (next: ThermalSnapshot, time: number) => void;
};

type ThermalContextValue = {
  data: ThermalData;
  rows: number;
  columns: number;
  min: number | undefined;
  max: number | undefined;
  unit: string;
  /** The stops of the colour map, as a CSS gradient lists them. */
  colors: string;
  smooth: boolean;
  mirror: boolean;
  flip: boolean;
  running: boolean;
  cursor: ThermalCell | null;
  setCursor: (cursor: ThermalCell | null) => void;
  store: SnapshotStore;
};

const ThermalContext = createContext<ThermalContextValue | null>(null);

const EMPTY_SNAPSHOT: ThermalSnapshot = {
  ready: false,
  min: null,
  max: null,
  mean: null,
  range: null,
  hottest: null,
  cursor: null,
};
const PUBLISH_INTERVAL = 100;
/**
 * Milliseconds a frame may stay the same before the source counts as stopped. The slowest thermal
 * arrays send a frame every two seconds, and the noise of a real one changes every frame.
 */
const STALE_AFTER = 5000;
const SCREEN_FALLBACK = "oklch(0.17 0.004 80)";
/** Radius of the ring on the hottest cell, as a share of the cell and in pixels at either end. */
const HOTTEST_RING = { share: 0.3, min: 4, max: 9 };
const CURSOR_KEYS: Record<string, { x: number; y: number }> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
};
const STAY = { x: 0, y: 0 };

function useThermal(): ThermalContextValue {
  const context = use(ThermalContext);
  if (!context) throw new Error("Thermal parts must be rendered inside <Thermal.Root>.");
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

function getFrame(data: ThermalData): ThermalFrame {
  return typeof data === "function" ? data() : data;
}

function formatNumber(value: number | null | undefined): string {
  return value === null || value === undefined ? "--" : value.toFixed(1);
}

function formatValue(value: number | null | undefined, unit: string): string {
  return `${formatNumber(value)} ${unit}`.trim();
}

function cellName(cell: ThermalCell): string {
  return `Row ${cell.row + 1}, column ${cell.column + 1}`;
}

function sameCell(a: ThermalCell | null, b: ThermalCell | null): boolean {
  return a?.row === b?.row && a?.column === b?.column;
}

function wholeAtLeastOne(value: number): number {
  return Number.isFinite(value) ? Math.max(1, Math.floor(value)) : 1;
}

function Root({
  data,
  rows,
  columns,
  min,
  max,
  unit = "°C",
  colorMap = "inferno",
  smooth = false,
  mirror = false,
  flip = false,
  running = true,
  className,
  ...props
}: ThermalRootProps): ReactElement {
  const store = useMemo(() => createSnapshotStore(), []);
  const [placed, setPlaced] = useState<ThermalCell | null>(null);
  const gridRows = wholeAtLeastOne(rows);
  const gridColumns = wholeAtLeastOne(columns);
  // A cursor placed on a larger grid stays inside a smaller one.
  const cursor = useMemo(
    () => placed && moveCell(placed, STAY, gridRows, gridColumns),
    [placed, gridRows, gridColumns],
  );
  // The same cell again, as a drag across one cell sends, changes nothing.
  const setCursor = useCallback((next: ThermalCell | null) => {
    setPlaced((current) => (sameCell(current, next) ? current : next));
  }, []);
  const colors = colorMapStops(colorMap).join(", ");
  const value = useMemo<ThermalContextValue>(
    () => ({
      data,
      rows: gridRows,
      columns: gridColumns,
      min,
      max,
      unit,
      colors,
      smooth,
      mirror,
      flip,
      running,
      cursor,
      setCursor,
      store,
    }),
    [
      data,
      gridRows,
      gridColumns,
      min,
      max,
      unit,
      colors,
      smooth,
      mirror,
      flip,
      running,
      cursor,
      setCursor,
      store,
    ],
  );

  return (
    <ThermalContext value={value}>
      <div data-slot="thermal-grid" className={cn("flex flex-col gap-3", className)} {...props} />
    </ThermalContext>
  );
}

/** The frame as pixels: one a cell for hard cells, several a cell once it is blended smooth. */
type Picture = {
  key: string;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  image: ImageData;
  /** Where a smooth frame is blended up. Null when the frame is painted as it comes. */
  values: Float32Array | null;
  lut: Uint8ClampedArray;
};

function drawHottest(
  ctx: CanvasRenderingContext2D,
  cell: ThermalCell,
  cellWidth: number,
  cellHeight: number,
): void {
  const { share, min, max } = HOTTEST_RING;
  const radius = Math.min(max, Math.max(min, Math.min(cellWidth, cellHeight) * share));
  ctx.beginPath();
  ctx.arc((cell.column + 0.5) * cellWidth, (cell.row + 0.5) * cellHeight, radius, 0, Math.PI * 2);
  // Dark under light, so the ring shows on the pale end of a map as well as on the dark end.
  ctx.lineWidth = 3.5;
  ctx.strokeStyle = "rgb(0 0 0 / 0.6)";
  ctx.stroke();
  ctx.lineWidth = 1.5;
  ctx.strokeStyle = "rgb(255 255 255)";
  ctx.stroke();
}

function readingAt(frame: Float32Array, cell: ThermalCell, columns: number): ThermalReading {
  const value = frame[cellIndex(cell, columns)];
  return { ...cell, value: Number.isFinite(value) ? value : null };
}

export type ThermalScreenProps = ComponentProps<"div">;

function Screen({ className, style, ...props }: ThermalScreenProps): ReactElement {
  const {
    data,
    rows,
    columns,
    min,
    max,
    unit,
    colors,
    smooth,
    mirror,
    flip,
    running,
    cursor,
    setCursor,
    store,
  } = useThermal();
  const cells = rows * columns;
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const held = useRef<Float32Array | null>(null);
  /** Frame time the held frame last changed at. */
  const changedAt = useRef(Number.NEGATIVE_INFINITY);
  const turned = useRef<Float32Array | null>(null);
  const picture = useRef<Picture | null>(null);

  const draw = useCallback(
    ({ ctx, width, height, time }: CanvasFrame) => {
      const styles = getComputedStyle(ctx.canvas);
      ctx.fillStyle = styles.getPropertyValue("--scope-screen").trim() || SCREEN_FALLBACK;
      ctx.fillRect(0, 0, width, height);

      // Stopped, the grid keeps the frame it has. It only reads once more when it has none. The
      // frame is copied, since a source may hand over the buffer it writes the next one into.
      if (running || held.current?.length !== cells) {
        const next = getFrame(data);
        if (next.length < cells) {
          held.current = null;
        } else {
          const kept = held.current?.length === cells ? held.current : null;
          const frame = kept ?? new Float32Array(cells);
          if (copyFrame(next, cells, frame) || !kept) changedAt.current = time;
          held.current = frame;
        }
      }
      let frame = held.current;
      // Turned on the way to the screen, so a held frame still follows `mirror` and `flip`.
      if (frame && (mirror || flip)) {
        if (turned.current?.length !== cells) turned.current = new Float32Array(cells);
        frame = orientFrame(frame, rows, columns, mirror, flip, turned.current);
      }
      const stats = frame && frameStats(frame, cells);
      if (!frame || !stats) {
        if (store.get().ready) store.publish(EMPTY_SNAPSHOT, time);
        return;
      }
      const range = colorRange(stats, min, max);

      const scale = smooth ? smoothScale(rows, columns) : 1;
      const pictureKey = `${rows}:${columns}:${scale}:${colors}`;
      let current = picture.current;
      if (current?.key !== pictureKey) {
        const canvas = current?.canvas ?? ctx.canvas.ownerDocument.createElement("canvas");
        canvas.width = columns * scale;
        canvas.height = rows * scale;
        const pictureCtx = canvas.getContext("2d");
        if (!pictureCtx) return;
        current = {
          key: pictureKey,
          canvas,
          ctx: pictureCtx,
          image: pictureCtx.createImageData(canvas.width, canvas.height),
          values: scale > 1 ? new Float32Array(canvas.width * canvas.height) : null,
          lut: createColorLut(colors.split(", ")),
        };
        picture.current = current;
      }
      const values = current.values ? upsample(frame, rows, columns, scale, current.values) : frame;
      paintFrame(current.image.data, values, values.length, current.lut, range);
      current.ctx.putImageData(current.image, 0, 0);
      ctx.imageSmoothingEnabled = smooth;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(current.canvas, 0, 0, width, height);

      const hottest = cellOf(stats.hottest, columns);
      drawHottest(ctx, hottest, width / columns, height / rows);

      // Readings are refreshed ten times a second while running, and on every redraw when stopped.
      if (running && !store.due(time)) return;
      store.publish(
        {
          // Stop holds a frame on purpose, so only a running grid can lose its source.
          ready: !running || time - changedAt.current <= STALE_AFTER,
          min: stats.min,
          max: stats.max,
          mean: stats.mean,
          range,
          hottest: { ...hottest, value: stats.max },
          cursor: cursor && readingAt(frame, cursor, columns),
        },
        time,
      );
    },
    [data, rows, columns, cells, min, max, colors, smooth, mirror, flip, running, cursor, store],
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
  const middle = { row: Math.floor(rows / 2), column: Math.floor(columns / 2) };

  const place = (event: ReactPointerEvent<HTMLDivElement>) => {
    const rect = event.currentTarget.getBoundingClientRect();
    setCursor(
      cellAt(
        (event.clientX - rect.left) / rect.width,
        (event.clientY - rect.top) / rect.height,
        rows,
        columns,
      ),
    );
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
    const from = cursor ?? middle;
    const step = CURSOR_KEYS[event.key];
    if (step) setCursor(moveCell(from, step, rows, columns));
    else if (event.key === "Home") setCursor({ row: from.row, column: 0 });
    else if (event.key === "End") setCursor({ row: from.row, column: columns - 1 });
    else if (event.key === "Escape") setCursor(null);
    else return;
    event.preventDefault();
  };

  return (
    <div
      data-slot="thermal-grid-screen"
      // `dark` because the screen is emissive in both themes.
      className={cn(
        "dark has-focus-visible:ring-ring/50 relative isolate w-full overflow-hidden rounded-lg border border-black/40 bg-[var(--scope-screen,oklch(0.17_0.004_80))] shadow-[inset_0_0_0_1px_rgb(255_255_255/0.04),inset_0_2px_12px_rgb(0_0_0/0.5)] has-focus-visible:ring-[3px]",
        // A ring is a shadow, and forced colours drop shadows. The outline goes on the screen,
        // which would clip one drawn round the cursor inside it.
        "forced-colors:has-focus-visible:outline-2 forced-colors:has-focus-visible:outline-offset-2",
        className,
      )}
      // Square cells: the screen takes the shape of the grid.
      style={{ aspectRatio: `${columns} / ${rows}`, ...style }}
      {...props}
    >
      <canvas ref={canvasRef} aria-hidden className="absolute inset-0 h-full w-full" />
      <div
        // A native range input moves along one line. This cursor moves along the rows and the
        // columns.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="slider"
        tabIndex={0}
        data-slot="thermal-grid-cursor"
        aria-label="Cursor"
        aria-valuemin={1}
        aria-valuemax={cells}
        aria-valuenow={cellIndex(cursor ?? middle, columns) + 1}
        // Where it stands and not what it reads there: a value that moves ten times a second
        // would have a screen reader talk for as long as the cursor has the focus.
        aria-valuetext={snapshot.cursor ? cellName(snapshot.cursor) : "Not placed"}
        // Horizontal drags belong to the cursor. Vertical ones still scroll the page on a phone.
        className="absolute inset-0 cursor-crosshair touch-pan-y outline-none select-none"
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerCancel={onPointerCancel}
        onKeyDown={onKeyDown}
      >
        {cursor ? (
          <span
            aria-hidden
            className="pointer-events-none absolute shadow-[inset_0_0_0_1.5px_rgb(255_255_255),0_0_0_1.5px_rgb(0_0_0/0.6)]"
            style={{
              left: `${(cursor.column / columns) * 100}%`,
              top: `${(cursor.row / rows) * 100}%`,
              width: `${100 / columns}%`,
              height: `${100 / rows}%`,
            }}
          />
        ) : null}
      </div>
      <p className="sr-only">{describe(rows, columns, unit, snapshot)}</p>
    </div>
  );
}

function describe(rows: number, columns: number, unit: string, snapshot: ThermalSnapshot): string {
  const size = `Thermal image, ${rows} rows by ${columns} columns`;
  const { hottest } = snapshot;
  if (!hottest) return `${size}. No frame yet.`;
  const span = `${formatValue(snapshot.min, unit)} to ${formatValue(snapshot.max, unit)}`;
  return `${size}. ${span}, mean ${formatValue(snapshot.mean, unit)}. Hottest at row ${hottest.row + 1}, column ${hottest.column + 1}.`;
}

export type ThermalLegendProps = ComponentProps<"div">;

function Legend({ className, ...props }: ThermalLegendProps): ReactElement {
  const { colors, min, max, unit, store } = useThermal();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  // An end that was given reads as it was given. One that follows the frame reads like the
  // readouts, to one decimal place.
  const low = min === undefined ? formatNumber(snapshot.range?.min) : String(min);
  const high = max === undefined ? formatNumber(snapshot.range?.max) : String(max);
  return (
    <div
      data-slot="thermal-grid-legend"
      className={cn("flex items-center gap-2 text-xs tabular-nums", className)}
      {...props}
    >
      <span className="text-muted-foreground">{low}</span>
      <span className="sr-only">to</span>
      <span
        aria-hidden
        className="h-2 min-w-0 flex-1 rounded-full"
        style={{ background: `linear-gradient(to right, ${colors})` }}
      />
      <span className="text-muted-foreground">
        {high} {unit}
      </span>
    </div>
  );
}

export type ThermalReadoutProps = ComponentProps<"div">;

function Readout({ className, ...props }: ThermalReadoutProps): ReactElement {
  const { unit, store } = useThermal();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  return (
    <div
      data-slot="thermal-grid-readout"
      className={cn("grid grid-cols-3 gap-x-4 gap-y-3", className)}
      {...props}
    >
      <ReadoutCell label="Min" value={formatNumber(snapshot.min)} unit={unit} />
      <ReadoutCell label="Max" value={formatNumber(snapshot.max)} unit={unit} />
      <ReadoutCell label="Mean" value={formatNumber(snapshot.mean)} unit={unit} />
    </div>
  );
}

export type ThermalCursorProps = ComponentProps<"div">;

function Cursor({ className, ...props }: ThermalCursorProps): ReactElement {
  const { unit, store } = useThermal();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  // Until the cursor is placed the readout follows the hottest cell.
  const reading = snapshot.cursor ?? snapshot.hottest;

  return (
    <div
      data-slot="thermal-grid-cursor-readout"
      className={cn("grid grid-cols-3 gap-x-4 gap-y-3", className)}
      {...props}
    >
      <ReadoutCell
        className="col-span-2"
        label={snapshot.cursor ? "Cursor" : "Hottest"}
        value={reading ? cellName(reading) : "--"}
      />
      <ReadoutCell label="Reading" value={formatNumber(reading?.value)} unit={unit} />
    </div>
  );
}

function Status({ className, ...props }: ComponentProps<"span">): ReactElement {
  const { running, store } = useThermal();
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_SNAPSHOT);
  const text = !running ? "Stop" : snapshot.ready ? "Live" : "Waiting";
  return (
    <span
      data-slot="thermal-grid-status"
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

export const Thermal = { Root, Screen, Legend, Readout, Cursor, Status };

export type ThermalGridProps = ThermalRootProps & {
  title?: ReactNode;
};

export function ThermalGrid({
  title = "Thermal grid",
  className,
  children,
  ...props
}: ThermalGridProps): ReactElement {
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
