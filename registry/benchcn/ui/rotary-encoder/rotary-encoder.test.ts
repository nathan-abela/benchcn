import { describe, expect, it } from "vitest";

import { angleDelta, angleFrom, rotaryEncoderStatus } from "./rotary-encoder";

describe("rotaryEncoderStatus", () => {
  it("should say Not sent while the knob is still turning", () => {
    // #given
    const props = { commanded: 5, confirmed: 5, pending: false, error: null };

    // #when / #then
    expect(rotaryEncoderStatus(props, 6, 0.5)).toBe("draft");
  });

  it("should report a mismatch when the device clamped the value", () => {
    // #given
    const props = { commanded: 32, confirmed: 30, pending: false, error: null };

    // #when / #then
    expect(rotaryEncoderStatus(props, null, 0.5)).toBe("mismatch");
  });
});

describe("angleFrom", () => {
  it("should read zero straight up", () => {
    // #when / #then
    expect(angleFrom(50, 50, 50, 10)).toBeCloseTo(0);
  });

  it("should read a quarter turn clockwise at three o'clock", () => {
    // #when / #then
    expect(angleFrom(50, 50, 90, 50)).toBeCloseTo(90);
  });

  it("should read the left side as a negative angle", () => {
    // #when / #then
    expect(angleFrom(50, 50, 10, 50)).toBeCloseTo(-90);
  });
});

describe("angleDelta", () => {
  it("should turn clockwise as positive", () => {
    // #when / #then
    expect(angleDelta(10, 40)).toBe(30);
  });

  it("should take the short way across the bottom of the dial", () => {
    // #given the finger passing six o'clock, where the angle flips from 170 to -170

    // #when / #then
    expect([angleDelta(170, -170), angleDelta(-170, 170)]).toEqual([20, -20]);
  });
});
