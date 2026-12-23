import { describe, expect, it } from "vitest";

import {
  createClockMapper,
  createLineParser,
  encodeMessage,
  isAck,
  isBlock,
  isLog,
  isSample,
  parseLine,
  setCommand,
  type WireMessage,
} from "./wire";

describe("parseLine", () => {
  it("should parse a sample", () => {
    const message = parseLine('{"ch":"soil","v":42,"u":"%","t":1731000000}');

    expect(message && isSample(message) ? message : null).toEqual({
      ch: "soil",
      v: 42,
      u: "%",
      t: 1731000000,
    });
  });

  it("should parse a block", () => {
    const message = parseLine('{"ch":"ch1","vs":[0,1,0],"sr":1000}');

    expect(message && isBlock(message)).toBe(true);
  });

  it("should parse an ack", () => {
    const message = parseLine('{"ack":7,"ok":false,"err":"timeout"}');

    expect(message && isAck(message)).toBe(true);
  });

  it("should turn plain text into an info log and strip the carriage return", () => {
    const message = parseLine("boot ok\r");

    expect(message).toEqual({ log: "boot ok", lvl: "info" });
  });

  it("should turn malformed JSON into a log", () => {
    const message = parseLine('{"ch":"x"');

    expect(message && isLog(message)).toBe(true);
  });

  it("should turn JSON of an unknown shape into a log", () => {
    const message = parseLine('{"foo":1}');

    expect(message && isLog(message)).toBe(true);
  });

  it("should reject a block with non-numeric values", () => {
    const message = parseLine('{"ch":"x","vs":["a"],"sr":10}');

    expect(message && isLog(message)).toBe(true);
  });

  it("should ignore blank lines", () => {
    expect(parseLine("   ")).toBeNull();
  });
});

describe("createLineParser", () => {
  it("should reassemble lines across chunk boundaries", () => {
    const seen: WireMessage[] = [];
    const parser = createLineParser((m) => seen.push(m));

    // A sample split over two chunks and followed by a log
    parser.push('{"ch":"t","v":2');
    parser.push('1.5}\n{"log":"hi"}\nleft');

    expect(seen).toEqual([{ ch: "t", v: 21.5 }, { log: "hi" }]);
  });

  it("should flush a trailing partial line on end", () => {
    const seen: WireMessage[] = [];
    const parser = createLineParser((m) => seen.push(m));
    parser.push("left");

    parser.end();

    expect(seen).toEqual([{ log: "left", lvl: "info" }]);
  });

  it("should accept bytes", () => {
    const seen: WireMessage[] = [];
    const parser = createLineParser((m) => seen.push(m));

    parser.push(new TextEncoder().encode('{"ch":"a","v":true}\n'));

    expect(seen).toEqual([{ ch: "a", v: true }]);
  });
});

describe("encodeMessage", () => {
  it("should round-trip a command through a newline-terminated line", () => {
    const command = setCommand("relay1", true);

    const line = encodeMessage(command);

    expect({ terminated: line.endsWith("\n"), parsed: parseLine(line) }).toEqual({
      terminated: true,
      parsed: command,
    });
  });
});

describe("setCommand", () => {
  it("should issue increasing nonces", () => {
    const first = setCommand("a", 1).n;
    const second = setCommand("a", 1).n;

    expect(second).toBeGreaterThan(first);
  });
});

describe("createClockMapper", () => {
  it("should pass epoch seconds through as milliseconds", () => {
    const map = createClockMapper(() => 5000);

    expect(map(1731000000)).toBe(1731000000000);
  });

  it("should anchor boot-relative seconds to the receiver clock", () => {
    // A receiver clock at 10 s and a device reporting 12.5 s since boot
    const map = createClockMapper(() => 10_000);
    map(12.5);

    // The device reports one second later
    const mapped = map(13.5);

    expect(mapped).toBe(11_000);
  });

  it("should use now when the timestamp is missing", () => {
    expect(createClockMapper(() => 42)(undefined)).toBe(42);
  });
});
