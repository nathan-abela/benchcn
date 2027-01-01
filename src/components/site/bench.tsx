import { type ReactElement, useMemo, useState } from "react";

import { drawStation } from "@/components/demos/oled-display-demo";
import { useClock } from "@/components/demos/use-clock";
import { useRunningDevice } from "@/components/site/use-running-device";
import { useStripSeries } from "@/registry/benchcn/hooks/use-strip-series";
import { INITIAL_ACTUATOR_STATE } from "@/registry/benchcn/lib/actuator";
import { encodeI2c, type I2cTransaction } from "@/registry/benchcn/lib/decoders/i2c";
import { InstrumentTitle } from "@/registry/benchcn/lib/instrument";
import { createMockDevice, createRandom } from "@/registry/benchcn/lib/mock-device";
import type { WireSample } from "@/registry/benchcn/lib/wire";
import { ActuatorControl } from "@/registry/benchcn/ui/actuator-control/actuator-control";
import { CharacterLcd } from "@/registry/benchcn/ui/character-lcd/character-lcd";
import { LedBar } from "@/registry/benchcn/ui/led-bar/led-bar";
import { LogicAnalyzer, type LogicLane } from "@/registry/benchcn/ui/logic-analyzer/logic-analyzer";
import { OledDisplay } from "@/registry/benchcn/ui/oled-display/oled-display";
import { Scope, type ScopeChannel } from "@/registry/benchcn/ui/oscilloscope/oscilloscope";
import { SevenSegment } from "@/registry/benchcn/ui/seven-segment/seven-segment";
import { StatusLed } from "@/registry/benchcn/ui/status-led/status-led";
import { StripChart } from "@/registry/benchcn/ui/strip-chart/strip-chart";

const BUFFER = 8192;
const SAMPLE_RATE = 1_000_000;
const I2C_SAMPLE_RATE = 1_000_000;

const PUMP_ON = { pump: true } as const;
const SOIL = ["soil"];

const DROP = [0b00100, 0b00100, 0b01010, 0b01010, 0b10001, 0b10001, 0b10001, 0b01110];

function numberOf(sample: WireSample | undefined): number | null {
  return sample && typeof sample.v === "number" ? sample.v : null;
}

function spoken(value: number | null, digits: number): string {
  return value === null ? "--" : value.toFixed(digits);
}

function bme280Burst(rand: () => number): I2cTransaction[] {
  const bytes = Array.from({ length: 8 }, () => Math.floor(rand() * 256));
  return [
    { address: 0x76, read: false, data: [0xf7] },
    { address: 0x76, read: true, data: bytes, repeatedStart: true },
  ];
}

function i2cLanes(seed: number): LogicLane[] {
  const rand = createRandom(seed);
  const trace = encodeI2c(
    [
      ...bme280Burst(rand),
      { address: 0x3c, read: false, data: [0x00, 0xae] },
      { address: 0x48, read: false, data: [0x01, 0xc3, 0x83] },
      ...bme280Burst(rand),
    ],
    { sampleRate: I2C_SAMPLE_RATE, clockHz: 100_000 },
  );
  return [
    { id: "scl", label: "SCL", data: trace.scl, sampleRate: I2C_SAMPLE_RATE },
    { id: "sda", label: "SDA", data: trace.sda, sampleRate: I2C_SAMPLE_RATE },
  ];
}

function BenchScope(): ReactElement {
  const device = useMemo(() => createMockDevice({ seed: 7 }), []);
  const [level, setLevel] = useState(0.2);
  const channels = useMemo<ScopeChannel[]>(() => {
    const spanMs = (BUFFER / SAMPLE_RATE) * 1000;
    const pull = (ch: string) => () =>
      device.waveform(ch, Date.now() - spanMs, BUFFER, SAMPLE_RATE);
    return [
      { id: "ch1", label: "CH1", data: pull("ch1"), sampleRate: SAMPLE_RATE, voltsPerDiv: 0.5 },
      {
        id: "ch2",
        label: "CH2",
        data: pull("ch2"),
        sampleRate: SAMPLE_RATE,
        voltsPerDiv: 1,
        offset: -2.5,
      },
    ];
  }, [device]);

  return (
    <Scope.Root
      channels={channels}
      timebase={0.0002}
      trigger={{ source: "ch1", level }}
      onTriggerLevelChange={setLevel}
      className="bg-card rise-in flex flex-col gap-3 rounded-xl border p-3 [--rise-delay:200ms] md:col-span-2 lg:col-span-7"
    >
      <div className="flex min-h-6 items-center justify-between">
        <InstrumentTitle>Oscilloscope</InstrumentTitle>
        <Scope.Status />
      </div>
      <Scope.Screen className="aspect-[16/7] lg:aspect-auto lg:h-52 lg:grow" />
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <Scope.Readout />
        <Scope.Measurements
          items={["frequency", "peakToPeak", "rms"]}
          className="flex gap-6 sm:grid-cols-none"
        />
      </div>
    </Scope.Root>
  );
}

/** The opening bench: the two signature instruments, the emissive displays and the pump. */
export function Bench(): ReactElement {
  const source = useRunningDevice({ seed: 42, failSafe: { pump: false } }, PUMP_ON);
  const { readings, history, actuators, command, received } = source;
  const soilSeries = useStripSeries(source, SOIL);
  const clock = useClock();
  const lanes = useMemo(() => i2cLanes(1), []);

  const pump = actuators.pump ?? INITIAL_ACTUATOR_STATE;
  const soil = numberOf(readings.soil);
  const temp = numberOf(readings.temp);
  const humidity = numberOf(readings.humidity);
  const battery = numberOf(readings.battery);
  const station = useMemo(
    () => drawStation(clock.time, temp ?? undefined, humidity ?? undefined, history.temp),
    [clock.time, temp, humidity, history.temp],
  );

  return (
    <div data-slot="bench" className="grid gap-3 *:min-w-0 md:grid-cols-2 lg:grid-cols-12">
      <BenchScope />

      <LogicAnalyzer
        lanes={lanes}
        decode={{ protocol: "i2c", sda: "sda", scl: "scl" }}
        title="Logic analyzer"
        defaultWindow="first"
        laneHeight={48}
        className="rise-in [--rise-delay:260ms] md:col-span-2 lg:col-span-5"
      />

      <div className="contents *:min-w-0 xl:col-span-7 xl:grid xl:grid-cols-2 xl:gap-3">
        <div className="bg-card rise-in flex flex-col justify-between gap-5 rounded-xl border p-3 [--rise-delay:320ms] lg:col-span-4 xl:col-span-1">
          <InstrumentTitle>Front panel</InstrumentTitle>
          <SevenSegment
            value={clock.time}
            colon={clock.colon}
            color="amber"
            size={48}
            label="Clock"
            className="self-start"
          />
          <div className="flex flex-wrap items-end gap-4">
            <SevenSegment
              value={temp ?? "--.-"}
              decimals={1}
              digits={3}
              color="red"
              size={28}
              label={`Temperature ${temp} degrees`}
            />
            <SevenSegment
              value={battery ?? "-.--"}
              decimals={2}
              digits={3}
              color="green"
              size={28}
              label={`Battery ${battery} volts`}
            />
          </div>
          <div className="flex items-center gap-3">
            <span className="text-muted-foreground text-xs">Soil</span>
            <LedBar
              label="Soil moisture"
              unit="%"
              value={soil === null ? null : Math.round(soil)}
              segments={16}
              color="green"
              thresholds={{ low: 20, warnBelow: 30 }}
            />
          </div>
          <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
            <StatusLed label="Power" color="green" showLabel />
            <StatusLed
              label="Link"
              color="blue"
              pattern="heartbeat"
              rate={1}
              on={received > 0}
              showLabel
            />
            <StatusLed label="Pump" color="amber" on={pump.confirmed === true} showLabel />
            <StatusLed
              label="Battery"
              color="red"
              pattern="blink"
              rate={2}
              on={battery !== null && battery < 3.5}
              showLabel
            />
          </div>
        </div>

        <div className="bg-card rise-in flex flex-col gap-4 rounded-xl border p-3 [--rise-delay:380ms] lg:col-span-4 xl:col-span-1">
          <InstrumentTitle>Displays</InstrumentTitle>
          <div className="flex flex-1 flex-col items-start justify-around gap-4">
            <OledDisplay
              bitmap={station}
              color="yellow-blue"
              scale={2}
              label={`Temperature ${spoken(temp, 1)} degrees, humidity ${spoken(humidity, 0)} percent`}
            />
            <CharacterLcd
              lines={[
                `PUMP ${pump.confirmed ? "ON " : "OFF"}  ${clock.time}`,
                `\u0002 SOIL ${soil === null ? "--" : soil.toFixed(0)}%`,
              ]}
              customGlyphs={{ "\u0002": DROP }}
              scale={3}
            />
          </div>
        </div>
      </div>

      <ActuatorControl
        label="Water pump"
        {...pump}
        onCommand={(next) => command("pump", next)}
        className="rise-in [--rise-delay:440ms] md:col-span-2 lg:col-span-4 xl:col-span-5"
      >
        <StripChart
          series={soilSeries}
          seconds={60}
          height={52}
          className="mt-auto rounded-none border-x-0 border-b-0 bg-transparent px-0 pb-0 shadow-none"
        />
      </ActuatorControl>
    </div>
  );
}
