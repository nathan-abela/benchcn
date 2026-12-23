import { describe, expect, it } from "vitest";

import { createColorLut } from "./color-maps";
import {
  columnEdges,
  columnLevel,
  createSpectrogramHistory,
  fromScreen,
  historyRows,
  paintRow,
  rowsDue,
  timeTicks,
  toScreen,
} from "./spectrogram-math";

describe("historyRows", () => {
  it("should keep one row per frame of a short screen", () => {
    expect(historyRows(2, 1025)).toBe(120);
  });

  it("should stop at 512 rows for a long screen", () => {
    expect(historyRows(60, 1025)).toBe(512);
  });

  it("should keep fewer rows of a long FFT", () => {
    // 2 ** 21 levels over 32769 bins
    expect(historyRows(60, 32_769)).toBe(63);
  });

  it("should never go below one row", () => {
    expect(historyRows(0, 1025)).toBe(1);
  });
});

describe("rowsDue", () => {
  it("should ask for nothing inside one interval", () => {
    expect(rowsDue(100, 115, 20)).toBe(0);
  });

  it("should ask for one row when the time crosses into the next interval", () => {
    expect(rowsDue(115, 121, 20)).toBe(1);
  });

  it("should ask for every row a late frame missed", () => {
    expect(rowsDue(100, 365, 20)).toBe(13);
  });

  it("should keep time over many frames that do not divide the interval", () => {
    // A frame every 16 ms against a row every 20 ms
    let rows = 0;

    for (let time = 16; time <= 16_000; time += 16) rows += rowsDue(time - 16, time, 20);

    expect(rows).toBe(800);
  });

  it("should ask for nothing when time runs backwards", () => {
    expect(rowsDue(500, 100, 20)).toBe(0);
  });
});

describe("createSpectrogramHistory", () => {
  it("should start empty", () => {
    const history = createSpectrogramHistory(4, 3);

    expect(history.length).toBe(0);
  });

  it("should return the newest row first", () => {
    const history = createSpectrogramHistory(4, 3);

    history.push([1, 2, 3]);
    history.push([4, 5, 6]);

    expect(Array.from(history.row(0) ?? [])).toEqual([4, 5, 6]);
  });

  it("should keep older rows under the newest", () => {
    const history = createSpectrogramHistory(4, 3);

    history.push([1, 2, 3]);
    history.push([4, 5, 6]);

    expect(Array.from(history.row(1) ?? [])).toEqual([1, 2, 3]);
  });

  it("should repeat a row that stands in for several", () => {
    const history = createSpectrogramHistory(4, 3);

    history.push([1, 2, 3], 3);

    expect(Array.from(history.row(2) ?? [])).toEqual([1, 2, 3]);
  });

  it("should drop the oldest row once it is full", () => {
    const history = createSpectrogramHistory(2, 1);

    history.push([1]);
    history.push([2]);
    history.push([3]);

    expect([history.row(0)?.[0], history.row(1)?.[0], history.length]).toEqual([3, 2, 2]);
  });

  it("should return nothing for a row where nothing was measured", () => {
    const history = createSpectrogramHistory(4, 3);

    history.push([1, 2, 3]);
    history.push(null, 2);
    history.push([4, 5, 6]);

    expect([history.row(1), history.row(2)]).toEqual([null, null]);
  });

  it("should forget the levels of a row it reuses for a gap", () => {
    const history = createSpectrogramHistory(1, 1);

    history.push([7]);
    history.push(null);

    expect(history.row(0)).toBeNull();
  });

  it("should return nothing past the oldest row", () => {
    const history = createSpectrogramHistory(4, 3);

    history.push([1, 2, 3]);

    expect(history.row(1)).toBeNull();
  });

  it("should take no more rows at once than it holds", () => {
    const history = createSpectrogramHistory(2, 1);

    history.push([5], 100);

    expect(history.length).toBe(2);
  });
});

describe("columnEdges", () => {
  // 1 kHz bins from 0 to 8 kHz.
  const SPAN = { min: 0, max: 8000 };

  it("should have one more edge than there are columns", () => {
    expect(columnEdges(4, SPAN, "linear", 1000, 9)).toHaveLength(5);
  });

  it("should space the edges evenly on a linear axis", () => {
    // Two bins per column
    const edges = columnEdges(4, SPAN, "linear", 1000, 9);

    expect(Array.from(edges)).toEqual([0, 2, 4, 6, 8]);
  });

  it("should give the low bins more columns on a log axis", () => {
    // 1 kHz to 8 kHz is three octaves over six columns
    const edges = columnEdges(6, { min: 1000, max: 8000 }, "log", 1000, 9);

    // An octave every two columns
    expect([edges[0], edges[2], edges[4], edges[6]].map((bin) => Math.round(bin))).toEqual([
      1, 2, 4, 8,
    ]);
  });

  it("should stay inside the bins when the span runs past them", () => {
    const edges = columnEdges(4, { min: 0, max: 16_000 }, "linear", 1000, 9);

    expect(Math.max(...edges)).toBe(8);
  });
});

describe("columnLevel", () => {
  const LEVELS = [-90, -20, -90, -90, -60, -90, -90, -90, -90];

  it("should show the highest bin a wide column holds", () => {
    // Bins 0 to 4 in the first column
    const edges = columnEdges(2, { min: 0, max: 8000 }, "linear", 1000, 9);

    expect(columnLevel(LEVELS, edges, 0)).toBe(-20);
  });

  it("should read the higher edge of a column narrower than a bin", () => {
    // A column from bin 0.25 to bin 0.5
    const edges = columnEdges(32, { min: 0, max: 8000 }, "linear", 1000, 9);

    // Halfway from -90 to -20
    expect(columnLevel(LEVELS, edges, 1)).toBeCloseTo(-55);
  });

  it("should show a bin that sits on the edge of a column", () => {
    // A column from bin 0.75 to bin 1
    const edges = columnEdges(32, { min: 0, max: 8000 }, "linear", 1000, 9);

    expect(columnLevel(LEVELS, edges, 3)).toBe(-20);
  });
});

describe("paintRow", () => {
  const LUT = createColorLut(["#000000", "#ffffff"]);
  const EDGES = columnEdges(2, { min: 0, max: 2000 }, "linear", 1000, 3);

  it("should paint each column in the colour of its level", () => {
    const pixels = new Uint8ClampedArray(8);

    // A column at the floor, then one at the top of the range
    paintRow(pixels, 0, [-80, -80, 0], EDGES, LUT, -80, 80);

    expect(Array.from(pixels)).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  });

  it("should start at the offset it is given", () => {
    const pixels = new Uint8ClampedArray(16);

    paintRow(pixels, 8, [0, 0, 0], EDGES, LUT, -80, 80);

    expect(Array.from(pixels.subarray(0, 8))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("should leave a row nothing was measured in transparent", () => {
    const pixels = new Uint8ClampedArray(8).fill(200);

    paintRow(pixels, 0, null, EDGES, LUT, -80, 80);

    expect(Array.from(pixels)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("toScreen", () => {
  it("should put the newest row on top of a vertical screen", () => {
    expect(toScreen({ frequency: 0.25, age: 0 }, "vertical")).toEqual({ x: 0.25, y: 0 });
  });

  it("should put the newest row on the right of a horizontal screen", () => {
    expect(toScreen({ frequency: 0.25, age: 0 }, "horizontal")).toEqual({ x: 1, y: 0.75 });
  });

  it("should put the highest frequency at the top of a horizontal screen", () => {
    expect(toScreen({ frequency: 1, age: 1 }, "horizontal")).toEqual({ x: 0, y: 0 });
  });
});

describe("fromScreen", () => {
  it.each(["vertical", "horizontal"] as const)("should undo toScreen on a %s screen", (way) => {
    const point = { frequency: 0.25, age: 0.75 };

    const back = fromScreen(toScreen(point, way), way);

    expect(back).toEqual(point);
  });
});

describe("timeTicks", () => {
  it("should step a ten second screen in twos", () => {
    expect(timeTicks(10)).toEqual([2, 4, 6, 8]);
  });

  it("should step a minute in tens", () => {
    expect(timeTicks(60)).toEqual([10, 20, 30, 40, 50]);
  });

  it("should step a short screen in round fractions", () => {
    expect(timeTicks(2)).toEqual([0.5, 1, 1.5]);
  });

  it("should leave out a tick that falls on the end", () => {
    expect(timeTicks(3, 3)).toEqual([1, 2]);
  });

  it("should take wider steps when there is room for fewer", () => {
    expect(timeTicks(10, 3)).toEqual([5]);
  });
});
