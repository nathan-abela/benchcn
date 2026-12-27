import { describe, expect, it } from "vitest";

import { type ActuatorState, INITIAL_ACTUATOR_STATE } from "@/registry/benchcn/lib/actuator";

import { followDevice } from "./printer";

const asked: ActuatorState = { ...INITIAL_ACTUATOR_STATE, commanded: true, confirmed: true };

describe("followDevice", () => {
  it("should drop a request the device has since overridden", () => {
    // The job was started from the page and has finished on its own
    const finished = { ...asked, confirmed: false };

    expect(followDevice(finished).commanded).toBe(false);
  });

  it("should keep a request that is still on its way", () => {
    const sending = { ...asked, confirmed: false, pending: true };

    expect(followDevice(sending).commanded).toBe(true);
  });

  it("should keep a request the device refused, with its reason", () => {
    const refused = { ...asked, confirmed: false, error: "e-stop engaged" };

    expect(followDevice(refused)).toBe(refused);
  });

  it("should leave a channel alone that was never commanded", () => {
    const untouched: ActuatorState<number> = { ...INITIAL_ACTUATOR_STATE, confirmed: 210 };

    expect(followDevice(untouched).commanded).toBeNull();
  });
});
