import { Link } from "@tanstack/react-router";
import { type ReactElement, type ReactNode, useMemo } from "react";

import { drawStation } from "@/components/demos/oled-display-demo";
import { useClock } from "@/components/demos/use-clock";
import { useRunningDevice } from "@/components/site/use-running-device";
import { cn } from "@/lib/utils";
import { raspberryPi40Pin } from "@/registry/benchcn/boards";
import { type ActuatorState, INITIAL_ACTUATOR_STATE } from "@/registry/benchcn/lib/actuator";
import { headingFromYaw } from "@/registry/benchcn/lib/compass";
import { encodeI2c } from "@/registry/benchcn/lib/decoders/i2c";
import { createMockDevice, type MockDevice } from "@/registry/benchcn/lib/mock-device";
import type { WireSample } from "@/registry/benchcn/lib/wire";
import { Attitude } from "@/registry/benchcn/ui/attitude-indicator/attitude-indicator";
import { BatteryIndicator } from "@/registry/benchcn/ui/battery-indicator/battery-indicator";
import { CharacterLcd } from "@/registry/benchcn/ui/character-lcd/character-lcd";
import { Heading } from "@/registry/benchcn/ui/compass/compass";
import { DPad } from "@/registry/benchcn/ui/d-pad/d-pad";
import { EmergencyStop } from "@/registry/benchcn/ui/emergency-stop/emergency-stop";
import { Joystick } from "@/registry/benchcn/ui/joystick/joystick";
import { LedBar } from "@/registry/benchcn/ui/led-bar/led-bar";
import { LedMatrix } from "@/registry/benchcn/ui/led-matrix/led-matrix";
import { LogicAnalyzer, type LogicLane } from "@/registry/benchcn/ui/logic-analyzer/logic-analyzer";
import { OledDisplay } from "@/registry/benchcn/ui/oled-display/oled-display";
import { Scope, type ScopeChannel } from "@/registry/benchcn/ui/oscilloscope/oscilloscope";
import { PinoutHeader } from "@/registry/benchcn/ui/pinout-header/pinout-header";
import { RotaryEncoder } from "@/registry/benchcn/ui/rotary-encoder/rotary-encoder";
import { SevenSegment } from "@/registry/benchcn/ui/seven-segment/seven-segment";
import {
  Spectrum,
  type SpectrumChannel,
} from "@/registry/benchcn/ui/spectrum-analyzer/spectrum-analyzer";
import { Thermal } from "@/registry/benchcn/ui/thermal-grid/thermal-grid";
import { TimingDiagram } from "@/registry/benchcn/ui/timing-diagram/timing-diagram";
import { registry } from "@/registry/registry";

const RUNNING = { drive: true, angular: 0.25, "psu-v": 12 } as const;
const SCOPE_RATE = 1_000_000;
const AUDIO_RATE = 50_000;
const FFT_SIZE = 2048;
const I2C_RATE = 1_000_000;
const TRAVEL = 50;
const THERMAL_ROWS = 24;
const THERMAL_COLUMNS = 32;

const SPI_BYTE = [
  { name: "CS", wave: "10.........1" },
  { name: "SCLK", wave: "0.pppppppp0." },
  { name: "MOSI", wave: "x.22222222x.", data: ["7", "6", "5", "4", "3", "2", "1", "0"] },
  { name: "MISO", wave: "x.33333333x.", data: ["7", "6", "5", "4", "3", "2", "1", "0"] },
];

/** Keeps the working part of a component and drops its card, title row, readbacks and scrollbar. */
const BARE =
  "w-full border-0 bg-transparent p-0 shadow-none [&>*:not(:nth-child(2))]:hidden [&_fieldset]:hidden [&_p]:hidden [&_.overflow-x-auto]:overflow-visible";

const TITLES = new Map(registry.map((item) => [item.name, item.title]));

function numberOf(sample: WireSample | undefined): number | null {
  return sample && typeof sample.v === "number" ? sample.v : null;
}

/** The mock waveforms are mathematically clean. Its noise channel gives them a real input's floor. */
function noisy(device: MockDevice, channel: string): () => Float32Array {
  return () => {
    const start = Date.now() - (FFT_SIZE / AUDIO_RATE) * 1000;
    const samples = device.waveform(channel, start, FFT_SIZE, AUDIO_RATE);
    const noise = device.waveform("ch4", start, FFT_SIZE, AUDIO_RATE);
    for (let i = 0; i < samples.length; i += 1) samples[i] += noise[i];
    return samples;
  };
}

/**
 * One part on the wall. Where the part only shows something, the whole tile is the link. Where it
 * can be operated, the tile stays out of the way and only the name is.
 */
function Part({
  name,
  wide = false,
  control = false,
  className,
  children,
}: {
  name: string;
  wide?: boolean;
  control?: boolean;
  className?: string;
  children: ReactNode;
}): ReactElement {
  return (
    <li
      className={cn(
        "bg-muted dark:bg-muted/50 relative flex min-w-0 flex-col rounded-xl transition-colors duration-150",
        "has-[a:focus-visible]:ring-ring/50 has-[a:focus-visible]:ring-[3px] [@media(hover:hover)]:has-[a:hover]:bg-[color-mix(in_oklch,var(--muted),var(--foreground)_5%)]",
        wide && "col-span-2",
      )}
    >
      <div
        inert={!control}
        className={cn("flex h-44 items-center justify-center overflow-hidden p-3 pb-0", className)}
      >
        {children}
      </div>
      <Link
        to="/docs/$"
        params={{ _splat: `components/${name}` }}
        className={cn(
          "p-3 text-sm font-medium outline-none",
          !control && "after:absolute after:inset-0",
        )}
      >
        {TITLES.get(name)}
      </Link>
    </li>
  );
}

function i2cLanes(): LogicLane[] {
  const trace = encodeI2c(
    [
      { address: 0x76, read: false, data: [0xf7] },
      { address: 0x76, read: true, data: [0x52, 0x1c], repeatedStart: true },
    ],
    { sampleRate: I2C_RATE, clockHz: 100_000 },
  );
  return [
    { id: "scl", label: "SCL", data: trace.scl, sampleRate: I2C_RATE },
    { id: "sda", label: "SDA", data: trace.sda, sampleRate: I2C_RATE },
  ];
}

/** The parts themselves, live against one mock device, in place of a list that describes them. */
export function PartsWall(): ReactElement {
  const signals = useMemo(() => createMockDevice({ seed: 11 }), []);
  const { readings, history, actuators, setpoints, command } = useRunningDevice(
    { seed: 21, sampleInterval: 200, faultRate: 0 },
    RUNNING,
  );
  const clock = useClock();
  const lanes = useMemo(() => i2cLanes(), []);

  const scope = useMemo<ScopeChannel[]>(() => {
    const pull = (ch: string) => () =>
      signals.waveform(ch, Date.now() - (8192 / SCOPE_RATE) * 1000, 8192, SCOPE_RATE);
    return [
      {
        id: "ch3",
        label: "CH3",
        data: pull("ch3"),
        sampleRate: SCOPE_RATE,
        voltsPerDiv: 0.2,
        color: "var(--channel-2)",
      },
    ];
  }, [signals]);
  const spectrum = useMemo<SpectrumChannel[]>(
    () => [{ id: "ch2", label: "Square", sampleRate: AUDIO_RATE, data: noisy(signals, "ch2") }],
    [signals],
  );
  const heat = useMemo(
    () => () => signals.thermalFrame(Date.now(), THERMAL_ROWS, THERMAL_COLUMNS),
    [signals],
  );

  const temp = numberOf(readings.temp);
  const humidity = numberOf(readings.humidity);
  const volts = numberOf(readings.battery);
  const charge = volts === null ? null : ((volts - 3) / 1.2) * 100;
  const yaw = numberOf(readings.heading);
  const station = useMemo(
    () => drawStation(clock.time, temp ?? undefined, humidity ?? undefined, history.temp),
    [clock.time, temp, humidity, history.temp],
  );

  const x = setpoints["jog-x"] ?? INITIAL_ACTUATOR_STATE;
  const y = setpoints["jog-y"] ?? INITIAL_ACTUATOR_STATE;
  const jog = (id: string, axis: ActuatorState<number>, delta: number): void => {
    const from = axis.commanded ?? axis.confirmed ?? 0;
    command(id, Math.min(TRAVEL, Math.max(-TRAVEL, from + delta)));
  };

  return (
    <ul className="grid grid-flow-row-dense grid-cols-2 gap-2 md:grid-cols-4 xl:grid-cols-6">
      <Part name="oscilloscope" wide>
        <Scope.Root
          channels={scope}
          timebase={0.0005}
          trigger={{ source: "ch3", level: 0 }}
          className="size-full"
        >
          <Scope.Screen className="aspect-auto h-full" />
        </Scope.Root>
      </Part>
      <Part name="compass">
        <Heading.Root heading={yaw === null ? null : headingFromYaw(yaw)} className="w-40">
          <Heading.Card className="[&>svg]:border-0 [&>svg]:bg-transparent" />
        </Heading.Root>
      </Part>
      <Part name="emergency-stop" control>
        <EmergencyStop
          className={BARE}
          {...(actuators.estop ?? INITIAL_ACTUATOR_STATE)}
          onCommand={(engaged) => command("estop", engaged)}
        />
      </Part>
      <Part name="seven-segment">
        <SevenSegment
          value={clock.time}
          colon={clock.colon}
          color="red"
          size={44}
          label="Clock"
          className="lg:scale-120"
        />
      </Part>
      <Part name="rotary-encoder" control>
        <RotaryEncoder
          className={cn(BARE, "scale-90 md:scale-100")}
          label="Voltage"
          unit="V"
          min={0}
          max={30}
          step={0.5}
          precision={1}
          {...(setpoints["psu-v"] ?? INITIAL_ACTUATOR_STATE)}
          onCommand={(next) => command("psu-v", next)}
        />
      </Part>

      <Part name="attitude-indicator">
        <Attitude.Root
          roll={numberOf(readings.roll)}
          pitch={numberOf(readings.pitch)}
          className="w-40"
        >
          <Attitude.Horizon className="[&>svg]:border-0 [&>svg]:bg-transparent" />
        </Attitude.Root>
      </Part>
      <Part name="character-lcd" wide>
        <CharacterLcd
          lines={[
            `TEMP ${temp === null ? "--.-" : temp.toFixed(1)}\u00b0C`,
            `HUMIDITY ${humidity === null ? "--" : humidity.toFixed(0)}%`,
          ]}
          color="green"
          scale={4}
        />
      </Part>
      <Part name="joystick" control>
        <Joystick
          className={cn(
            BARE,
            "[&_button]:bg-muted [&_button>span:last-child]:bg-primary [&_button]:size-36 [&_button>span:last-child]:border-transparent",
          )}
          onChange={() => {}}
          gamepad={false}
        />
      </Part>
      <Part name="thermal-grid">
        <Thermal.Root
          data={heat}
          rows={THERMAL_ROWS}
          columns={THERMAL_COLUMNS}
          smooth
          className="w-full"
        >
          <Thermal.Screen />
        </Thermal.Root>
      </Part>
      <Part name="led-matrix">
        <LedMatrix
          text={temp === null ? "--°C" : `${temp.toFixed(0)}°C`}
          cols={26}
          color="amber"
          size={6}
          scroll={false}
          label="Temperature"
        />
      </Part>

      <Part name="spectrum-analyzer" wide>
        <Spectrum.Root
          channels={spectrum}
          fftSize={FFT_SIZE}
          averages={8}
          reference={10}
          marker="off"
          className="size-full"
        >
          <Spectrum.Screen className="aspect-auto h-full" />
        </Spectrum.Root>
      </Part>
      <Part name="d-pad" control>
        <DPad
          className={cn(BARE, "scale-90")}
          label="Stage"
          onJog={(move) => {
            if (move.x !== 0) jog("jog-x", x, move.x);
            if (move.y !== 0) jog("jog-y", y, move.y);
          }}
          onHome={() => {
            command("jog-x", 0);
            command("jog-y", 0);
          }}
        />
      </Part>
      <Part name="oled-display">
        <OledDisplay bitmap={station} color="yellow-blue" scale={1} label="Weather station" />
      </Part>
      <Part name="pinout-header" wide className="justify-start mask-r-from-85% pr-0">
        <PinoutHeader
          board={raspberryPi40Pin}
          orientation="horizontal"
          functions={false}
          className={BARE}
        />
      </Part>

      <Part name="logic-analyzer" wide>
        <LogicAnalyzer
          lanes={lanes}
          decode={{ protocol: "i2c", sda: "sda", scl: "scl" }}
          defaultWindow="first"
          laneHeight={44}
          list={false}
          className={BARE}
        />
      </Part>
      <Part name="battery-indicator">
        <div className="flex flex-col gap-2.5 text-xl">
          <BatteryIndicator label="Charging" value={100} charging />
          <BatteryIndicator label="Battery" value={charge} />
          <BatteryIndicator label="Low battery" value={17} />
          <BatteryIndicator label="Critical battery" value={6} />
        </div>
      </Part>
      <Part name="led-bar">
        <LedBar
          label="Temperature"
          unit="°C"
          value={temp}
          max={40}
          segments={12}
          color="green"
          thresholds={{ warnAbove: 28, high: 34 }}
          orientation="vertical"
        />
      </Part>
      <Part name="timing-diagram" wide>
        <TimingDiagram
          title="SPI byte"
          hscale={22}
          signals={SPI_BYTE}
          className={cn(BARE, "[&_svg]:max-h-40 [&_svg]:w-full")}
        />
      </Part>
    </ul>
  );
}
