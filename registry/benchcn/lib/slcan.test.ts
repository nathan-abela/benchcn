import { describe, expect, it } from "vitest";

import type { CanFrame } from "./can";
import { createSlcanReader, encodeSlcan, parseSlcan } from "./slcan";

describe("parseSlcan", () => {
  describe("the examples in the Linux slcan driver", () => {
    it("should read t1230 as identifier 0x123 with no data", () => {
      // #then
      expect(parseSlcan("t1230")).toEqual({ id: 0x123, extended: false, remote: false, data: [] });
    });

    it("should read t4563112233 as identifier 0x456 with three bytes", () => {
      // #then
      expect(parseSlcan("t4563112233")).toEqual({
        id: 0x456,
        extended: false,
        remote: false,
        data: [0x11, 0x22, 0x33],
      });
    });

    it("should read T12ABCDEF2AA55 as extended identifier 0x12ABCDEF with two bytes", () => {
      // #then
      expect(parseSlcan("T12ABCDEF2AA55")).toEqual({
        id: 0x12abcdef,
        extended: true,
        remote: false,
        data: [0xaa, 0x55],
      });
    });

    it("should read r1230 as a remote frame for identifier 0x123", () => {
      // #then
      expect(parseSlcan("r1230")).toEqual({
        id: 0x123,
        extended: false,
        remote: true,
        data: [],
        length: 0,
      });
    });
  });

  describe("the examples in the Lawicel CAN232 manual", () => {
    it("should read t10021133 as identifier 0x100 with bytes 0x11 and 0x33", () => {
      // #then
      expect(parseSlcan("t10021133")).toEqual({
        id: 0x100,
        extended: false,
        remote: false,
        data: [0x11, 0x33],
      });
    });

    it("should read t0200 as identifier 0x20 with no data", () => {
      // #then
      expect(parseSlcan("t0200")).toEqual({ id: 0x20, extended: false, remote: false, data: [] });
    });

    it("should read T0000010021133 as extended identifier 0x100 with two bytes", () => {
      // #then
      expect(parseSlcan("T0000010021133")).toEqual({
        id: 0x100,
        extended: true,
        remote: false,
        data: [0x11, 0x33],
      });
    });

    it("should read r1002 as a remote frame asking for two bytes", () => {
      // #then
      expect(parseSlcan("r1002")).toEqual({
        id: 0x100,
        extended: false,
        remote: true,
        data: [],
        length: 2,
      });
    });

    it("should read R000001002 as an extended remote frame asking for two bytes", () => {
      // #then
      expect(parseSlcan("R000001002")).toEqual({
        id: 0x100,
        extended: true,
        remote: true,
        data: [],
        length: 2,
      });
    });

    it("should drop the time stamp from t100211334D67", () => {
      // #then
      expect(parseSlcan("t100211334D67")).toEqual(parseSlcan("t10021133"));
    });
  });

  describe("lines that are not frames", () => {
    it.each([
      ["an empty line", ""],
      ["the reply to a sent frame", "z"],
      ["a version reply", "V1013"],
      ["a frame cut short", "t1232AA"],
      ["a frame with a byte too many", "t1231AABB"],
      ["a length above eight", "t1239"],
      ["a standard identifier above 0x7FF", "t8000"],
      ["an extended identifier above 0x1FFFFFFF", "T200000000"],
      ["an identifier that is not hex", "t1G30"],
      ["data that is not hex", "t1231ZZ"],
    ])("should give null for %s", (_, line) => {
      // #then
      expect(parseSlcan(line)).toBeNull();
    });
  });
});

describe("encodeSlcan", () => {
  it.each(["t1230", "t4563112233", "T12ABCDEF2AA55", "r1230", "r1002", "R000001002"])(
    "should write %s back as it was read",
    (line) => {
      // #given
      const frame = parseSlcan(line) as CanFrame;

      // #then
      expect(encodeSlcan(frame)).toBe(line);
    },
  );

  it("should pad a low identifier to three digits", () => {
    // #then
    expect(encodeSlcan({ id: 0x20, data: [] })).toBe("t0200");
  });

  it("should write bytes as two upper case hex digits", () => {
    // #then
    expect(encodeSlcan({ id: 0x7ff, data: [0x0a, 0xff] })).toBe("t7FF20AFF");
  });

  it("should give null for a frame with nine bytes", () => {
    // #then
    expect(encodeSlcan({ id: 1, data: [0, 1, 2, 3, 4, 5, 6, 7, 8] })).toBeNull();
  });
});

describe("createSlcanReader", () => {
  function read(...chunks: (string | Uint8Array)[]): CanFrame[] {
    const frames: CanFrame[] = [];
    const reader = createSlcanReader((frame) => frames.push(frame));
    for (const chunk of chunks) reader.push(chunk);
    return frames;
  }

  it("should give one frame for every line that ends in a carriage return", () => {
    // #when
    const frames = read("t1230\rt4563112233\r");

    // #then
    expect(frames.map((frame) => frame.id)).toEqual([0x123, 0x456]);
  });

  it("should hold a line back until its carriage return arrives", () => {
    // #when
    const frames = read("t45631");

    // #then
    expect(frames).toEqual([]);
  });

  it("should join a line that arrives in two chunks", () => {
    // #when
    const frames = read("t45631", "12233\r");

    // #then
    expect(frames).toEqual([
      { id: 0x456, extended: false, remote: false, data: [0x11, 0x22, 0x33] },
    ]);
  });

  it("should read bytes as well as text", () => {
    // #when
    const frames = read(new TextEncoder().encode("t1230\r"));

    // #then
    expect(frames).toHaveLength(1);
  });

  it("should skip the replies to commands", () => {
    // #when an open, a version and a sent frame are answered around one received frame
    const frames = read("\rV1013\rt1230\rz\r");

    // #then
    expect(frames).toHaveLength(1);
  });

  it("should start a new line after the bell of an error reply", () => {
    // #when
    const frames = read("\x07t1230\r");

    // #then
    expect(frames).toHaveLength(1);
  });

  it("should take a line feed as the end of a line", () => {
    // #when
    const frames = read("t1230\r\nt4563112233\n");

    // #then
    expect(frames).toHaveLength(2);
  });

  it("should recover after noise with no line end in it", () => {
    // #when
    const frames = read("x".repeat(200), "\rt1230\r");

    // #then
    expect(frames).toHaveLength(1);
  });
});
