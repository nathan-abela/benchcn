import { Link } from "@tanstack/react-router";
import { motion, useReducedMotion } from "motion/react";
import { lazy, type ReactElement, Suspense, useState } from "react";

import { Placeholder, type PlaceholderHeights } from "@/components/site/placeholder";
import { useRunningDevice } from "@/components/site/use-running-device";
import { cn } from "@/lib/utils";
import { PowerBench } from "@/registry/benchcn/blocks/power-bench/power-bench";

// The default scenario is imported statically: a lazy component in the first render suspends the
// prerender, and the late streamed chunk lands after </html>. The rest load on first selection.
const PlantMonitor = lazy(() =>
  import("@/registry/benchcn/blocks/plant-monitor/plant-monitor").then((m) => ({
    default: m.PlantMonitor,
  })),
);
const Robot = lazy(() =>
  import("@/registry/benchcn/blocks/robot/robot").then((m) => ({ default: m.Robot })),
);
const WeatherStation = lazy(() =>
  import("@/registry/benchcn/blocks/weather-station/weather-station").then((m) => ({
    default: m.WeatherStation,
  })),
);
const SignalAnalyzer = lazy(() =>
  import("@/registry/benchcn/blocks/signal-analyzer/signal-analyzer").then((m) => ({
    default: m.SignalAnalyzer,
  })),
);
const ThermalCamera = lazy(() =>
  import("@/registry/benchcn/blocks/thermal-camera/thermal-camera").then((m) => ({
    default: m.ThermalCamera,
  })),
);
const PinoutHeaderDemo = lazy(() =>
  import("@/components/demos/pinout-header-demo").then((m) => ({ default: m.PinoutHeaderDemo })),
);
const BitfieldDiagramDemo = lazy(() =>
  import("@/components/demos/bitfield-diagram-demo").then((m) => ({
    default: m.BitfieldDiagramDemo,
  })),
);
const TimingDiagramDemo = lazy(() =>
  import("@/components/demos/timing-diagram-demo").then((m) => ({ default: m.TimingDiagramDemo })),
);

/** `installs` are the docs pages of the registry items a scenario is made of: one block, or the
 * components of a scenario that is not a block. */
const SCENARIOS = [
  {
    id: "power",
    label: "Power bench",
    blurb: "Confirmed setpoints, CV and CC, a meter at the load and the log.",
    installs: ["blocks/power-bench"],
  },
  {
    id: "plant",
    label: "Plant monitor",
    blurb: "Soil, climate, a pump and its acknowledgements.",
    installs: ["blocks/plant-monitor"],
  },
  {
    id: "weather",
    label: "Weather station",
    blurb: "Climate tiles, dew point and pressure trend.",
    installs: ["blocks/weather-station"],
  },
  {
    id: "signals",
    label: "Signal analyzer",
    blurb: "One input on a scope, its spectrum and a waterfall.",
    installs: ["blocks/signal-analyzer"],
  },
  {
    id: "thermal",
    label: "Thermal camera",
    blurb: "A thermal array as a picture, a hot spot alarm and a trend.",
    installs: ["blocks/thermal-camera"],
  },
  {
    id: "robot",
    label: "Robot",
    blurb: "An e-stop that wins, a joystick, odometry and a watchdog.",
    installs: ["blocks/robot"],
  },
  {
    id: "datasheet",
    label: "Datasheet",
    blurb: "Pinout, register map and timing figures.",
    installs: [
      "components/pinout-header",
      "components/bitfield-diagram",
      "components/timing-diagram",
    ],
  },
] as const;

type ScenarioId = (typeof SCENARIOS)[number]["id"];

const PLACEHOLDERS: Record<ScenarioId, PlaceholderHeights> = {
  power: { base: 1732, sm: 1430, md: 1186, lg: 1130, xl: 924 },
  plant: { base: 1111, sm: 839, lg: 574 },
  weather: { base: 901, sm: 928, md: 483 },
  signals: { base: 1229, sm: 759, md: 819, lg: 869, xl: 1019 },
  thermal: { base: 849, sm: 1025, md: 1109, lg: 580, xl: 695 },
  robot: { base: 2336, sm: 1485, md: 1541, lg: 1192, xl: 1277 },
  datasheet: { base: 2365, sm: 2089, lg: 1469 },
};

// Against the mock load, which swings between 4 and 20 ohms, this pair moves the supply in and out
// of current limit, so the trend, the mode and the log all have something to show.
const SUPPLY_ON = { "psu-v": 12, "psu-i": 1.5, "psu-out": true } as const;

function RunningPowerBench(): ReactElement {
  const source = useRunningDevice(
    { seed: 31, sampleInterval: 500, failSafe: { "psu-out": false } },
    SUPPLY_ON,
  );
  return <PowerBench source={source} />;
}

export function ScenarioTabs(): ReactElement {
  const [active, setActive] = useState<ScenarioId>("power");
  const reduced = useReducedMotion();
  const scenario = SCENARIOS.find((s) => s.id === active) ?? SCENARIOS[0];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        {/* The list is the stacking context, not each tab, so the pill slides under every label
            whichever way it travels. */}
        <div role="tablist" aria-label="Scenarios" className="isolate flex flex-wrap gap-1">
          {SCENARIOS.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={active === s.id}
              onClick={() => setActive(s.id)}
              className={cn(
                "press focus-visible:ring-ring/50 relative rounded-full px-3 py-1.5 text-sm outline-none focus-visible:ring-[3px]",
                active === s.id
                  ? "text-primary-foreground"
                  : "text-muted-foreground hover:text-foreground hover:bg-accent",
              )}
            >
              {active === s.id ? (
                <motion.span
                  layoutId="scenario-pill"
                  aria-hidden
                  className="bg-primary absolute inset-0 -z-10 rounded-full"
                  transition={
                    reduced ? { duration: 0 } : { type: "spring", duration: 0.35, bounce: 0 }
                  }
                />
              ) : null}
              {s.label}
            </button>
          ))}
        </div>
        <div className="text-muted-foreground flex flex-col gap-1 text-sm xl:items-end">
          <p>{scenario.blurb}</p>
          <p className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[13px]">
            {scenario.installs.map((page) => (
              <Link
                key={page}
                to="/docs/$"
                params={{ _splat: page }}
                className="text-foreground underline underline-offset-4"
              >
                {page.slice(page.indexOf("/") + 1)}
              </Link>
            ))}
          </p>
        </div>
      </div>
      <div role="tabpanel" className="min-h-72">
        <Suspense fallback={<Placeholder heights={PLACEHOLDERS[active]} />}>
          <div key={active} className="rise-in">
            {active === "power" ? <RunningPowerBench key="power" /> : null}
            {active === "plant" ? <PlantMonitor key="plant" /> : null}
            {active === "weather" ? <WeatherStation key="weather" /> : null}
            {active === "signals" ? <SignalAnalyzer key="signals" /> : null}
            {active === "thermal" ? <ThermalCamera key="thermal" /> : null}
            {active === "robot" ? <Robot key="robot" /> : null}
            {active === "datasheet" ? (
              <div className="grid gap-4 *:min-w-0 lg:grid-cols-2">
                <div className="lg:col-span-2">
                  <PinoutHeaderDemo />
                </div>
                <BitfieldDiagramDemo />
                <TimingDiagramDemo />
              </div>
            ) : null}
          </div>
        </Suspense>
      </div>
    </div>
  );
}
