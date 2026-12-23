// benchcn.dev · can
// slcan, the ASCII lines a serial CAN adapter speaks: `t1232AABB` is identifier 0x123 with two
// bytes. Parse a line into a frame, write a frame as a line, and split a serial stream into lines.
//
// The line format is typed from two documents, and the tests use their examples:
// - Lawicel CAN232 manual, version 3.0B, section 2.0 on the ASCII commands:
//   http://www.can232.com/docs/can232_v3.pdf
// - The comment "SLCAN ENCAPSULATION FORMAT" in the Linux kernel driver:
//   https://github.com/torvalds/linux/blob/master/drivers/net/can/slcan/slcan-core.c
// CANable adapters speak the same frame lines, as their firmware lists them:
// https://github.com/normaldotcom/canable-fw/blob/master/README.md
import {
  CAN_EXTENDED_ID_MAX,
  CAN_MAX_DATA_LENGTH,
  CAN_STANDARD_ID_MAX,
  type CanFrame,
  formatCanByte,
  formatCanId,
  isCanFrame,
} from "@/registry/benchcn/lib/can";

/** `t` and `r` carry three hex digits of identifier, `T` and `R` carry eight. */
const KINDS: Record<string, { extended: boolean; remote: boolean }> = {
  t: { extended: false, remote: false },
  T: { extended: true, remote: false },
  r: { extended: false, remote: true },
  R: { extended: true, remote: true },
};

const HEX = /^[0-9A-Fa-f]*$/;
/** With time stamps on (`Z1`), a Lawicel adapter adds four hex digits of milliseconds to a frame. */
const TIMESTAMP_DIGITS = 4;

/**
 * Reads one line without its carriage return. Gives null for anything that is not a frame, which
 * covers the replies to commands (`z`, `V1013`, an empty line) and a line cut short.
 *
 * A Lawicel time stamp on the end is accepted and dropped. It counts milliseconds up to 0xEA5F and
 * starts again every minute, so the bus stamps the frame on arrival.
 */
export function parseSlcan(line: string): CanFrame | null {
  const kind = KINDS[line[0]];
  if (!kind) return null;
  const idEnd = 1 + (kind.extended ? 8 : 3);
  const idText = line.slice(1, idEnd);
  const lengthText = line[idEnd];
  if (idText.length !== idEnd - 1 || !HEX.test(idText)) return null;
  if (lengthText === undefined || lengthText < "0" || lengthText > String(CAN_MAX_DATA_LENGTH)) {
    return null;
  }

  const id = Number.parseInt(idText, 16);
  if (id > (kind.extended ? CAN_EXTENDED_ID_MAX : CAN_STANDARD_ID_MAX)) return null;
  const length = Number(lengthText);
  // A remote frame gives a length and no bytes.
  const dataEnd = idEnd + 1 + (kind.remote ? 0 : length * 2);
  const dataText = line.slice(idEnd + 1, dataEnd);
  const rest = line.length - dataEnd;
  if (dataText.length !== dataEnd - idEnd - 1 || !HEX.test(line.slice(idEnd + 1))) return null;
  if (rest !== 0 && rest !== TIMESTAMP_DIGITS) return null;

  const data: number[] = [];
  for (let i = 0; i < dataText.length; i += 2) {
    data.push(Number.parseInt(dataText.slice(i, i + 2), 16));
  }
  return kind.remote ? { id, ...kind, data, length } : { id, ...kind, data };
}

/**
 * Writes a frame as one slcan line, without the carriage return that ends it on the wire. Gives
 * null for a frame outside the limits of classic CAN.
 */
export function encodeSlcan(frame: CanFrame): string | null {
  if (!isCanFrame(frame)) return null;
  const extended = frame.extended ?? false;
  const letter = frame.remote ? "r" : "t";
  const length = frame.length ?? frame.data.length;
  const head = `${extended ? letter.toUpperCase() : letter}${formatCanId(frame.id, extended)}${length}`;
  return frame.remote ? head : head + frame.data.map(formatCanByte).join("");
}

export type SlcanReader = {
  /** Feed it whatever the port delivers. It calls `onFrame` once for every complete frame line. */
  push(chunk: string | Uint8Array): void;
};

/** Longer than the longest line, an extended frame with eight bytes and a time stamp. */
const LINE_LIMIT = 64;
/** The adapter's error reply, ASCII 7. It stands in for a line and has no carriage return after it. */
const BELL = "\u0007";
/**
 * A carriage return ends a line. A line feed is not part of slcan. Splitting on it as well lets a
 * bridge that prints one frame a line feed the same reader.
 */
const LINE_END = /[\r\n]/;

/** Splits a serial stream into slcan lines, wherever the chunks happen to break. */
export function createSlcanReader(onFrame: (frame: CanFrame) => void): SlcanReader {
  const decoder = new TextDecoder();
  let pending = "";

  return {
    push(chunk) {
      const text = typeof chunk === "string" ? chunk : decoder.decode(chunk, { stream: true });
      const lines = (pending + text).replaceAll(BELL, "\r").split(LINE_END);
      pending = lines.pop() ?? "";
      // Noise with no line end in it would otherwise pile up for as long as the port is open.
      if (pending.length > LINE_LIMIT) pending = "";
      for (const line of lines) {
        const frame = parseSlcan(line);
        if (frame) onFrame(frame);
      }
    },
  };
}
