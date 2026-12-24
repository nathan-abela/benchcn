import { type ReactElement, useCallback, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ColorMapName } from "@/registry/benchcn/lib/color-maps";
import { INSTRUMENT_FRAME, InstrumentLabel } from "@/registry/benchcn/lib/instrument";
import { createMockDevice } from "@/registry/benchcn/lib/mock-device";
import { Thermal } from "@/registry/benchcn/ui/thermal-grid/thermal-grid";

import { CycleLabel } from "./cycle-label";

// Three quarters of the width makes the square screen as tall as the 4:3 one, so nothing under
// the screen moves when the sensor changes.
const SENSORS = [
  { name: "MLX90640", rows: 24, columns: 32, screen: "" },
  { name: "AMG8833", rows: 8, columns: 8, screen: "mx-auto w-3/4" },
];

const COLOR_MAP_LABELS: Record<ColorMapName, string> = {
  inferno: "Inferno",
  viridis: "Viridis",
};
const RUN_LABELS = ["Stop", "Run"];

export function ThermalGridDemo(): ReactElement {
  const device = useMemo(() => createMockDevice({ seed: 7 }), []);
  const [sensor, setSensor] = useState(SENSORS[0]);
  const [smooth, setSmooth] = useState(false);
  const [colorMap, setColorMap] = useState<ColorMapName>("inferno");
  const [running, setRunning] = useState(true);

  const data = useCallback(
    () => device.thermalFrame(Date.now(), sensor.rows, sensor.columns),
    [device, sensor],
  );

  return (
    <Thermal.Root
      data={data}
      rows={sensor.rows}
      columns={sensor.columns}
      smooth={smooth}
      colorMap={colorMap}
      running={running}
      className={INSTRUMENT_FRAME}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <InstrumentLabel>
          {sensor.name}, {sensor.columns} × {sensor.rows}
        </InstrumentLabel>
        <Thermal.Status />
      </div>
      <Thermal.Screen className={sensor.screen} />
      <Thermal.Legend />
      <Thermal.Readout />
      <Thermal.Cursor />
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t pt-3">
        <div className="flex items-center gap-1">
          {SENSORS.map((option) => (
            <Button
              key={option.name}
              variant={option === sensor ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={option === sensor}
              onClick={() => setSensor(option)}
            >
              {option.name}
            </Button>
          ))}
        </div>
        <Button
          variant={smooth ? "secondary" : "outline"}
          size="sm"
          aria-pressed={smooth}
          onClick={() => setSmooth((on) => !on)}
        >
          Smooth
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setColorMap((map) => (map === "inferno" ? "viridis" : "inferno"))}
        >
          <CycleLabel
            options={Object.values(COLOR_MAP_LABELS)}
            value={COLOR_MAP_LABELS[colorMap]}
          />
        </Button>
        <Button
          variant={running ? "outline" : "default"}
          size="sm"
          className="ml-auto"
          onClick={() => setRunning((r) => !r)}
        >
          <CycleLabel options={RUN_LABELS} value={running ? "Stop" : "Run"} />
        </Button>
      </div>
    </Thermal.Root>
  );
}
