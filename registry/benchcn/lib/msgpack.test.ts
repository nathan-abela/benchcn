import { describe, expect, it } from "vitest";

import { createMsgpackWriter, decodeMsgpackAll } from "./msgpack";

// The 17-byte double value update from the NT4 spec, section "Binary Data Frames".
const SPEC_DOUBLE_UPDATE = Uint8Array.from([
  0x94, 0x32, 0xd2, 0x07, 0x27, 0x0e, 0x00, 0x01, 0xcb, 0x3f, 0xbf, 0x97, 0x24, 0x74, 0x53, 0x8e,
  0xf3,
]);

describe("decodeMsgpackAll", () => {
  it("should decode the spec's double value update", () => {
    const values = decodeMsgpackAll(SPEC_DOUBLE_UPDATE);

    // Topic 50, two minutes in microseconds, type double, 0.1234
    expect(values).toEqual([[50, 120_000_000, 1, 0.1234]]);
  });

  it("should decode several objects back to back", () => {
    const frame = new Uint8Array([...SPEC_DOUBLE_UPDATE, ...SPEC_DOUBLE_UPDATE]);

    const values = decodeMsgpackAll(frame);

    expect(values).toHaveLength(2);
  });

  it("should reject a truncated object", () => {
    const truncated = SPEC_DOUBLE_UPDATE.subarray(0, 16);

    const decode = () => decodeMsgpackAll(truncated);

    expect(decode).toThrow(RangeError);
  });

  it("should decode maps, strings, nil and binary", () => {
    // {"a": nil, "b": bin [1, 2]}
    const bytes = Uint8Array.from([0x82, 0xa1, 0x61, 0xc0, 0xa1, 0x62, 0xc4, 0x02, 0x01, 0x02]);

    const [value] = decodeMsgpackAll(bytes);

    expect(value).toEqual({ a: null, b: Uint8Array.from([1, 2]) });
  });
});

describe("createMsgpackWriter", () => {
  it("should encode the spec's double value update in 17 bytes", () => {
    const writer = createMsgpackWriter().arrayHeader(4).int(50).int(120_000_000).int(1);

    const bytes = writer.float64(0.1234).bytes();

    // The same size as the spec's example, with the same double encoding
    expect({
      length: bytes.length,
      double: [...bytes.subarray(8)],
      decoded: decodeMsgpackAll(bytes),
    }).toEqual({
      length: 17,
      double: [0xcb, 0x3f, 0xbf, 0x97, 0x24, 0x74, 0x53, 0x8e, 0xf3],
      decoded: [[50, 120_000_000, 1, 0.1234]],
    });
  });

  it("should round-trip integers across every width", () => {
    // Values at each format boundary, including epoch microseconds
    const values = [
      0, 127, 128, 255, 256, 65_535, 65_536, 4_294_967_295, 4_294_967_296, 1_731_000_000_000_000,
      -1, -32, -33, -128, -129, -32_768, -32_769, -2_147_483_648, -2_147_483_649,
    ];

    const writer = createMsgpackWriter();
    for (const n of values) writer.int(n);
    const decoded = decodeMsgpackAll(writer.bytes());

    expect(decoded).toEqual(values);
  });

  it("should round-trip strings, booleans and float32", () => {
    const long = "x".repeat(300);

    const bytes = createMsgpackWriter().str("µs").str(long).bool(true).float32(0.5).bytes();

    expect(decodeMsgpackAll(bytes)).toEqual(["µs", long, true, 0.5]);
  });
});
