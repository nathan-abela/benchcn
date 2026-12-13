import { describe, expect, it } from "vitest";

import { attitudeFromOrientation } from "./device-attitude";

describe("attitudeFromOrientation", () => {
  it("reads no roll with the screen upright, the specification's beta of 90", () => {
    // #given
    const beta = 90;

    // #when
    const { roll } = attitudeFromOrientation(beta, 0, 0);

    // #then
    expect(roll).toBeCloseTo(0);
  });

  it("reads no pitch with the screen upright", () => {
    // #given
    const beta = 90;

    // #when
    const { pitch } = attitudeFromOrientation(beta, 0, 0);

    // #then
    expect(pitch).toBeCloseTo(0);
  });

  it("reads a right roll with the top of the screen to the right, the specification's gamma of 90", () => {
    // #given
    const gamma = 90;

    // #when
    const { roll } = attitudeFromOrientation(0, gamma, 0);

    // #then
    expect(roll).toBeCloseTo(90);
  });

  it("reads a left roll with the top of the screen to the left", () => {
    // #given
    const gamma = -90;

    // #when
    const { roll } = attitudeFromOrientation(0, gamma, 0);

    // #then
    expect(roll).toBeCloseTo(-90);
  });

  it("reads the angle an upright screen is turned clockwise", () => {
    // #given
    const turnedThirtyDegrees = { beta: 120, gamma: -90 };

    // #when
    const { roll } = attitudeFromOrientation(
      turnedThirtyDegrees.beta,
      turnedThirtyDegrees.gamma,
      0,
    );

    // #then
    expect(roll).toBeCloseTo(30);
  });

  it("looks down when the top of the screen leans away", () => {
    // #given
    const beta = 60;

    // #when
    const { pitch } = attitudeFromOrientation(beta, 0, 0);

    // #then
    expect(pitch).toBeCloseTo(-30);
  });

  it("looks up when the top of the screen leans towards the reader", () => {
    // #given
    const beta = 120;

    // #when
    const { pitch } = attitudeFromOrientation(beta, 0, 0);

    // #then
    expect(pitch).toBeCloseTo(30);
  });

  it("looks straight down lying flat with the screen up", () => {
    // #given
    const beta = 0;

    // #when
    const { pitch } = attitudeFromOrientation(beta, 0, 0);

    // #then
    expect(pitch).toBeCloseTo(-90);
  });

  it("gives no roll lying flat, where the screen has no up", () => {
    // #given
    const beta = 2;

    // #when
    const { roll } = attitudeFromOrientation(beta, 1, 0);

    // #then
    expect(roll).toBeNull();
  });

  it("gives no roll lying face down", () => {
    // #given
    const beta = -180;

    // #when
    const { roll } = attitudeFromOrientation(beta, 0, 0);

    // #then
    expect(roll).toBeNull();
  });

  it("stays level in landscape with the screen turned a quarter counter-clockwise", () => {
    // #given
    const leftEdgeDown = -90;

    // #when
    const { roll } = attitudeFromOrientation(0, leftEdgeDown, 90);

    // #then
    expect(roll).toBeCloseTo(0);
  });

  it("stays level in the other landscape", () => {
    // #given
    const rightEdgeDown = 90;

    // #when
    const { roll } = attitudeFromOrientation(0, rightEdgeDown, 270);

    // #then
    expect(roll).toBeCloseTo(0);
  });
});
