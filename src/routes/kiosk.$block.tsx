import { createFileRoute, notFound } from "@tanstack/react-router";
import type { ReactElement } from "react";

import { PlantMonitor } from "@/registry/benchcn/blocks/plant-monitor/plant-monitor";
import { PowerBench } from "@/registry/benchcn/blocks/power-bench/power-bench";
import { Printer } from "@/registry/benchcn/blocks/printer/printer";
import { Robot } from "@/registry/benchcn/blocks/robot/robot";
import { SignalAnalyzer } from "@/registry/benchcn/blocks/signal-analyzer/signal-analyzer";
import { ThermalCamera } from "@/registry/benchcn/blocks/thermal-camera/thermal-camera";
import { WeatherStation } from "@/registry/benchcn/blocks/weather-station/weather-station";

const BLOCKS = {
  "plant-monitor": PlantMonitor,
  "power-bench": PowerBench,
  printer: Printer,
  robot: Robot,
  "signal-analyzer": SignalAnalyzer,
  "thermal-camera": ThermalCamera,
  "weather-station": WeatherStation,
} as const;

export const Route = createFileRoute("/kiosk/$block")({
  component: Kiosk,
  loader: ({ params }) => {
    if (!(params.block in BLOCKS)) throw notFound();
    return { block: params.block as keyof typeof BLOCKS };
  },
  head: () => ({ meta: [{ name: "robots", content: "noindex" }] }),
});

/** Full-screen kiosk rendering of a block, for an 800×480 touchscreen on the device itself. */
function Kiosk(): ReactElement {
  const { block } = Route.useLoaderData();
  const Block = BLOCKS[block];
  return (
    <div className="bg-background flex min-h-dvh items-center justify-center">
      <Block layout="kiosk" />
    </div>
  );
}
