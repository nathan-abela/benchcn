// benchcn.dev · can-monitor
// A live CAN bus monitor. One table holds a row for every identifier on the bus, with its newest
// bytes, the bytes that just changed marked, its period and its count. The other is a trace of
// frames in the order they came. Pause holds both still, a filter narrows them to one node, and
// names turn identifiers into words. Real tables, redrawn ten times a second however fast the bus
// runs.
import {
  type ComponentProps,
  createContext,
  memo,
  type ReactElement,
  type ReactNode,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  type CanBus,
  type CanFilter,
  type CanIdentifier,
  type CanNames,
  type CanSnapshot,
  type CanTraceEntry,
  changedBytes,
  createCanFilter,
  EMPTY_CAN_SNAPSHOT,
  formatCanAge,
  formatCanByte,
  formatCanId,
  formatCanInterval,
  formatTraceTime,
  isQuiet,
} from "@/registry/benchcn/lib/can";
import {
  INSTRUMENT_FRAME,
  useReducedMotion,
  InstrumentTitle,
} from "@/registry/benchcn/lib/instrument";

export type { CanBus, CanFrame, CanNames } from "@/registry/benchcn/lib/can";

export type CanRootProps = ComponentProps<"div"> & {
  /** Where the frames are, from `createCanBus()`. Push every frame you receive into it. */
  bus: CanBus;
  /** Words for identifiers, keyed by identifier: `{ 0x1a0: "Motor" }`. */
  names?: CanNames;
  /** What the filter holds to begin with. */
  defaultFilter?: string;
  /** Milliseconds a changed byte stays marked. */
  changeHold?: number;
  /** Milliseconds without a frame before an identifier reads as quiet. */
  quietAfter?: number;
};

type CanContextValue = {
  snapshot: CanSnapshot;
  /** The identifiers the filter lets through. */
  shown: CanIdentifier[];
  names: CanNames;
  matches: CanFilter;
  filter: string;
  changeFilter: (next: string) => void;
  paused: boolean;
  togglePause: () => void;
  clear: () => void;
  changeHold: number;
  quietAfter: number;
  traceView: TraceViewStore;
};

type TraceView = { following: boolean; top: number };

/** Where the trace is scrolled to. Kept above the trace, which a tab unmounts while it is hidden. */
type TraceViewStore = { get: () => TraceView; set: (next: TraceView) => void };

function createTraceView(): TraceViewStore {
  let view: TraceView = { following: true, top: 0 };
  return {
    get: () => view,
    set(next) {
      view = next;
    },
  };
}

const CanContext = createContext<CanContextValue | null>(null);

function useCan(): CanContextValue {
  const context = use(CanContext);
  if (!context) throw new Error("Can parts must be rendered inside <Can.Root>.");
  return context;
}

const REFRESH_INTERVAL = 100;
/** Under reduced motion the tables change four times a second, as the canvas instruments do. */
const REDUCED_MOTION_INTERVAL = 250;
const NO_NAMES: CanNames = {};

type SnapshotStore = {
  get: () => CanSnapshot;
  subscribe: (listener: () => void) => () => void;
  /** Reads the bus again and tells React. */
  refresh: () => void;
};

function createSnapshotStore(bus: CanBus): SnapshotStore {
  let snapshot = EMPTY_CAN_SNAPSHOT;
  const listeners = new Set<() => void>();
  return {
    get: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh() {
      snapshot = bus.snapshot();
      for (const listener of listeners) listener();
    },
  };
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

function Root({
  bus,
  names = NO_NAMES,
  defaultFilter = "",
  changeHold = 1000,
  quietAfter = 3000,
  className,
  children,
  ...props
}: CanRootProps): ReactElement {
  const store = useMemo(() => createSnapshotStore(bus), [bus]);
  const snapshot = useSyncExternalStore(store.subscribe, store.get, () => EMPTY_CAN_SNAPSHOT);
  const [paused, setPaused] = useState(false);
  const [filter, setFilter] = useState(defaultFilter);
  // Only what a control did is announced. The frames themselves never are, they would not stop.
  const [announcement, setAnnouncement] = useState("");
  // The same words twice in a row leave the live region as it was, and nothing is said. A
  // no-break space on the end makes the second time new.
  const announce = useCallback(
    (text: string) => setAnnouncement((last) => (last === text ? `${text}\u00a0` : text)),
    [],
  );
  const interval = useReducedMotion() ? REDUCED_MOTION_INTERVAL : REFRESH_INTERVAL;

  useEffect(() => {
    if (paused) return;
    store.refresh();
    const timer = window.setInterval(store.refresh, interval);
    return () => window.clearInterval(timer);
  }, [store, paused, interval]);

  const [traceView] = useState(createTraceView);
  const matches = useMemo(() => createCanFilter(filter, names), [filter, names]);
  const shown = useMemo(() => snapshot.identifiers.filter(matches), [snapshot, matches]);

  const value = useMemo<CanContextValue>(
    () => ({
      snapshot,
      shown,
      names,
      matches,
      filter,
      changeFilter(next) {
        setFilter(next);
        const total = snapshot.identifiers.length;
        const left = snapshot.identifiers.filter(createCanFilter(next, names)).length;
        announce(
          next.trim() === ""
            ? `Filter off, ${plural(total, "identifier")}`
            : `${left} of ${plural(total, "identifier")} shown`,
        );
      },
      paused,
      togglePause() {
        // The picture held is the bus as it was at the press, not up to a tenth of a second before.
        if (!paused) store.refresh();
        const held = store.get();
        setPaused(!paused);
        announce(
          paused
            ? "Resumed"
            : `Paused at ${plural(held.identifiers.length, "identifier")}, ${plural(held.frames, "frame")}`,
        );
      },
      clear() {
        bus.clear();
        store.refresh();
        announce("Cleared");
      },
      changeHold,
      quietAfter,
      traceView,
    }),
    [
      snapshot,
      shown,
      names,
      matches,
      filter,
      announce,
      paused,
      store,
      bus,
      changeHold,
      quietAfter,
      traceView,
    ],
  );

  return (
    <CanContext value={value}>
      <div data-slot="can-monitor" className={cn("flex flex-col gap-3", className)} {...props}>
        {children}
        <p className="sr-only" aria-live="polite">
          {announcement}
        </p>
      </div>
    </CanContext>
  );
}

export type CanStatusProps = ComponentProps<"span">;

function Status({ className, ...props }: CanStatusProps): ReactElement {
  const { snapshot, shown, paused } = useCan();
  const total = snapshot.identifiers.length;
  return (
    <span
      data-slot="can-monitor-status"
      className={cn("text-muted-foreground text-xs tabular-nums", className)}
      {...props}
    >
      {paused ? "Paused, " : null}
      {shown.length === total ? null : `${shown.length} of `}
      {plural(total, "identifier")}, {plural(snapshot.frames, "frame")}
    </span>
  );
}

export type CanFilterProps = Omit<ComponentProps<typeof Input>, "value" | "defaultValue">;

function Filter({ onChange, onKeyDown, ...props }: CanFilterProps): ReactElement {
  const { filter, changeFilter } = useCan();
  return (
    <Input
      type="search"
      aria-label="Filter by identifier or name"
      placeholder="Filter"
      autoComplete="off"
      autoCapitalize="off"
      spellCheck={false}
      {...props}
      value={filter}
      onChange={(event) => {
        changeFilter(event.target.value);
        onChange?.(event);
      }}
      onKeyDown={(event) => {
        // So Escape empties the filter in every browser, not only where a search field does it.
        if (event.key === "Escape" && filter !== "") changeFilter("");
        onKeyDown?.(event);
      }}
    />
  );
}

export type CanControlsProps = ComponentProps<"div">;

function Controls({ className, ...props }: CanControlsProps): ReactElement {
  const { paused, togglePause, clear } = useCan();
  return (
    <div
      data-slot="can-monitor-controls"
      className={cn("flex items-center gap-1", className)}
      {...props}
    >
      {/* Wide enough for either word, so Clear stays put when the label changes. */}
      <Button variant={paused ? "default" : "outline"} className="min-w-18" onClick={togglePause}>
        {paused ? "Resume" : "Pause"}
      </Button>
      <Button variant="ghost" onClick={clear}>
        Clear
      </Button>
    </div>
  );
}

const SCROLLER =
  "@container bg-background focus-visible:border-ring focus-visible:ring-ring/50 overflow-auto rounded-lg border focus-visible:ring-[3px] focus-visible:outline-hidden";
// Separate borders, because a collapsed border does not travel with a sticky header.
const TABLE = "w-full border-separate border-spacing-0 text-xs tabular-nums";
const HEADER =
  "bg-background text-muted-foreground sticky top-0 border-b px-2 py-1.5 font-normal @max-xs:px-1.5";
const CELL = "px-2 py-1 align-baseline @max-xs:px-1.5";
/** The count is the column a phone can best do without. */
const COUNT = "text-right @max-xs:hidden";

function Bytes({
  data,
  changed,
}: {
  data: readonly number[];
  changed?: readonly boolean[];
}): ReactElement {
  return (
    // Eight bytes in a row, or two rows of four where the table is narrow, so a byte keeps its
    // place from one frame to the next.
    <span className="inline-grid grid-cols-[repeat(8,max-content)] gap-x-1 font-mono @max-md:grid-cols-[repeat(4,max-content)]">
      {data.map((byte, index) =>
        changed?.[index] ? (
          <mark
            // A byte is known by its place in the frame.
            // oxlint-disable-next-line react/no-array-index-key
            key={index}
            // Heavier as well as tinted, so the mark does not rest on a faint shade alone.
            className="bg-foreground/15 text-foreground rounded-xs px-0.5 font-semibold"
          >
            {formatCanByte(byte)}
          </mark>
        ) : (
          // oxlint-disable-next-line react/no-array-index-key
          <span key={index} className="px-0.5">
            {formatCanByte(byte)}
          </span>
        ),
      )}
    </span>
  );
}

function Payload({
  entry,
  changed,
}: {
  entry: Pick<CanTraceEntry, "remote" | "data" | "length">;
  changed?: readonly boolean[];
}): ReactElement {
  if (entry.remote) {
    return <span className="text-muted-foreground">Remote, {plural(entry.length, "byte")}</span>;
  }
  const marked = changed?.flatMap((is, index) => (is ? [index] : [])) ?? [];
  return (
    <>
      <Bytes data={entry.data} changed={changed} />
      {marked.length > 0 ? (
        <span className="sr-only">, changed: byte {marked.join(", ")}</span>
      ) : null}
    </>
  );
}

function IdentifierCell({
  entry,
  name,
}: {
  entry: Pick<CanTraceEntry, "id" | "extended">;
  name: string | undefined;
}): ReactElement {
  return (
    <th scope="row" className={cn(CELL, "text-left font-normal")}>
      <span className="flex flex-wrap items-baseline gap-x-2 @md:flex-nowrap">
        <span className="font-mono">{formatCanId(entry.id, entry.extended)}</span>
        {entry.extended ? <span className="sr-only">extended</span> : null}
        {name ? <span className="whitespace-nowrap">{name}</span> : null}
      </span>
    </th>
  );
}

function EmptyRow({ columns, children }: { columns: number; children: ReactNode }): ReactElement {
  return (
    <tr>
      <td colSpan={columns} className="text-muted-foreground px-2 py-6 text-center">
        {children}
      </td>
    </tr>
  );
}

export type CanIdentifiersProps = ComponentProps<"section">;

function Identifiers({ className, ...props }: CanIdentifiersProps): ReactElement {
  const { snapshot, shown, names, changeHold, quietAfter } = useCan();
  return (
    <section
      data-slot="can-monitor-identifiers"
      aria-label="Identifiers"
      // A scrolling area has to take focus for the arrow keys to scroll it.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className={cn(SCROLLER, className)}
      {...props}
    >
      <table className={TABLE}>
        <caption className="sr-only">The newest frame of every identifier</caption>
        <thead>
          <tr>
            <th scope="col" className={cn(HEADER, "text-left")}>
              ID
            </th>
            <th scope="col" className={cn(HEADER, "text-left")}>
              Data
            </th>
            <th scope="col" className={cn(HEADER, "text-right")}>
              Period
            </th>
            <th scope="col" className={cn(HEADER, COUNT)}>
              Count
            </th>
          </tr>
        </thead>
        <tbody>
          {shown.length === 0 ? (
            <EmptyRow columns={4}>
              {snapshot.identifiers.length === 0 ? "No frames yet" : "No identifier matches"}
            </EmptyRow>
          ) : (
            shown.map((identifier) => {
              const quiet = isQuiet(identifier, snapshot.time, quietAfter);
              return (
                <tr
                  key={identifier.key}
                  data-state={quiet ? "quiet" : "live"}
                  className={quiet ? "text-muted-foreground" : undefined}
                >
                  <IdentifierCell entry={identifier} name={names[identifier.id]} />
                  <td className={CELL}>
                    <Payload
                      entry={identifier}
                      changed={changedBytes(identifier, snapshot.time, changeHold)}
                    />
                  </td>
                  <td className={cn(CELL, "text-right whitespace-nowrap")}>
                    {quiet
                      ? formatCanAge(snapshot.time - identifier.seenAt)
                      : formatCanInterval(identifier.period)}
                  </td>
                  <td className={cn(CELL, COUNT)}>{identifier.count}</td>
                </tr>
              );
            })
          )}
        </tbody>
      </table>
    </section>
  );
}

const TraceRow = memo(function TraceRow({
  entry,
  since,
  name,
}: {
  entry: CanTraceEntry;
  since: number | null;
  name: string | undefined;
}): ReactElement {
  return (
    <tr>
      <td className={cn(CELL, "text-muted-foreground text-right")}>
        {formatTraceTime(entry.time, since)}
      </td>
      <IdentifierCell entry={entry} name={name} />
      <td className={CELL}>
        <Payload entry={entry} />
      </td>
    </tr>
  );
});

/** How close to the end, in pixels, still counts as following the newest frame. */
const FOLLOW_SLACK = 8;

export type CanTraceProps = ComponentProps<"section">;

function Trace({ className, onScroll, onKeyDown, ...props }: CanTraceProps): ReactElement {
  const { snapshot, matches, names, traceView } = useCan();
  const rows = useMemo(() => snapshot.trace.filter(matches), [snapshot.trace, matches]);
  const scroller = useRef<HTMLElement>(null);
  const restored = useRef(false);

  // After every render, since any of them may have added rows, and before paint, so a new row
  // never shows below the fold for a frame. A trace that was scrolled away from the end goes back
  // to where it was once, when it mounts.
  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const view = traceView.get();
    if (view.following) element.scrollTop = element.scrollHeight;
    else if (!restored.current) element.scrollTop = view.top;
    restored.current = true;
  });

  return (
    // End is the one key handled here. The browser's own End glides to the end, and on a live bus
    // the end moves away faster than that.
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions
    <section
      ref={scroller}
      data-slot="can-monitor-trace"
      aria-label="Trace"
      // A scrolling area has to take focus for the arrow keys to scroll it.
      // oxlint-disable-next-line jsx-a11y/no-noninteractive-tabindex
      tabIndex={0}
      className={cn(SCROLLER, className)}
      onScroll={(event) => {
        const element = event.currentTarget;
        traceView.set({
          following: element.scrollHeight - element.scrollTop - element.clientHeight < FOLLOW_SLACK,
          top: element.scrollTop,
        });
        onScroll?.(event);
      }}
      onKeyDown={(event) => {
        if (event.key === "End") {
          event.preventDefault();
          traceView.set({ ...traceView.get(), following: true });
          event.currentTarget.scrollTop = event.currentTarget.scrollHeight;
        }
        onKeyDown?.(event);
      }}
      {...props}
    >
      <table className={TABLE}>
        <caption className="sr-only">Frames in the order they arrived, newest last</caption>
        <thead>
          <tr>
            <th scope="col" className={cn(HEADER, "text-right")}>
              Time
            </th>
            <th scope="col" className={cn(HEADER, "text-left")}>
              ID
            </th>
            <th scope="col" className={cn(HEADER, "w-full text-left")}>
              Data
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <EmptyRow columns={3}>
              {snapshot.trace.length === 0 ? "No frames yet" : "No frame matches"}
            </EmptyRow>
          ) : (
            rows.map((entry) => (
              <TraceRow
                key={entry.seq}
                entry={entry}
                since={snapshot.since}
                name={names[entry.id]}
              />
            ))
          )}
        </tbody>
      </table>
    </section>
  );
}

export const Can = { Root, Status, Filter, Controls, Identifiers, Trace };

export type CanMonitorProps = Omit<CanRootProps, "title"> & {
  title?: ReactNode;
  /** The table shown first. */
  defaultView?: "identifiers" | "trace";
  /** Height of the tables. They scroll inside it. */
  height?: number | string;
};

export function CanMonitor({
  title = "CAN bus",
  defaultView = "identifiers",
  height = 288,
  className,
  children,
  ...props
}: CanMonitorProps): ReactElement {
  return (
    <Root className={cn(INSTRUMENT_FRAME, className)} {...props}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <InstrumentTitle>{title}</InstrumentTitle>
        <Status />
      </div>
      <Tabs defaultValue={defaultView} className="gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <TabsList>
            <TabsTrigger value="identifiers">Identifiers</TabsTrigger>
            <TabsTrigger value="trace">Trace</TabsTrigger>
          </TabsList>
          <Filter className="min-w-28 flex-1" />
          <Controls />
        </div>
        {/* The table inside takes the focus, so the panel around it does not need a stop too. */}
        <TabsContent value="identifiers" tabIndex={-1}>
          <Identifiers style={{ height }} />
        </TabsContent>
        <TabsContent value="trace" tabIndex={-1}>
          <Trace style={{ height }} />
        </TabsContent>
      </Tabs>
      {children}
    </Root>
  );
}
