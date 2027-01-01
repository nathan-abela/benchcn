import { useEffect } from "react";

import {
  type MockDeviceHandle,
  useMockDevice,
  type UseMockDeviceOptions,
} from "@/registry/benchcn/hooks/use-mock-device";

/**
 * A mock device that is already at work when the visitor reaches it. The commands go through the
 * wire like any other, so the controls open showing a real acknowledgement. `commands` must keep
 * its identity between renders.
 */
export function useRunningDevice(
  options: UseMockDeviceOptions,
  commands: Readonly<Record<string, boolean | number>>,
): MockDeviceHandle {
  const device = useMockDevice(options);
  const { command } = device;

  useEffect(() => {
    for (const [id, value] of Object.entries(commands)) command(id, value);
  }, [command, commands]);

  return device;
}
