import { type ReactElement, useEffect, useMemo } from "react";

import { createCanBus } from "@/registry/benchcn/lib/can";
import { createMockDevice } from "@/registry/benchcn/lib/mock-device";
import { CanMonitor } from "@/registry/benchcn/ui/can-monitor/can-monitor";

const NAMES = {
  0x0c1: "Wheel speed",
  0x1a0: "Motor",
  0x2f1: "Battery",
  0x3d0: "Switches",
  0x5b2: "Door",
  0x701: "Heartbeat",
  0x18ff50e5: "Charger",
};

/** A tab in the background runs its timers late. This is the most traffic it then catches up on. */
const CATCH_UP_MS = 1000;

export function CanMonitorDemo(): ReactElement {
  const device = useMemo(() => createMockDevice({ seed: 7 }), []);
  const bus = useMemo(() => createCanBus(), []);

  useEffect(() => {
    let last = Date.now();
    const timer = window.setInterval(() => {
      const now = Date.now();
      for (const frame of device.canFrames(Math.max(last, now - CATCH_UP_MS), now)) bus.push(frame);
      last = now;
    }, 50);
    return () => window.clearInterval(timer);
  }, [device, bus]);

  return <CanMonitor bus={bus} names={NAMES} />;
}
