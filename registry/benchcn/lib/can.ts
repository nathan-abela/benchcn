// benchcn.dev · can
// CAN frames the way a browser gets them, whole: one frame type, a bus that counts every
// identifier, times its period and remembers which bytes changed, a filter, and the text a monitor
// prints. Classic CAN only, no CAN FD. No DOM, so it is tested without a browser.
//
// The limits are the ones in the Linux kernel's CAN header, include/uapi/linux/can.h:
// https://github.com/torvalds/linux/blob/master/include/uapi/linux/can.h
// CAN_SFF_MASK is 0x7FF, CAN_EFF_MASK is 0x1FFFFFFF and CAN_MAX_DLEN is 8.

/** Highest identifier of a standard frame, which carries 11 bits. */
export const CAN_STANDARD_ID_MAX = 0x7ff;
/** Highest identifier of an extended frame, which carries 29 bits. */
export const CAN_EXTENDED_ID_MAX = 0x1fffffff;
/** Most data bytes in one classic CAN frame. */
export const CAN_MAX_DATA_LENGTH = 8;

export type CanFrame = {
  id: number;
  /** True for a 29 bit identifier. Left out, the frame is a standard one with 11 bits. */
  extended?: boolean;
  /** True for a remote frame, which asks for data and carries none. */
  remote?: boolean;
  /** Up to eight bytes. Empty on a remote frame. */
  data: readonly number[];
  /** Bytes a remote frame asks for. A data frame leaves it out, its length is `data.length`. */
  length?: number;
  /** Milliseconds on any clock that runs forward. Left out, the bus stamps the frame on arrival. */
  time?: number;
};

/** One frame as the bus keeps it, with every field filled in. */
export type CanTraceEntry = {
  /** Counts up by one for every frame since the bus was made, so it works as a key. */
  seq: number;
  time: number;
  id: number;
  extended: boolean;
  remote: boolean;
  data: readonly number[];
  length: number;
};

/** What the bus knows about one identifier. */
export type CanIdentifier = {
  /** One for every identifier, frame format and kind of frame. */
  key: string;
  id: number;
  extended: boolean;
  remote: boolean;
  count: number;
  /** Milliseconds between frames, smoothed over the last few. Null until the second frame. */
  period: number | null;
  /** The newest frame's bytes. */
  data: readonly number[];
  length: number;
  /** When the newest frame arrived, on the bus clock. */
  seenAt: number;
  /** For every byte, when it last differed from the frame before, on the bus clock. */
  changedAt: readonly number[];
};

export type CanSnapshot = {
  /** The bus clock when the snapshot was taken. */
  time: number;
  /** Frames since the bus was cleared. */
  frames: number;
  /** Time of the first frame since the bus was cleared. The trace counts its seconds from here. */
  since: number | null;
  /** Lowest identifier first. */
  identifiers: CanIdentifier[];
  /** Oldest first, the newest `traceLimit` frames. */
  trace: CanTraceEntry[];
};

export type CanBusOptions = {
  /** Frames the trace keeps. Older ones are dropped. */
  traceLimit?: number;
  /** The bus clock in milliseconds. Injectable so tests can drive time by hand. */
  now?: () => number;
};

export type CanBus = {
  /** Takes one frame. A frame outside the limits of classic CAN is ignored. */
  push(frame: CanFrame): void;
  /** Forgets every identifier and the trace. */
  clear(): void;
  snapshot(): CanSnapshot;
};

export const EMPTY_CAN_SNAPSHOT: CanSnapshot = {
  time: 0,
  frames: 0,
  since: null,
  identifiers: [],
  trace: [],
};

/** How far one new gap moves the period. A quarter settles in about ten frames. */
const PERIOD_SMOOTHING = 0.25;

type Tracked = {
  key: string;
  id: number;
  extended: boolean;
  remote: boolean;
  count: number;
  period: number | null;
  data: readonly number[];
  length: number;
  time: number;
  seenAt: number;
  changedAt: number[];
};

function isByte(value: number): boolean {
  return Number.isInteger(value) && value >= 0 && value <= 0xff;
}

/** Whether a frame fits classic CAN: the identifier in range and no more than eight bytes. */
export function isCanFrame(frame: CanFrame): boolean {
  const max = frame.extended ? CAN_EXTENDED_ID_MAX : CAN_STANDARD_ID_MAX;
  if (!Number.isInteger(frame.id) || frame.id < 0 || frame.id > max) return false;
  const length = frame.length ?? frame.data.length;
  if (!Number.isInteger(length) || length < 0 || length > CAN_MAX_DATA_LENGTH) return false;
  if (frame.remote) return frame.data.length === 0;
  return frame.data.length === length && frame.data.every(isByte);
}

function keyOf(id: number, extended: boolean, remote: boolean): string {
  return `${extended ? "x" : "s"}${remote ? "r" : "d"}${id}`;
}

function byIdentifier(a: Tracked, b: Tracked): number {
  return a.id - b.id || Number(a.extended) - Number(b.extended) || a.key.localeCompare(b.key);
}

export function createCanBus({
  traceLimit = 500,
  now = () => Date.now(),
}: CanBusOptions = {}): CanBus {
  const tracked = new Map<string, Tracked>();
  let trace: CanTraceEntry[] = [];
  let frames = 0;
  let since: number | null = null;
  let seq = 0;
  // The trace handed out last, kept while no frame has arrived, so a row that has not changed is
  // the same object from one snapshot to the next.
  let copied: CanTraceEntry[] | null = null;

  return {
    push(frame) {
      if (!isCanFrame(frame)) return;
      const arrived = now();
      const time = frame.time ?? arrived;
      const extended = frame.extended ?? false;
      const remote = frame.remote ?? false;
      const data = [...frame.data];
      const length = frame.length ?? data.length;
      const key = keyOf(frame.id, extended, remote);
      const known = tracked.get(key);

      if (known) {
        const gap = time - known.time;
        // A gap below zero is a clock that started again, which says nothing about the period.
        if (gap >= 0) {
          known.period =
            known.period === null ? gap : known.period + (gap - known.period) * PERIOD_SMOOTHING;
        }
        const bytes = Math.max(known.data.length, data.length);
        for (let i = 0; i < bytes; i += 1) {
          if (known.data[i] !== data[i]) known.changedAt[i] = arrived;
        }
        known.changedAt.length = data.length;
        known.count += 1;
        known.data = data;
        known.length = length;
        known.time = time;
        known.seenAt = arrived;
      } else {
        tracked.set(key, {
          key,
          id: frame.id,
          extended,
          remote,
          count: 1,
          period: null,
          data,
          length,
          time,
          seenAt: arrived,
          // The first frame has nothing to differ from.
          changedAt: data.map(() => Number.NEGATIVE_INFINITY),
        });
      }

      seq += 1;
      frames += 1;
      since ??= time;
      trace.push({ seq, time, id: frame.id, extended, remote, data, length });
      if (trace.length > traceLimit) trace.shift();
      copied = null;
    },
    clear() {
      tracked.clear();
      trace = [];
      frames = 0;
      since = null;
      copied = null;
    },
    snapshot() {
      copied ??= [...trace];
      return {
        time: now(),
        frames,
        since,
        identifiers: [...tracked.values()].sort(byIdentifier).map((entry) => ({
          key: entry.key,
          id: entry.id,
          extended: entry.extended,
          remote: entry.remote,
          count: entry.count,
          period: entry.period,
          data: entry.data,
          length: entry.length,
          seenAt: entry.seenAt,
          changedAt: [...entry.changedAt],
        })),
        trace: copied,
      };
    },
  };
}

/** For every byte, whether it changed within the last `hold` milliseconds before `time`. */
export function changedBytes(identifier: CanIdentifier, time: number, hold: number): boolean[] {
  return identifier.changedAt.map((changedAt) => time - changedAt <= hold);
}

/** Whether an identifier has sent nothing for more than `quietAfter` milliseconds. */
export function isQuiet(identifier: CanIdentifier, time: number, quietAfter: number): boolean {
  return time - identifier.seenAt > quietAfter;
}

/** Three hex digits for a standard identifier and eight for an extended one, as slcan writes them. */
export function formatCanId(id: number, extended = false): string {
  return id
    .toString(16)
    .toUpperCase()
    .padStart(extended ? 8 : 3, "0");
}

export function formatCanByte(byte: number): string {
  return byte.toString(16).toUpperCase().padStart(2, "0");
}

export function formatCanData(data: readonly number[]): string {
  return data.map(formatCanByte).join(" ");
}

/** A period for a table cell: `--`, `<1 ms`, `20 ms`, `1.5 s` or `12 s`. */
export function formatCanInterval(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "--";
  if (ms < 1) return "<1 ms";
  if (ms < 999.5) return `${Math.round(ms)} ms`;
  if (ms < 9950) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.round(ms / 1000)} s`;
}

/** How long ago a quiet identifier was last heard, in whole seconds so it ticks once a second. */
export function formatCanAge(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds} s ago` : `${Math.floor(seconds / 60)} min ago`;
}

/** Seconds into the trace, to the millisecond. */
export function formatTraceTime(time: number, since: number | null): string {
  return ((time - (since ?? time)) / 1000).toFixed(3);
}

/** Words for identifiers, keyed by identifier: `{ 0x1a0: "Motor" }`. */
export type CanNames = Readonly<Record<number, string>>;

export type CanFilter = (entry: { id: number; extended: boolean }) => boolean;

/**
 * Turns what was typed into a test. Words are split on spaces and commas, and an identifier
 * passes when any word is part of its hex digits or of its name. `0x` in front of a word is
 * dropped, and upper and lower case match. Nothing typed lets everything through.
 */
export function createCanFilter(query: string, names: CanNames = {}): CanFilter {
  const words = query
    .toUpperCase()
    .split(/[\s,]+/)
    .map((word) => word.replace(/^0X/, ""))
    .filter((word) => word !== "");
  if (words.length === 0) return () => true;
  return ({ id, extended }) => {
    const hex = formatCanId(id, extended);
    const name = names[id]?.toUpperCase() ?? "";
    return words.some((word) => hex.includes(word) || name.includes(word));
  };
}
