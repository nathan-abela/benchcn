import { describe, expect, it } from "vitest";

import { createColorLut } from "./color-maps";
import {
  cellAt,
  cellIndex,
  cellOf,
  colorRange,
  frameStats,
  moveCell,
  orientFrame,
  paintFrame,
  smoothScale,
  upsample,
} from "./thermal-math";

const NO_READING = Number.NaN;

describe("frameStats", () => {
  it("should find the coldest and the hottest value", () => {
    // #when
    const stats = frameStats([21, 34, 19, 22], 4);

    // #then
    expect([stats?.min, stats?.max]).toEqual([19, 34]);
  });

  it("should average every cell", () => {
    // #when
    const stats = frameStats([20, 22, 24, 26], 4);

    // #then
    expect(stats?.mean).toBe(23);
  });

  it("should point at the hottest cell", () => {
    // #when
    const stats = frameStats([21, 22, 35, 22], 4);

    // #then
    expect(stats?.hottest).toBe(2);
  });

  it("should leave a dead pixel out of the mean", () => {
    // #when
    const stats = frameStats([20, NO_READING, 24], 3);

    // #then
    expect(stats?.mean).toBe(22);
  });

  it("should read only the cells of the grid from a longer buffer", () => {
    // #when
    const stats = frameStats([20, 21, 99], 2);

    // #then
    expect(stats?.max).toBe(21);
  });

  it("should have nothing to say about a frame with no readings", () => {
    // #then
    expect(frameStats([NO_READING, NO_READING], 2)).toBeNull();
  });
});

describe("colorRange", () => {
  const stats = { min: 19.5, max: 33.2, mean: 22, hottest: 0 };

  it("should follow the frame when no end is given", () => {
    // #then
    expect(colorRange(stats)).toEqual({ min: 19.5, max: 33.2 });
  });

  it("should keep the ends it is given", () => {
    // #then
    expect(colorRange(stats, 0, 80)).toEqual({ min: 0, max: 80 });
  });

  it("should follow the frame at the end that is left out", () => {
    // #then
    expect(colorRange(stats, 15)).toEqual({ min: 15, max: 33.2 });
  });

  it("should widen a frame at one temperature to one unit about it", () => {
    // #given
    const flat = { min: 22, max: 22, mean: 22, hottest: 0 };

    // #then
    expect(colorRange(flat)).toEqual({ min: 21.5, max: 22.5 });
  });

  it("should still give a range before the first frame", () => {
    // #then
    expect(colorRange(null)).toEqual({ min: -0.5, max: 0.5 });
  });
});

describe("cellAt", () => {
  it("should find the cell under a point", () => {
    // #when a little right of the middle and near the top of an 8 by 8 grid
    const cell = cellAt(0.6, 0.1, 8, 8);

    // #then
    expect(cell).toEqual({ row: 0, column: 4 });
  });

  it("should keep the far edge inside the last cell", () => {
    // #then
    expect(cellAt(1, 1, 24, 32)).toEqual({ row: 23, column: 31 });
  });

  it("should keep a point dragged off the screen inside the grid", () => {
    // #then
    expect(cellAt(-0.2, 1.4, 24, 32)).toEqual({ row: 23, column: 0 });
  });
});

describe("moveCell", () => {
  it("should step one cell the way it is told", () => {
    // #then
    expect(moveCell({ row: 3, column: 3 }, { x: 1, y: 0 }, 8, 8)).toEqual({ row: 3, column: 4 });
  });

  it("should stop at the edge of the grid", () => {
    // #then
    expect(moveCell({ row: 0, column: 7 }, { x: 1, y: -1 }, 8, 8)).toEqual({ row: 0, column: 7 });
  });
});

describe("cellIndex", () => {
  it("should count along the rows from the top left", () => {
    // #then
    expect(cellIndex({ row: 2, column: 5 }, 32)).toBe(69);
  });

  it("should be undone by cellOf", () => {
    // #then
    expect(cellOf(69, 32)).toEqual({ row: 2, column: 5 });
  });
});

describe("orientFrame", () => {
  // Two rows of three: 1 2 3 over 4 5 6.
  const frame = [1, 2, 3, 4, 5, 6];

  function orient(mirror: boolean, flip: boolean): number[] {
    return Array.from(orientFrame(frame, 2, 3, mirror, flip, new Float32Array(6)));
  }

  it("should keep a frame as it comes when neither is set", () => {
    // #then
    expect(orient(false, false)).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("should swap left and right when mirrored", () => {
    // #then
    expect(orient(true, false)).toEqual([3, 2, 1, 6, 5, 4]);
  });

  it("should swap top and bottom when flipped", () => {
    // #then
    expect(orient(false, true)).toEqual([4, 5, 6, 1, 2, 3]);
  });

  it("should turn the frame half a turn with both", () => {
    // #then
    expect(orient(true, true)).toEqual([6, 5, 4, 3, 2, 1]);
  });
});

describe("smoothScale", () => {
  it("should give an 8 by 8 grid 32 pixels a cell", () => {
    // #then
    expect(smoothScale(8, 8)).toBe(32);
  });

  it("should size the picture by the longer side", () => {
    // #then
    expect(smoothScale(24, 32)).toBe(8);
  });

  it("should leave a grid that is already fine as it is", () => {
    // #then
    expect(smoothScale(480, 640)).toBe(1);
  });
});

describe("upsample", () => {
  it("should run in a straight line from one cell to the next", () => {
    // #when two cells, four values each
    const row = upsample([0, 8], 1, 2, 4, new Float32Array(8));

    // #then flat out to the middle of each cell, then one step per value
    expect(Array.from(row)).toEqual([0, 0, 1, 3, 5, 7, 8, 8]);
  });

  it("should blend down the rows as well as across", () => {
    // #when
    const picture = upsample([0, 0, 8, 8], 2, 2, 2, new Float32Array(16));

    // #then every column reads the same from top to bottom
    expect(Array.from(picture).filter((_, i) => i % 4 === 0)).toEqual([0, 2, 6, 8]);
  });

  it("should keep a frame as it is at one value per cell", () => {
    // #when
    const picture = upsample([1, 2, 3, 4], 2, 2, 1, new Float32Array(4));

    // #then
    expect(Array.from(picture)).toEqual([1, 2, 3, 4]);
  });

  it("should leave a dead pixel empty", () => {
    // #when
    const row = upsample([NO_READING, 8], 1, 2, 2, new Float32Array(4));

    // #then
    expect(Array.from(row.subarray(0, 2))).toEqual([NO_READING, NO_READING]);
  });

  it("should keep a dead pixel out of the cell beside it", () => {
    // #when
    const row = upsample([NO_READING, 8], 1, 2, 2, new Float32Array(4));

    // #then
    expect(Array.from(row.subarray(2))).toEqual([8, 8]);
  });
});

describe("paintFrame", () => {
  const lut = createColorLut(["#000000", "#ffffff"]);

  function paint(values: number[]): number[] {
    const pixels = new Uint8ClampedArray(values.length * 4);
    paintFrame(pixels, values, values.length, lut, { min: 20, max: 30 });
    return Array.from(pixels);
  }

  it("should paint the bottom of the range in the first colour", () => {
    // #then
    expect(paint([20])).toEqual([0, 0, 0, 255]);
  });

  it("should paint the top of the range in the last colour", () => {
    // #then
    expect(paint([30])).toEqual([255, 255, 255, 255]);
  });

  it("should hold a value past the range at the nearest end", () => {
    // #then
    expect(paint([45])).toEqual([255, 255, 255, 255]);
  });

  it("should leave a dead pixel transparent", () => {
    // #then
    expect(paint([NO_READING])[3]).toBe(0);
  });
});
