import { describe, expect, it } from "vitest";

import { attitudeFromOrientation } from "./device-attitude";

describe("attitudeFromOrientation", () => {
  it("reads no roll with the screen upright, the specification's beta of 90", () => {
    const beta = 90;

    const { roll } = attitudeFromOrientation(beta, 0, 0);

    expect(roll).toBeCloseTo(0);
  });

  it("reads no pitch with the screen upright", () => {
    const beta = 90;

    const { pitch } = attitudeFromOrientation(beta, 0, 0);

    expect(pitch).toBeCloseTo(0);
  });

  it("reads a right roll with the top of the screen to the right, the specification's gamma of 90", () => {
    const gamma = 90;

    const { roll } = attitudeFromOrientation(0, gamma, 0);

    expect(roll).toBeCloseTo(90);
  });

  it("reads a left roll with the top of the screen to the left", () => {
    const gamma = -90;

    const { roll } = attitudeFromOrientation(0, gamma, 0);

    expect(roll).toBeCloseTo(-90);
  });

  it("reads the angle an upright screen is turned clockwise", () => {
    const turnedThirtyDegrees = { beta: 120, gamma: -90 };

    const { roll } = attitudeFromOrientation(
      turnedThirtyDegrees.beta,
      turnedThirtyDegrees.gamma,
      0,
    );

    expect(roll).toBeCloseTo(30);
  });

  it("looks down when the top of the screen leans away", () => {
    const beta = 60;

    const { pitch } = attitudeFromOrientation(beta, 0, 0);

    expect(pitch).toBeCloseTo(-30);
  });

  it("looks up when the top of the screen leans towards the reader", () => {
    const beta = 120;

    const { pitch } = attitudeFromOrientation(beta, 0, 0);

    expect(pitch).toBeCloseTo(30);
  });

  it("looks straight down lying flat with the screen up", () => {
    const beta = 0;

    const { pitch } = attitudeFromOrientation(beta, 0, 0);

    expect(pitch).toBeCloseTo(-90);
  });

  it("gives no roll lying flat, where the screen has no up", () => {
    const beta = 2;

    const { roll } = attitudeFromOrientation(beta, 1, 0);

    expect(roll).toBeNull();
  });

  it("gives no roll lying face down", () => {
    const beta = -180;

    const { roll } = attitudeFromOrientation(beta, 0, 0);

    expect(roll).toBeNull();
  });

  it("stays level in landscape with the screen turned a quarter counter-clockwise", () => {
    const leftEdgeDown = -90;

    const { roll } = attitudeFromOrientation(0, leftEdgeDown, 90);

    expect(roll).toBeCloseTo(0);
  });

  it("stays level in the other landscape", () => {
    const rightEdgeDown = 90;

    const { roll } = attitudeFromOrientation(0, rightEdgeDown, 270);

    expect(roll).toBeCloseTo(0);
  });
});
