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
    // #when / #then
    expect(historyRows(2, 1025)).toBe(120);
  });

  it("should stop at 512 rows for a long screen", () => {
    // #when / #then
    expect(historyRows(60, 1025)).toBe(512);
  });

  it("should keep fewer rows of a long FFT", () => {
    // #when / #then 2 ** 21 levels over 32769 bins
    expect(historyRows(60, 32_769)).toBe(63);
  });

  it("should never go below one row", () => {
    // #when / #then
    expect(historyRows(0, 1025)).toBe(1);
  });
});

describe("rowsDue", () => {
  it("should ask for nothing inside one interval", () => {
    // #when / #then
    expect(rowsDue(100, 115, 20)).toBe(0);
  });

  it("should ask for one row when the time crosses into the next interval", () => {
    // #when / #then
    expect(rowsDue(115, 121, 20)).toBe(1);
  });

  it("should ask for every row a late frame missed", () => {
    // #when / #then
    expect(rowsDue(100, 365, 20)).toBe(13);
  });

  it("should keep time over many frames that do not divide the interval", () => {
    // #given a frame every 16 ms against a row every 20 ms
    let rows = 0;

    // #when
    for (let time = 16; time <= 16_000; time += 16) rows += rowsDue(time - 16, time, 20);

    // #then
    expect(rows).toBe(800);
  });

  it("should ask for nothing when time runs backwards", () => {
    // #when / #then
    expect(rowsDue(500, 100, 20)).toBe(0);
  });
});

describe("createSpectrogramHistory", () => {
  it("should start empty", () => {
    // #when
    const history = createSpectrogramHistory(4, 3);

    // #then
    expect(history.length).toBe(0);
  });

  it("should return the newest row first", () => {
    // #given
    const history = createSpectrogramHistory(4, 3);

    // #when
    history.push([1, 2, 3]);
    history.push([4, 5, 6]);

    // #then
    expect(Array.from(history.row(0) ?? [])).toEqual([4, 5, 6]);
  });

  it("should keep older rows under the newest", () => {
    // #given
    const history = createSpectrogramHistory(4, 3);

    // #when
    history.push([1, 2, 3]);
    history.push([4, 5, 6]);

    // #then
    expect(Array.from(history.row(1) ?? [])).toEqual([1, 2, 3]);
  });

  it("should repeat a row that stands in for several", () => {
    // #given
    const history = createSpectrogramHistory(4, 3);

    // #when
    history.push([1, 2, 3], 3);

    // #then
    expect(Array.from(history.row(2) ?? [])).toEqual([1, 2, 3]);
  });

  it("should drop the oldest row once it is full", () => {
    // #given
    const history = createSpectrogramHistory(2, 1);

    // #when
    history.push([1]);
    history.push([2]);
    history.push([3]);

    // #then
    expect([history.row(0)?.[0], history.row(1)?.[0], history.length]).toEqual([3, 2, 2]);
  });

  it("should return nothing for a row where nothing was measured", () => {
    // #given
    const history = createSpectrogramHistory(4, 3);

    // #when
    history.push([1, 2, 3]);
    history.push(null, 2);
    history.push([4, 5, 6]);

    // #then
    expect([history.row(1), history.row(2)]).toEqual([null, null]);
  });

  it("should forget the levels of a row it reuses for a gap", () => {
    // #given
    const history = createSpectrogramHistory(1, 1);

    // #when
    history.push([7]);
    history.push(null);

    // #then
    expect(history.row(0)).toBeNull();
  });

  it("should return nothing past the oldest row", () => {
    // #given
    const history = createSpectrogramHistory(4, 3);

    // #when
    history.push([1, 2, 3]);

    // #then
    expect(history.row(1)).toBeNull();
  });

  it("should take no more rows at once than it holds", () => {
    // #given
    const history = createSpectrogramHistory(2, 1);

    // #when
    history.push([5], 100);

    // #then
    expect(history.length).toBe(2);
  });
});

describe("columnEdges", () => {
  // 1 kHz bins from 0 to 8 kHz.
  const SPAN = { min: 0, max: 8000 };

  it("should have one more edge than there are columns", () => {
    // #when / #then
    expect(columnEdges(4, SPAN, "linear", 1000, 9)).toHaveLength(5);
  });

  it("should space the edges evenly on a linear axis", () => {
    // #when two bins per column
    const edges = columnEdges(4, SPAN, "linear", 1000, 9);

    // #then
    expect(Array.from(edges)).toEqual([0, 2, 4, 6, 8]);
  });

  it("should give the low bins more columns on a log axis", () => {
    // #when 1 kHz to 8 kHz is three octaves over six columns
    const edges = columnEdges(6, { min: 1000, max: 8000 }, "log", 1000, 9);

    // #then an octave every two columns
    expect([edges[0], edges[2], edges[4], edges[6]].map((bin) => Math.round(bin))).toEqual([
      1, 2, 4, 8,
    ]);
  });

  it("should stay inside the bins when the span runs past them", () => {
    // #when
    const edges = columnEdges(4, { min: 0, max: 16_000 }, "linear", 1000, 9);

    // #then
    expect(Math.max(...edges)).toBe(8);
  });
});

describe("columnLevel", () => {
  const LEVELS = [-90, -20, -90, -90, -60, -90, -90, -90, -90];

  it("should show the highest bin a wide column holds", () => {
    // #given bins 0 to 4 in the first column
    const edges = columnEdges(2, { min: 0, max: 8000 }, "linear", 1000, 9);

    // #when / #then
    expect(columnLevel(LEVELS, edges, 0)).toBe(-20);
  });

  it("should read the higher edge of a column narrower than a bin", () => {
    // #given a column from bin 0.25 to bin 0.5
    const edges = columnEdges(32, { min: 0, max: 8000 }, "linear", 1000, 9);

    // #when / #then halfway from -90 to -20
    expect(columnLevel(LEVELS, edges, 1)).toBeCloseTo(-55);
  });

  it("should show a bin that sits on the edge of a column", () => {
    // #given a column from bin 0.75 to bin 1
    const edges = columnEdges(32, { min: 0, max: 8000 }, "linear", 1000, 9);

    // #when / #then
    expect(columnLevel(LEVELS, edges, 3)).toBe(-20);
  });
});

describe("paintRow", () => {
  const LUT = createColorLut(["#000000", "#ffffff"]);
  const EDGES = columnEdges(2, { min: 0, max: 2000 }, "linear", 1000, 3);

  it("should paint each column in the colour of its level", () => {
    // #given
    const pixels = new Uint8ClampedArray(8);

    // #when a column at the floor, then one at the top of the range
    paintRow(pixels, 0, [-80, -80, 0], EDGES, LUT, -80, 80);

    // #then
    expect(Array.from(pixels)).toEqual([0, 0, 0, 255, 255, 255, 255, 255]);
  });

  it("should start at the offset it is given", () => {
    // #given
    const pixels = new Uint8ClampedArray(16);

    // #when
    paintRow(pixels, 8, [0, 0, 0], EDGES, LUT, -80, 80);

    // #then
    expect(Array.from(pixels.subarray(0, 8))).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });

  it("should leave a row nothing was measured in transparent", () => {
    // #given
    const pixels = new Uint8ClampedArray(8).fill(200);

    // #when
    paintRow(pixels, 0, null, EDGES, LUT, -80, 80);

    // #then
    expect(Array.from(pixels)).toEqual([0, 0, 0, 0, 0, 0, 0, 0]);
  });
});

describe("toScreen", () => {
  it("should put the newest row on top of a vertical screen", () => {
    // #when / #then
    expect(toScreen({ frequency: 0.25, age: 0 }, "vertical")).toEqual({ x: 0.25, y: 0 });
  });

  it("should put the newest row on the right of a horizontal screen", () => {
    // #when / #then
    expect(toScreen({ frequency: 0.25, age: 0 }, "horizontal")).toEqual({ x: 1, y: 0.75 });
  });

  it("should put the highest frequency at the top of a horizontal screen", () => {
    // #when / #then
    expect(toScreen({ frequency: 1, age: 1 }, "horizontal")).toEqual({ x: 0, y: 0 });
  });
});

describe("fromScreen", () => {
  it.each(["vertical", "horizontal"] as const)("should undo toScreen on a %s screen", (way) => {
    // #given
    const point = { frequency: 0.25, age: 0.75 };

    // #when
    const back = fromScreen(toScreen(point, way), way);

    // #then
    expect(back).toEqual(point);
  });
});

describe("timeTicks", () => {
  it("should step a ten second screen in twos", () => {
    // #when / #then
    expect(timeTicks(10)).toEqual([2, 4, 6, 8]);
  });

  it("should step a minute in tens", () => {
    // #when / #then
    expect(timeTicks(60)).toEqual([10, 20, 30, 40, 50]);
  });

  it("should step a short screen in round fractions", () => {
    // #when / #then
    expect(timeTicks(2)).toEqual([0.5, 1, 1.5]);
  });

  it("should leave out a tick that falls on the end", () => {
    // #when / #then
    expect(timeTicks(3, 3)).toEqual([1, 2]);
  });

  it("should take wider steps when there is room for fewer", () => {
    // #when / #then
    expect(timeTicks(10, 3)).toEqual([5]);
  });
});
