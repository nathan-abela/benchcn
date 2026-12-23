import { describe, expect, it } from "vitest";

import { type ConsoleLine, countNewLines } from "./serial-console";

const log = (from: number, count: number): ConsoleLine[] =>
  Array.from({ length: count }, (_, i) => ({ id: i, text: `line ${from + i}`, t: from + i }));
const texts = (...values: string[]): ConsoleLine[] => values.map((text) => ({ text }));

describe("countNewLines", () => {
  it("counts lines added to a growing log", () => {
    expect(countNewLines(log(0, 10), log(0, 13))).toBe(3);
  });

  it("counts every line of a log that was empty", () => {
    expect(countNewLines([], log(0, 4))).toBe(4);
  });

  it("counts nothing when the log is unchanged or cleared", () => {
    expect(countNewLines(log(0, 10), log(0, 10))).toBe(0);
    expect(countNewLines(log(0, 10), [])).toBe(0);
  });

  it("counts new lines once a capped log stops growing", () => {
    expect(countNewLines(log(0, 200), log(30, 200))).toBe(30);
  });

  it("counts the whole log when every known line has been dropped", () => {
    expect(countNewLines(log(0, 200), log(500, 200))).toBe(200);
  });

  it("tells repeated text apart by the lines before it", () => {
    const previous = texts("a", "b", "a", "b");
    const next = texts("b", "a", "b", "a");

    expect(countNewLines(previous, next)).toBe(1);
  });

  it("counts from the last known line when one is dropped from the middle", () => {
    const previous = texts("sent", "one", "two");
    const next = texts("sent", "two", "three");

    expect(countNewLines(previous, next)).toBe(1);
  });
});
