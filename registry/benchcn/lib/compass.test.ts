import { describe, expect, it } from "vitest";

import {
  cardMarks,
  COMPASS_POINTS,
  compassPoint,
  describeHeading,
  errorReading,
  formatHeading,
  headingError,
  headingFromYaw,
  normalizeHeading,
  unwrapHeading,
} from "./compass";

describe("normalizeHeading", () => {
  it("should leave a heading inside the range alone", () => {
    // #then
    expect(normalizeHeading(45)).toBe(45);
  });

  it("should bring a negative heading round to the same direction", () => {
    // #then
    expect(normalizeHeading(-90)).toBe(270);
  });

  it("should take whole turns off", () => {
    // #then
    expect(normalizeHeading(725)).toBe(5);
  });

  it("should read a full turn as north", () => {
    // #then
    expect(normalizeHeading(360)).toBe(0);
  });

  it("should give null for a missing heading", () => {
    // #then
    expect([normalizeHeading(null), normalizeHeading(undefined)]).toEqual([null, null]);
  });

  it("should give null for a heading that is not a finite number", () => {
    // #then
    expect([normalizeHeading(Number.NaN), normalizeHeading(Number.POSITIVE_INFINITY)]).toEqual([
      null,
      null,
    ]);
  });
});

describe("headingFromYaw", () => {
  it("should read a yaw of zero as east", () => {
    // #then
    expect(headingFromYaw(0)).toBe(90);
  });

  it("should read a quarter turn counterclockwise as north", () => {
    // #then
    expect(headingFromYaw(90)).toBe(0);
  });

  it("should read a quarter turn clockwise as south", () => {
    // #then
    expect(headingFromYaw(-90)).toBe(180);
  });

  it("should read half a turn as west from either side", () => {
    // #then
    expect([headingFromYaw(180), headingFromYaw(-180)]).toEqual([270, 270]);
  });

  it("should take whole turns off a yaw that kept counting", () => {
    // #then
    expect(headingFromYaw(810)).toBe(0);
  });
});

describe("headingError", () => {
  it("should be positive for a target to the right", () => {
    // #then
    expect(headingError(45, 90)).toBe(45);
  });

  it("should be negative for a target to the left", () => {
    // #then
    expect(headingError(90, 45)).toBe(-45);
  });

  it("should cross north the short way to the right", () => {
    // #then
    expect(headingError(350, 10)).toBe(20);
  });

  it("should cross north the short way to the left", () => {
    // #then
    expect(headingError(10, 350)).toBe(-20);
  });

  it("should call a target dead astern a turn to the right", () => {
    // #then
    expect(headingError(0, 180)).toBe(180);
  });

  it("should be zero on target after whole turns", () => {
    // #then
    expect(headingError(725, 5)).toBe(0);
  });
});

describe("unwrapHeading", () => {
  it("should leave a nearby heading alone", () => {
    // #then
    expect(unwrapHeading(10, 14)).toBe(14);
  });

  it("should cross from 359 to 1 by two degrees", () => {
    // #then
    expect(unwrapHeading(359, 1)).toBe(361);
  });

  it("should cross from 1 to 359 by two degrees the other way", () => {
    // #then
    expect(unwrapHeading(1, 359)).toBe(-1);
  });

  it("should keep counting through a run of headings that goes round twice", () => {
    // #given a vehicle turning right in steps of 100 degrees
    const headings = [0, 100, 200, 300, 40, 140, 240, 340, 80];

    // #when
    const turned = headings.reduce<number[]>(
      (card, heading) => [...card, unwrapHeading(card.at(-1) ?? 0, heading)],
      [],
    );

    // #then
    expect(turned).toEqual([0, 100, 200, 300, 400, 500, 600, 700, 800]);
  });

  it("should settle on the value it returned", () => {
    // #given
    const first = unwrapHeading(359.3, 0.9);

    // #then
    expect(unwrapHeading(first, 0.9)).toBe(first);
  });
});

describe("compassPoint", () => {
  it("should name every point at its own bearing", () => {
    // #when
    const named = COMPASS_POINTS.map((point) => compassPoint(point.bearing).abbreviation);

    // #then
    expect(named).toEqual([
      "N",
      "NNE",
      "NE",
      "ENE",
      "E",
      "ESE",
      "SE",
      "SSE",
      "S",
      "SSW",
      "SW",
      "WSW",
      "W",
      "WNW",
      "NW",
      "NNW",
    ]);
  });

  it("should keep north up to the end of its sector at 11.25 degrees", () => {
    // #then
    expect(compassPoint(11.24).abbreviation).toBe("N");
  });

  it("should give a boundary to the sector that starts on it", () => {
    // #then
    expect(compassPoint(11.25).abbreviation).toBe("NNE");
  });

  it("should start north again at 348.75 degrees", () => {
    // #then
    expect([compassPoint(348.74).abbreviation, compassPoint(348.75).abbreviation]).toEqual([
      "NNW",
      "N",
    ]);
  });

  it("should name a heading outside one turn", () => {
    // #then
    expect(compassPoint(-90).name).toBe("west");
  });
});

describe("cardMarks", () => {
  it("should put a mark every 5 degrees round the card", () => {
    // #then
    expect(cardMarks()).toHaveLength(72);
  });

  it("should label the cardinal points with their letters and every 30 degrees between", () => {
    // #when
    const labels = cardMarks()
      .filter((mark) => mark.label !== null)
      .map((mark) => mark.label);

    // #then
    expect(labels).toEqual([
      "N",
      "30",
      "60",
      "E",
      "120",
      "150",
      "S",
      "210",
      "240",
      "W",
      "300",
      "330",
    ]);
  });

  it("should make every tenth degree a major mark", () => {
    // #when
    const major = cardMarks()
      .filter((mark) => mark.major && mark.bearing < 45)
      .map((mark) => mark.bearing);

    // #then
    expect(major).toEqual([0, 10, 20, 30, 40]);
  });
});

describe("formatHeading", () => {
  it("should pad a heading to three digits", () => {
    // #then
    expect(formatHeading(45, 0)).toBe("045");
  });

  it("should keep three digits before the point with decimals", () => {
    // #then
    expect(formatHeading(7.25, 1)).toBe("007.3");
  });

  it("should read a heading that rounds up to a full turn as north", () => {
    // #then
    expect(formatHeading(359.6, 0)).toBe("000");
  });

  it("should show two dashes without a reading", () => {
    // #then
    expect(formatHeading(null, 0)).toBe("--");
  });
});

describe("errorReading", () => {
  it("should name a turn to the right", () => {
    // #then
    expect(errorReading(350, 10, 0)).toEqual({ value: "20", direction: "right" });
  });

  it("should name a turn to the left and drop the sign", () => {
    // #then
    expect(errorReading(90, 82.75, 1)).toEqual({ value: "7.3", direction: "left" });
  });

  it("should give no direction to an error that rounds to zero", () => {
    // #then
    expect(errorReading(90, 90.4, 0)).toEqual({ value: "0", direction: null });
  });

  it("should show two dashes without a heading", () => {
    // #then
    expect(errorReading(null, 90, 0)).toEqual({ value: "--", direction: null });
  });

  it("should show two dashes without a target", () => {
    // #then
    expect(errorReading(90, null, 0)).toEqual({ value: "--", direction: null });
  });
});

describe("describeHeading", () => {
  it("should state the heading with its point in words", () => {
    // #then
    expect(describeHeading(45, undefined, 0)).toBe("Heading 45 degrees north-east");
  });

  it("should add the target and the turn to it", () => {
    // #then
    expect(describeHeading(45, 90, 0)).toBe(
      "Heading 45 degrees north-east, target 90 degrees east, 45 degrees right",
    );
  });

  it("should leave the turn off when on target", () => {
    // #then
    expect(describeHeading(1, 1, 0)).toBe("Heading 1 degree north, target 1 degree north");
  });

  it("should say which reading is missing", () => {
    // #then
    expect(describeHeading(null, null, 0)).toBe("Heading unknown, target unknown");
  });
});
