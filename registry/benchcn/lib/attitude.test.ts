import { describe, expect, it } from "vitest";

import {
  angleReading,
  describeAttitude,
  normalizeAttitude,
  pitchMarks,
  ROLL_DIRECTIONS,
  unwrapDegrees,
  wrapDegrees,
} from "./attitude";

describe("wrapDegrees", () => {
  it("should leave an angle inside the range alone", () => {
    // #then
    expect(wrapDegrees(-45)).toBe(-45);
  });

  it("should bring an angle past 180 round to the negative side", () => {
    // #then
    expect(wrapDegrees(190)).toBe(-170);
  });

  it("should take whole turns off", () => {
    // #then
    expect(wrapDegrees(-725)).toBe(-5);
  });

  it("should give half a turn as 180 from either side", () => {
    // #then
    expect([wrapDegrees(180), wrapDegrees(-180)]).toEqual([180, 180]);
  });
});

describe("normalizeAttitude", () => {
  it("should pass an ordinary attitude through", () => {
    // #then
    expect(normalizeAttitude(12, -5)).toEqual({ roll: 12, pitch: -5 });
  });

  it("should wrap a roll past 180 degrees", () => {
    // #then
    expect(normalizeAttitude(270, 0)).toEqual({ roll: -90, pitch: 0 });
  });

  it("should keep a pitch of straight up", () => {
    // #then
    expect(normalizeAttitude(10, 90)).toEqual({ roll: 10, pitch: 90 });
  });

  it("should fold a pitch past straight up and turn the roll half a circle", () => {
    // #then
    expect(normalizeAttitude(10, 100)).toEqual({ roll: -170, pitch: 80 });
  });

  it("should fold a pitch past straight down the same way", () => {
    // #then
    expect(normalizeAttitude(0, -135)).toEqual({ roll: 180, pitch: -45 });
  });

  it("should read a pitch of half a turn as level and upside down", () => {
    // #then
    expect(normalizeAttitude(0, 180)).toEqual({ roll: 180, pitch: 0 });
  });

  it("should give null for a missing roll and still fold the pitch", () => {
    // #then
    expect(normalizeAttitude(undefined, 100)).toEqual({ roll: null, pitch: 80 });
  });

  it("should give null for a pitch that is not a finite number", () => {
    // #then
    expect(normalizeAttitude(370, Number.NaN)).toEqual({ roll: 10, pitch: null });
  });

  it("should give null for both without readings", () => {
    // #then
    expect(normalizeAttitude(null, Number.POSITIVE_INFINITY)).toEqual({ roll: null, pitch: null });
  });
});

describe("unwrapDegrees", () => {
  it("should leave a nearby angle alone", () => {
    // #then
    expect(unwrapDegrees(10, 14)).toBe(14);
  });

  it("should cross from 179 to -179 by two degrees", () => {
    // #then
    expect(unwrapDegrees(179, -179)).toBe(181);
  });

  it("should keep counting after whole turns", () => {
    // #given a horizon that has already gone round twice
    const previous = 725;

    // #then
    expect(unwrapDegrees(previous, 10)).toBe(730);
  });

  it("should settle on the value it returned", () => {
    // #given
    const first = unwrapDegrees(179.3, -179.1);

    // #then
    expect(unwrapDegrees(first, -179.1)).toBe(first);
  });
});

describe("pitchMarks", () => {
  it("should number a mark every 10 degrees up to 90 either side of the horizon", () => {
    // #when
    const major = pitchMarks()
      .filter((mark) => mark.major)
      .map((mark) => mark.pitch);

    // #then
    expect(major).toEqual([
      -90, -80, -70, -60, -50, -40, -30, -20, -10, 10, 20, 30, 40, 50, 60, 70, 80, 90,
    ]);
  });

  it("should put a shorter mark at each 5 degrees between", () => {
    // #when
    const minor = pitchMarks()
      .filter((mark) => !mark.major && mark.pitch > 0)
      .map((mark) => mark.pitch);

    // #then
    expect(minor).toEqual([5, 15, 25, 35, 45, 55, 65, 75, 85]);
  });
});

describe("angleReading", () => {
  it("should name the positive direction", () => {
    // #then
    expect(angleReading(12.4, 0, ROLL_DIRECTIONS)).toEqual({ value: "12", direction: "right" });
  });

  it("should name the negative direction and drop the sign", () => {
    // #then
    expect(angleReading(-7.25, 1, ROLL_DIRECTIONS)).toEqual({ value: "7.3", direction: "left" });
  });

  it("should give no direction to an angle that rounds to zero", () => {
    // #then
    expect(angleReading(-0.4, 0, ROLL_DIRECTIONS)).toEqual({ value: "0", direction: null });
  });

  it("should show two dashes without a reading", () => {
    // #then
    expect(angleReading(null, 0, ROLL_DIRECTIONS)).toEqual({ value: "--", direction: null });
  });
});

describe("describeAttitude", () => {
  it("should state both angles with their directions", () => {
    // #then
    expect(describeAttitude({ roll: 12, pitch: 5 }, 0)).toBe(
      "Roll 12 degrees right, pitch 5 degrees up",
    );
  });

  it("should leave the direction off a level axis", () => {
    // #then
    expect(describeAttitude({ roll: 0, pitch: -1 }, 0)).toBe("Roll 0 degrees, pitch 1 degree down");
  });

  it("should say which reading is missing", () => {
    // #then
    expect(describeAttitude({ roll: null, pitch: 3 }, 0)).toBe("Roll unknown, pitch 3 degrees up");
  });
});
