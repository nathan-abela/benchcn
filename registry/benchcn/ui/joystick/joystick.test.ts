import { describe, expect, it } from "vitest";

import { applyDeadzone, clampToCircle, keysToVector, relativeVector } from "./joystick";

describe("clampToCircle", () => {
  it("should keep a diagonal no faster than straight ahead", () => {
    const v = clampToCircle({ x: 1, y: 1 });

    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
  });
});

describe("applyDeadzone", () => {
  it("should ignore stick drift inside the deadzone", () => {
    expect(applyDeadzone({ x: 0.05, y: -0.08 }, 0.12)).toEqual({ x: 0, y: 0 });
  });

  it("should rescale so full travel still reaches 1", () => {
    const v = applyDeadzone({ x: 0, y: 1 }, 0.12);

    expect(v).toEqual({ x: 0, y: 1 });
  });
});

describe("keysToVector", () => {
  it("should drive forward and turn with W and D together, clamped to the circle", () => {
    const v = keysToVector(["w", "d"]);

    expect([v.x.toFixed(3), v.y.toFixed(3)]).toEqual(["0.707", "0.707"]);
  });

  it("should cancel opposite keys instead of adding them", () => {
    expect(keysToVector(["ArrowUp", "ArrowDown"])).toEqual({ x: 0, y: 0 });
  });

  it("should accept capital letters from Shift or Caps Lock", () => {
    expect(keysToVector(["S"])).toEqual({ x: 0, y: -1 });
  });
});

describe("relativeVector", () => {
  const origin = { x: 200, y: 300 };

  it("should read zero where the finger landed, wherever that is on the pad", () => {
    expect(relativeVector(origin, origin, 67)).toEqual({ x: 0, y: 0 });
  });

  it("should drive forward when the finger moves up the screen", () => {
    const v = relativeVector(origin, { x: 200, y: 233 }, 67);

    expect(v).toEqual({ x: 0, y: 1 });
  });

  it("should give half deflection for half the travel", () => {
    const v = relativeVector(origin, { x: 233.5, y: 300 }, 67);

    expect(v.x).toBeCloseTo(0.5);
  });

  it("should stay on the unit circle when the finger leaves the pad", () => {
    const v = relativeVector(origin, { x: 500, y: 0 }, 67);

    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
  });

  it("should read zero for a pad with no size yet", () => {
    expect(relativeVector(origin, { x: 260, y: 300 }, 0)).toEqual({ x: 0, y: 0 });
  });
});
