import { describe, expect, it } from "vitest";

import { detentsFromTravel, fractionOf, roundTo, stepValue } from "./stepper";

describe("stepValue", () => {
  it("should land ten steps of 0.1 exactly on 1", () => {
    const value = stepValue(0, 10, { min: 0, max: 5, step: 0.1 });

    expect(value).toBe(1);
  });

  it("should stop at max instead of overshooting", () => {
    expect(stepValue(29.5, 3, { min: 0, max: 30, step: 0.5 })).toBe(30);
  });

  it("should snap an off-grid value onto the grid anchored at min", () => {
    // A value the device rounded to something between steps
    const range = { min: 0.05, max: 3, step: 0.1 };

    const value = stepValue(1.12, 1, range);

    expect(value).toBe(1.25);
  });

  it("should come round from max to min when wrapping", () => {
    expect(stepValue(359, 1, { min: 0, max: 359, step: 1, wrap: true })).toBe(0);
  });

  it("should wrap backwards from min to max", () => {
    expect(stepValue(1, -1, { min: 1, max: 16, step: 1, wrap: true })).toBe(16);
  });
});

describe("fractionOf", () => {
  it("should clamp values outside the range", () => {
    expect([fractionOf(-5, 0, 10), fractionOf(15, 0, 10)]).toEqual([0, 1]);
  });

  it("should not divide by zero on an empty range", () => {
    expect(fractionOf(3, 3, 3)).toBe(0);
  });
});

describe("detentsFromTravel", () => {
  it("should keep the leftover travel for the next move", () => {
    expect(detentsFromTravel(-31, 12)).toEqual({ detents: -2, remainder: -7 });
  });

  it("should not click until a whole detent has been travelled", () => {
    // A knob with 15 degrees to a detent, turned 14 degrees
    expect(detentsFromTravel(14, 15)).toEqual({ detents: 0, remainder: 14 });
  });
});

describe("roundTo", () => {
  it("should remove binary drift", () => {
    expect(roundTo(0.1 + 0.2, 1)).toBe(0.3);
  });
});
