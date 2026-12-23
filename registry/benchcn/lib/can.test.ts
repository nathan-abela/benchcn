import { describe, expect, it } from "vitest";

import {
  type CanBus,
  type CanFrame,
  changedBytes,
  createCanBus,
  createCanFilter,
  formatCanAge,
  formatCanData,
  formatCanId,
  formatCanInterval,
  formatTraceTime,
  isCanFrame,
  isQuiet,
} from "./can";

function bus(traceLimit?: number): { bus: CanBus; clock: { now: number } } {
  const clock = { now: 0 };
  return { bus: createCanBus({ traceLimit, now: () => clock.now }), clock };
}

function frame(id: number, data: number[], time?: number): CanFrame {
  return { id, data, time };
}

describe("isCanFrame", () => {
  it("should take a standard frame with eight bytes", () => {
    // #then
    expect(isCanFrame(frame(0x7ff, [0, 1, 2, 3, 4, 5, 6, 7]))).toBe(true);
  });

  it("should refuse a standard identifier above 0x7FF", () => {
    // #then
    expect(isCanFrame(frame(0x800, []))).toBe(false);
  });

  it("should take an extended identifier of 29 bits", () => {
    // #then
    expect(isCanFrame({ id: 0x1fffffff, extended: true, data: [] })).toBe(true);
  });

  it("should refuse an extended identifier above 0x1FFFFFFF", () => {
    // #then
    expect(isCanFrame({ id: 0x20000000, extended: true, data: [] })).toBe(false);
  });

  it("should refuse nine bytes", () => {
    // #then
    expect(isCanFrame(frame(1, [0, 1, 2, 3, 4, 5, 6, 7, 8]))).toBe(false);
  });

  it("should refuse a byte above 255", () => {
    // #then
    expect(isCanFrame(frame(1, [256]))).toBe(false);
  });

  it("should take a remote frame that asks for bytes and carries none", () => {
    // #then
    expect(isCanFrame({ id: 1, remote: true, data: [], length: 8 })).toBe(true);
  });

  it("should refuse a remote frame that carries data", () => {
    // #then
    expect(isCanFrame({ id: 1, remote: true, data: [1] })).toBe(false);
  });
});

describe("createCanBus", () => {
  describe("identifiers", () => {
    it("should keep one row for every identifier", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [1]));
      b.push(frame(0x200, [2]));
      b.push(frame(0x100, [3]));

      // #then
      expect(b.snapshot().identifiers.map((row) => row.id)).toEqual([0x100, 0x200]);
    });

    it("should list the lowest identifier first", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x300, []));
      b.push(frame(0x100, []));

      // #then
      expect(b.snapshot().identifiers.map((row) => row.id)).toEqual([0x100, 0x300]);
    });

    it("should count the frames of an identifier", () => {
      // #given
      const { bus: b } = bus();

      // #when
      for (let i = 0; i < 5; i += 1) b.push(frame(0x100, [i]));

      // #then
      expect(b.snapshot().identifiers[0].count).toBe(5);
    });

    it("should hold the newest frame's bytes", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [1, 2]));
      b.push(frame(0x100, [3, 4]));

      // #then
      expect(b.snapshot().identifiers[0].data).toEqual([3, 4]);
    });

    it("should keep a standard and an extended frame with one identifier apart", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push({ id: 0x100, data: [] });
      b.push({ id: 0x100, extended: true, data: [] });

      // #then
      expect(b.snapshot().identifiers.map((row) => row.extended)).toEqual([false, true]);
    });

    it("should keep a remote frame apart from the data frame it asks for", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push({ id: 0x100, data: [1, 2] });
      b.push({ id: 0x100, remote: true, data: [], length: 2 });

      // #then
      expect(b.snapshot().identifiers.map((row) => row.remote)).toEqual([false, true]);
    });

    it("should ignore a frame outside the limits of classic CAN", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x800, []));

      // #then
      expect(b.snapshot().frames).toBe(0);
    });
  });

  describe("period", () => {
    it("should have no period after one frame", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [], 0));

      // #then
      expect(b.snapshot().identifiers[0].period).toBeNull();
    });

    it("should read the gap between two frames", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [], 0));
      b.push(frame(0x100, [], 20));

      // #then
      expect(b.snapshot().identifiers[0].period).toBe(20);
    });

    it("should settle on a steady period", () => {
      // #given
      const { bus: b } = bus();

      // #when
      for (let i = 0; i < 50; i += 1) b.push(frame(0x100, [], i * 10));

      // #then
      expect(b.snapshot().identifiers[0].period).toBeCloseTo(10, 6);
    });

    it("should smooth one late frame", () => {
      // #given a frame every 10 ms
      const { bus: b } = bus();
      for (let i = 0; i < 20; i += 1) b.push(frame(0x100, [], i * 10));

      // #when one comes 40 ms late
      b.push(frame(0x100, [], 240));

      // #then the period moves a quarter of the way
      expect(b.snapshot().identifiers[0].period).toBeCloseTo(20, 6);
    });

    it("should use the arrival time of a frame that brings none", () => {
      // #given
      const { bus: b, clock } = bus();

      // #when
      b.push(frame(0x100, []));
      clock.now = 50;
      b.push(frame(0x100, []));

      // #then
      expect(b.snapshot().identifiers[0].period).toBe(50);
    });

    it("should keep its period when a device clock starts again", () => {
      // #given
      const { bus: b } = bus();
      b.push(frame(0x100, [], 1000));
      b.push(frame(0x100, [], 1010));

      // #when
      b.push(frame(0x100, [], 0));

      // #then
      expect(b.snapshot().identifiers[0].period).toBe(10);
    });
  });

  describe("changed bytes", () => {
    it("should mark nothing on the first frame", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [1, 2, 3]));
      const snapshot = b.snapshot();

      // #then
      expect(changedBytes(snapshot.identifiers[0], snapshot.time, 1000)).toEqual([
        false,
        false,
        false,
      ]);
    });

    it("should mark the byte that differs from the frame before", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [1, 2, 3]));
      b.push(frame(0x100, [1, 9, 3]));
      const snapshot = b.snapshot();

      // #then
      expect(changedBytes(snapshot.identifiers[0], snapshot.time, 1000)).toEqual([
        false,
        true,
        false,
      ]);
    });

    it("should keep the mark for the hold time", () => {
      // #given a byte that changed at 0 ms
      const { bus: b, clock } = bus();
      b.push(frame(0x100, [1]));
      b.push(frame(0x100, [2]));

      // #when the same byte keeps arriving
      clock.now = 1000;
      b.push(frame(0x100, [2]));
      const snapshot = b.snapshot();

      // #then
      expect(changedBytes(snapshot.identifiers[0], snapshot.time, 1000)).toEqual([true]);
    });

    it("should drop the mark once the hold time has passed", () => {
      // #given
      const { bus: b, clock } = bus();
      b.push(frame(0x100, [1]));
      b.push(frame(0x100, [2]));

      // #when
      clock.now = 1001;
      const snapshot = b.snapshot();

      // #then
      expect(changedBytes(snapshot.identifiers[0], snapshot.time, 1000)).toEqual([false]);
    });

    it("should mark the bytes a longer frame adds", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [1]));
      b.push(frame(0x100, [1, 2, 3]));
      const snapshot = b.snapshot();

      // #then
      expect(changedBytes(snapshot.identifiers[0], snapshot.time, 1000)).toEqual([
        false,
        true,
        true,
      ]);
    });

    it("should forget the bytes a shorter frame leaves out", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [1, 2, 3]));
      b.push(frame(0x100, [1]));

      // #then
      expect(b.snapshot().identifiers[0].changedAt).toHaveLength(1);
    });
  });

  describe("trace", () => {
    it("should list frames oldest first", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x300, []));
      b.push(frame(0x100, []));

      // #then
      expect(b.snapshot().trace.map((entry) => entry.id)).toEqual([0x300, 0x100]);
    });

    it("should keep only the newest frames up to the limit", () => {
      // #given
      const { bus: b } = bus(3);

      // #when
      for (let i = 0; i < 5; i += 1) b.push(frame(i, []));

      // #then
      expect(b.snapshot().trace.map((entry) => entry.id)).toEqual([2, 3, 4]);
    });

    it("should go on counting frames the trace has dropped", () => {
      // #given
      const { bus: b } = bus(3);

      // #when
      for (let i = 0; i < 5; i += 1) b.push(frame(i, []));

      // #then
      expect(b.snapshot().frames).toBe(5);
    });

    it("should hand out the same trace while no frame arrives", () => {
      // #given
      const { bus: b } = bus();
      b.push(frame(0x100, []));

      // #then
      expect(b.snapshot().trace).toBe(b.snapshot().trace);
    });

    it("should leave a snapshot alone when a frame arrives after it", () => {
      // #given
      const { bus: b } = bus();
      b.push(frame(0x100, []));
      const held = b.snapshot();

      // #when
      b.push(frame(0x200, []));

      // #then
      expect(held.trace).toHaveLength(1);
    });

    it("should date the trace from its first frame", () => {
      // #given
      const { bus: b } = bus();

      // #when
      b.push(frame(0x100, [], 5000));
      b.push(frame(0x100, [], 5010));

      // #then
      expect(b.snapshot().since).toBe(5000);
    });
  });

  describe("clear", () => {
    it("should forget every identifier and frame", () => {
      // #given
      const { bus: b } = bus();
      b.push(frame(0x100, [1]));

      // #when
      b.clear();

      // #then
      expect(b.snapshot()).toMatchObject({ frames: 0, since: null, identifiers: [], trace: [] });
    });

    it("should start an identifier's count again", () => {
      // #given
      const { bus: b } = bus();
      b.push(frame(0x100, [1]));
      b.clear();

      // #when
      b.push(frame(0x100, [1]));

      // #then
      expect(b.snapshot().identifiers[0].count).toBe(1);
    });
  });
});

describe("isQuiet", () => {
  it("should be false while frames keep arriving", () => {
    // #given
    const { bus: b, clock } = bus();
    b.push(frame(0x100, []));

    // #when
    clock.now = 3000;
    const snapshot = b.snapshot();

    // #then
    expect(isQuiet(snapshot.identifiers[0], snapshot.time, 3000)).toBe(false);
  });

  it("should be true once nothing has arrived for longer than the limit", () => {
    // #given
    const { bus: b, clock } = bus();
    b.push(frame(0x100, []));

    // #when
    clock.now = 3001;
    const snapshot = b.snapshot();

    // #then
    expect(isQuiet(snapshot.identifiers[0], snapshot.time, 3000)).toBe(true);
  });
});

describe("formatCanId", () => {
  it("should write a standard identifier as three hex digits", () => {
    // #then
    expect(formatCanId(0x1a)).toBe("01A");
  });

  it("should write an extended identifier as eight hex digits", () => {
    // #then
    expect(formatCanId(0x18ff50e5, true)).toBe("18FF50E5");
  });

  it("should pad a low extended identifier", () => {
    // #then
    expect(formatCanId(0x100, true)).toBe("00000100");
  });
});

describe("formatCanData", () => {
  it("should write bytes as hex pairs with a space between", () => {
    // #then
    expect(formatCanData([0, 0x0a, 0xff])).toBe("00 0A FF");
  });

  it("should write nothing for no bytes", () => {
    // #then
    expect(formatCanData([])).toBe("");
  });
});

describe("formatCanInterval", () => {
  it.each([
    [null, "--"],
    [0.4, "<1 ms"],
    [10, "10 ms"],
    [16.7, "17 ms"],
    [999.6, "1.0 s"],
    [1500, "1.5 s"],
    [12_400, "12 s"],
  ])("should write %s as %s", (ms, text) => {
    // #then
    expect(formatCanInterval(ms)).toBe(text);
  });
});

describe("formatCanAge", () => {
  it("should count whole seconds", () => {
    // #then
    expect(formatCanAge(3999)).toBe("3 s ago");
  });

  it("should count whole minutes from a minute on", () => {
    // #then
    expect(formatCanAge(150_000)).toBe("2 min ago");
  });
});

describe("formatTraceTime", () => {
  it("should count seconds from the first frame, to the millisecond", () => {
    // #then
    expect(formatTraceTime(6234, 5000)).toBe("1.234");
  });

  it("should read zero for the first frame", () => {
    // #then
    expect(formatTraceTime(5000, 5000)).toBe("0.000");
  });
});

describe("createCanFilter", () => {
  const names = { 0x1a0: "Motor", 0x2f1: "Battery" };
  const motor = { id: 0x1a0, extended: false };
  const battery = { id: 0x2f1, extended: false };

  it("should let everything through when nothing is typed", () => {
    // #then
    expect(createCanFilter("  ")(motor)).toBe(true);
  });

  it("should match part of the hex identifier", () => {
    // #then
    expect(createCanFilter("1a")(motor)).toBe(true);
  });

  it("should drop an identifier the hex does not match", () => {
    // #then
    expect(createCanFilter("1a")(battery)).toBe(false);
  });

  it("should take 0x in front of the digits", () => {
    // #then
    expect(createCanFilter("0x1A0")(motor)).toBe(true);
  });

  it("should match part of the name in any case", () => {
    // #then
    expect(createCanFilter("batt", names)(battery)).toBe(true);
  });

  it("should match any of several words", () => {
    // #given
    const filter = createCanFilter("motor, 2f1", names);

    // #then
    expect([filter(motor), filter(battery)]).toEqual([true, true]);
  });

  it("should match an extended identifier on its eight digits", () => {
    // #then
    expect(createCanFilter("18ff")({ id: 0x18ff50e5, extended: true })).toBe(true);
  });
});
