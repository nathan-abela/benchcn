import { describe, expect, it } from "vitest";

import { COLOR_MAPS, colorIndex, colorMapStops, createColorLut } from "./color-maps";

function entry(lut: Uint8ClampedArray, index: number): number[] {
  return Array.from(lut.subarray(index * 4, index * 4 + 4));
}

/** The largest difference in any of red, green and blue. */
function distance(a: number[], b: number[]): number {
  return Math.max(...[0, 1, 2].map((channel) => Math.abs(a[channel] - b[channel])));
}

describe("COLOR_MAPS", () => {
  it.each(["inferno", "viridis"] as const)("should hold every fifth entry of %s", (name) => {
    // #when / #then 0, 5, 10 up to 255
    expect(COLOR_MAPS[name]).toHaveLength(52);
  });
});

describe("createColorLut", () => {
  // Entries of matplotlib's `_inferno_data` and `_viridis_data`, times 255 and rounded.
  it("should start inferno at its first published entry", () => {
    // #when
    const lut = createColorLut("inferno");

    // #then (0.001462, 0.000466, 0.013866)
    expect(entry(lut, 0)).toEqual([0, 0, 4, 255]);
  });

  it("should end inferno at its last published entry", () => {
    // #when
    const lut = createColorLut("inferno");

    // #then (0.988362, 0.998364, 0.644924)
    expect(entry(lut, 255)).toEqual([252, 255, 164, 255]);
  });

  it("should reproduce an inferno entry that is one of the stops", () => {
    // #when
    const lut = createColorLut("inferno");

    // #then entry 120 is (0.688653, 0.192239, 0.357603)
    expect(entry(lut, 120)).toEqual([176, 49, 91, 255]);
  });

  it("should land within 1/255 of an inferno entry between two stops", () => {
    // #when
    const lut = createColorLut("inferno");

    // #then entry 128 is (0.735683, 0.215906, 0.330245)
    expect(distance(entry(lut, 128), [188, 55, 84])).toBeLessThanOrEqual(1);
  });

  it("should start viridis at its first published entry", () => {
    // #when
    const lut = createColorLut("viridis");

    // #then (0.267004, 0.004874, 0.329415)
    expect(entry(lut, 0)).toEqual([68, 1, 84, 255]);
  });

  it("should end viridis at its last published entry", () => {
    // #when
    const lut = createColorLut("viridis");

    // #then (0.993248, 0.906157, 0.143936)
    expect(entry(lut, 255)).toEqual([253, 231, 37, 255]);
  });

  it("should land within 1/255 of a viridis entry between two stops", () => {
    // #when
    const lut = createColorLut("viridis");

    // #then entry 128 is (0.127568, 0.566949, 0.550556)
    expect(distance(entry(lut, 128), [33, 145, 140])).toBeLessThanOrEqual(1);
  });

  it("should blend halfway between two custom stops", () => {
    // #when
    const lut = createColorLut(["#000000", "#ff0000", "#ffff00"]);

    // #then three quarters of the way up is halfway from red to yellow
    expect(entry(lut, 191)).toEqual([255, 127, 0, 255]);
  });

  it("should fall back to inferno for a list with a colour it cannot read", () => {
    // #when
    const lut = createColorLut(["red", "#ffffff"]);

    // #then
    expect(entry(lut, 255)).toEqual([252, 255, 164, 255]);
  });
});

describe("colorMapStops", () => {
  it("should fall back to inferno for a single stop", () => {
    // #when / #then
    expect(colorMapStops(["#ffffff"])).toBe(COLOR_MAPS.inferno);
  });

  it("should keep a custom list as it is", () => {
    // #given
    const custom = ["#000000", "#00ff00"];

    // #when / #then
    expect(colorMapStops(custom)).toBe(custom);
  });
});

describe("colorIndex", () => {
  it("should read the floor as the first entry", () => {
    // #when / #then
    expect(colorIndex(-80, -80, 80)).toBe(0);
  });

  it("should read the top of the range as the last entry", () => {
    // #when / #then
    expect(colorIndex(0, -80, 80)).toBe(255);
  });

  it("should read the middle of the range as the middle of the table", () => {
    // #when / #then
    expect(colorIndex(-40, -80, 80)).toBe(128);
  });

  it("should hold a level under the floor at the first entry", () => {
    // #when / #then
    expect(colorIndex(-300, -80, 80)).toBe(0);
  });

  it("should hold a level over the top at the last entry", () => {
    // #when / #then
    expect(colorIndex(12, -80, 80)).toBe(255);
  });
});
