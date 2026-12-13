// benchcn.dev · thermal-camera
// A thermal array as a camera: the picture with its colour scale and a cursor, the hottest
// reading on a tile that warns and alarms, and a trend of the hottest, mean and coldest cell.
// One Run and Stop holds all of it. Runs on the mock device until you pass a source.
import {
  type ComponentProps,
  type ReactElement,
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useRingBuffer } from "@/registry/benchcn/hooks/use-ring-buffer";
import type { StripSeries } from "@/registry/benchcn/hooks/use-strip-series";
import { INSTRUMENT_FRAME, InstrumentLabel } from "@/registry/benchcn/lib/instrument";
import { createMockDevice } from "@/registry/benchcn/lib/mock-device";
import type { SourceHandle } from "@/registry/benchcn/lib/source-store";
import type { StripPoint } from "@/registry/benchcn/lib/strip-math";
import { frameStats, type ThermalStats } from "@/registry/benchcn/lib/thermal-math";
import { SensorTile } from "@/registry/benchcn/ui/sensor-tile/sensor-tile";
import { StripChart } from "@/registry/benchcn/ui/strip-chart/strip-chart";
import { Thermal } from "@/registry/benchcn/ui/thermal-grid/thermal-grid";

export type ThermalCameraProps = ComponentProps<"section"> & {
  /**
   * Any source handle whose device sends each frame as one `block` message on the channel.
   * Without one the block runs its own mock device.
   */
  source?: SourceHandle;
  title?: string;
  /** `kiosk` fills an 800×480 touchscreen with the picture and three tiles. */
  layout?: "grid" | "kiosk";
  /** Channel ids, if your device names them differently. */
  channels?: Partial<typeof DEFAULT_CHANNELS>;
  rows?: number;
  columns?: number;
  /** Value painted in the first colour of the map. Follows the coldest cell when left out. */
  min?: number;
  /** Value painted in the last colour of the map. Follows the hottest cell when left out. */
  max?: number;
  unit?: string;
  /** Hottest reading above which the tile warns. */
  warnAbove?: number;
  /** Hottest reading above which the tile alarms. */
  alarmAbove?: number;
  /** Swaps left and right, for a sensor that faces the person looking at the screen. */
  mirror?: boolean;
  /** Swaps top and bottom, for a sensor mounted upside down. */
  flip?: boolean;
};

const DEFAULT_CHANNELS = {
  /** One frame a block, row by row from the top left. */
  frame: "thermal",
};

/** Milliseconds between the readings the tiles and the trend are made of. */
const TREND_INTERVAL = 1000;
/** Readings kept for the trend and its CSV export: an hour at one a second. */
const TREND_CAPACITY = 3600;
const TREND_SECONDS = 60;

type Feed = {
  /** The newest frame, one value per cell. Shorter until a whole frame has arrived. */
  frame: () => ArrayLike<number>;
  /** When that frame arrived, in milliseconds. Undefined until one has. */
  arrivedAt: () => number | undefined;
};

type PanelProps = Omit<ThermalCameraProps, "source" | "channels" | "rows" | "columns"> & {
  feed: Feed;
  rows: number;
  columns: number;
};

export function ThermalCamera({
  source,
  channels,
  rows = 24,
  columns = 32,
  ...props
}: ThermalCameraProps): ReactElement {
  return source ? (
    <SourcePanel
      // The ring buffer is sized once. A new grid gets a new one.
      key={rows * columns}
      source={source}
      channel={channels?.frame ?? DEFAULT_CHANNELS.frame}
      rows={rows}
      columns={columns}
      {...props}
    />
  ) : (
    <MockPanel rows={rows} columns={columns} {...props} />
  );
}

function MockPanel({ rows, columns, ...props }: Omit<PanelProps, "feed">): ReactElement {
  const [device] = useState(() => createMockDevice({ seed: 7 }));
  const feed = useMemo<Feed>(
    () => ({
      frame: () => device.thermalFrame(Date.now(), rows, columns),
      arrivedAt: () => Date.now(),
    }),
    [device, rows, columns],
  );
  return <Panel feed={feed} rows={rows} columns={columns} {...props} />;
}

function SourcePanel({
  source,
  channel,
  rows,
  columns,
  ...props
}: Omit<PanelProps, "feed"> & { source: SourceHandle; channel: string }): ReactElement {
  const cells = rows * columns;
  // Exactly one frame fits, so the buffer always holds the newest.
  const { buffer } = useRingBuffer(source.store, channel, { capacity: cells });
  const feed = useMemo<Feed>(
    () => ({
      frame: () => buffer.tail(cells).values,
      arrivedAt: () => buffer.latest?.time,
    }),
    [buffer, cells],
  );
  return <Panel feed={feed} rows={rows} columns={columns} {...props} />;
}

type Trend = {
  /** The newest reading. Null until a frame has arrived. */
  stats: ThermalStats | null;
  at: number | undefined;
  hottest: StripPoint[];
  mean: StripPoint[];
  coldest: StripPoint[];
};

const EMPTY_TREND: Trend = { stats: null, at: undefined, hottest: [], mean: [], coldest: [] };

function extend(points: StripPoint[], t: number, v: number): StripPoint[] {
  return [...points, { t, v }].slice(-TREND_CAPACITY);
}

/**
 * Reads the frame once a second into the hottest, mean and coldest cell over time. A frame that
 * has not changed since the last reading is not read again, so a link that stops leaves a gap.
 */
function useTrend(feed: Feed, cells: number, running: boolean): Trend {
  const [trend, setTrend] = useState(EMPTY_TREND);

  useEffect(() => {
    if (!running) return;
    let last: number | undefined;
    const read = () => {
      const at = feed.arrivedAt();
      const frame = feed.frame();
      if (at === undefined || at === last || frame.length < cells) return;
      const stats = frameStats(frame, cells);
      if (!stats) return;
      last = at;
      const now = Date.now();
      setTrend((trend) => ({
        stats,
        at,
        hottest: extend(trend.hottest, now, stats.max),
        mean: extend(trend.mean, now, stats.mean),
        coldest: extend(trend.coldest, now, stats.min),
      }));
    };
    read();
    const timer = window.setInterval(read, TREND_INTERVAL);
    return () => window.clearInterval(timer);
  }, [feed, cells, running]);

  return trend;
}

function recent(points: StripPoint[]): number[] {
  return points.slice(-TREND_SECONDS).map((point) => point.v);
}

function Panel({
  feed,
  rows,
  columns,
  title = "Thermal camera",
  layout = "grid",
  min,
  max,
  unit = "°C",
  warnAbove = 40,
  alarmAbove = 60,
  mirror,
  flip,
  className,
  ...props
}: PanelProps): ReactElement {
  const kiosk = layout === "kiosk";
  const [running, setRunning] = useState(true);
  const [smooth, setSmooth] = useState(false);
  const trend = useTrend(feed, rows * columns, running);
  const data = useCallback(() => feed.frame(), [feed]);
  // A reading held by Stop is old on purpose, so only a running camera can go stale.
  const updatedAt = running ? trend.at : undefined;

  const series = useMemo<StripSeries[]>(
    () => [
      { id: "hottest", label: "Hottest", unit, points: trend.hottest },
      { id: "mean", label: "Mean", unit, points: trend.mean },
      { id: "coldest", label: "Coldest", unit, points: trend.coldest },
    ],
    [trend, unit],
  );

  const hottest = (
    <SensorTile
      label="Hottest"
      value={trend.stats?.max}
      unit={unit}
      precision={1}
      thresholds={{ min, max, warnAbove, high: alarmAbove }}
      history={recent(trend.hottest)}
      updatedAt={updatedAt}
    />
  );

  return (
    <section
      data-slot="thermal-camera"
      data-layout={layout}
      className={cn(
        // The columns follow the width the block is given, not the width of the window.
        "bg-background text-foreground @container flex flex-col gap-4",
        kiosk && "h-[480px] w-[800px] overflow-hidden p-4",
        className,
      )}
      {...props}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <InstrumentLabel>{title}</InstrumentLabel>
        <div className="flex items-center gap-3">
          <span className="text-muted-foreground text-xs tabular-nums">
            {columns} × {rows}
          </span>
          <Button
            variant={smooth ? "secondary" : "outline"}
            size="sm"
            aria-pressed={smooth}
            onClick={() => setSmooth((on) => !on)}
          >
            Smooth
          </Button>
          <Button
            variant={running ? "outline" : "default"}
            size="sm"
            onClick={() => setRunning((r) => !r)}
          >
            {running ? "Stop" : "Run"}
          </Button>
        </div>
      </header>

      <div
        className={cn(
          "grid gap-4 *:min-w-0",
          kiosk
            ? "min-h-0 flex-1 grid-cols-[minmax(0,1fr)_15.5rem]"
            : "items-start @3xl:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]",
        )}
      >
        <Thermal.Root
          data={data}
          rows={rows}
          columns={columns}
          min={min}
          max={max}
          unit={unit}
          smooth={smooth}
          mirror={mirror}
          flip={flip}
          running={running}
          className={kiosk ? "min-h-0" : INSTRUMENT_FRAME}
        >
          {kiosk ? (
            // The picture is as large as fits both ways, whatever shape the grid is.
            <div className="[container-type:size] flex min-h-0 flex-1 items-center justify-center">
              <Thermal.Screen style={{ width: `min(100cqw, 100cqh * ${columns} / ${rows})` }} />
            </div>
          ) : (
            <>
              <div className="flex items-center justify-between gap-2">
                <InstrumentLabel>Picture</InstrumentLabel>
                <Thermal.Status />
              </div>
              <Thermal.Screen />
            </>
          )}
          <Thermal.Legend />
          {kiosk ? null : <Thermal.Cursor />}
        </Thermal.Root>

        {kiosk ? (
          <div className="flex min-h-0 flex-col gap-4 *:flex-1 *:justify-between">
            {hottest}
            <SensorTile
              label="Mean"
              value={trend.stats?.mean}
              unit={unit}
              precision={1}
              history={recent(trend.mean)}
              updatedAt={updatedAt}
            />
            <SensorTile
              label="Coldest"
              value={trend.stats?.min}
              unit={unit}
              precision={1}
              history={recent(trend.coldest)}
              updatedAt={updatedAt}
            />
          </div>
        ) : (
          <div className="flex flex-col gap-4">
            {hottest}
            <StripChart
              title="Last minute"
              series={series}
              seconds={TREND_SECONDS}
              height={200}
              paused={!running}
              onPausedChange={(paused) => setRunning(!paused)}
              exportName="thermal-camera"
            />
          </div>
        )}
      </div>
    </section>
  );
}
