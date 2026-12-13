import type { ReactElement } from "react";

import { useMockDevice } from "@/registry/benchcn/hooks/use-mock-device";
import type { WireSample } from "@/registry/benchcn/lib/wire";
import { AttitudeIndicator } from "@/registry/benchcn/ui/attitude-indicator/attitude-indicator";

export function AttitudeIndicatorDemo(): ReactElement {
  const { readings } = useMockDevice({ seed: 7, sampleInterval: 100 });

  return (
    <div className="mx-auto grid w-full max-w-xl grid-cols-2 items-start gap-4 sm:grid-cols-[2fr_1fr]">
      <AttitudeIndicator
        className="col-span-2 sm:col-span-1 sm:row-span-2"
        roll={numberOf(readings.roll)}
        pitch={numberOf(readings.pitch)}
      />
      <AttitudeIndicator title="Inverted" roll={172} pitch={-12} />
      <AttitudeIndicator title="No reading" roll={null} pitch={null} />
    </div>
  );
}

function numberOf(sample: WireSample | undefined): number | null {
  return sample && typeof sample.v === "number" ? sample.v : null;
}
