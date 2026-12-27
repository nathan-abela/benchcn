// benchcn.dev · printer
// A 3D printer: an e-stop that kills the job and both heaters, a job that is started on purpose
// and can be paused, heater targets beside what the thermistors read, the part fan, a jog pad
// that the device refuses while it prints, a held extrude and the log. Runs on the mock device
// until you pass a source.
import type { ComponentProps, ReactElement, ReactNode } from "react";

import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";
import { useMockDevice } from "@/registry/benchcn/hooks/use-mock-device";
import { useStripSeries } from "@/registry/benchcn/hooks/use-strip-series";
import {
  type ActuatorState,
  type ActuatorValue,
  INITIAL_ACTUATOR_STATE,
} from "@/registry/benchcn/lib/actuator";
import {
  INSTRUMENT_FRAME,
  InstrumentLabel,
  InstrumentReadback,
  InstrumentReadbacks,
} from "@/registry/benchcn/lib/instrument";
import type { SourceHandle } from "@/registry/benchcn/lib/source-store";
import { roundTo } from "@/registry/benchcn/lib/stepper";
import { setCommand, type WireSample } from "@/registry/benchcn/lib/wire";
import { ActuatorControl } from "@/registry/benchcn/ui/actuator-control/actuator-control";
import { ConnectionStatus } from "@/registry/benchcn/ui/connection-status/connection-status";
import { DPad } from "@/registry/benchcn/ui/d-pad/d-pad";
import { EmergencyStop } from "@/registry/benchcn/ui/emergency-stop/emergency-stop";
import { MomentaryButton } from "@/registry/benchcn/ui/momentary-button/momentary-button";
import { PwmSlider } from "@/registry/benchcn/ui/pwm-slider/pwm-slider";
import { SerialConsole } from "@/registry/benchcn/ui/serial-console/serial-console";
import { SetpointInput } from "@/registry/benchcn/ui/setpoint-input/setpoint-input";
import { StatusLed } from "@/registry/benchcn/ui/status-led/status-led";
import { StripChart } from "@/registry/benchcn/ui/strip-chart/strip-chart";

export type PrinterProps = ComponentProps<"section"> & {
  /** Any source handle. Without one the block runs its own mock device. */
  source?: SourceHandle;
  title?: string;
  /** `kiosk` fills an 800×480 touchscreen with the stop, the job and its start and pause. */
  layout?: "grid" | "kiosk";
  /** Channel ids, if your device names them differently. */
  channels?: Partial<typeof DEFAULT_CHANNELS>;
  /** Heater maximums in °C and axis travel in mm. Match them to the printer. */
  limits?: { hotend?: number; bed?: number; travel?: number; height?: number };
};

const DEFAULT_CHANNELS = {
  estop: "estop",
  /** The job, its pause, and what the printer says it is doing. */
  print: "print",
  pause: "pause",
  state: "print-state",
  progress: "progress",
  /** Heater targets and what the thermistors read. */
  hotend: "hotend",
  bed: "bed",
  hotendTemp: "hotend-temp",
  bedTemp: "bed-temp",
  fan: "fan",
  /** Where the head is told to go, and where it is. */
  jogX: "jog-x",
  jogY: "jog-y",
  jogZ: "jog-z",
  x: "pos-x",
  y: "pos-y",
  z: "pos-z",
  extrude: "extrude",
};

const PHASES: Record<string, string> = {
  idle: "Idle",
  heating: "Heating",
  printing: "Printing",
  paused: "Paused",
  done: "Done",
};

export function Printer({ source, ...props }: PrinterProps): ReactElement {
  return source ? <Panel source={source} {...props} /> : <MockPanel {...props} />;
}

function MockPanel(props: Omit<PrinterProps, "source">): ReactElement {
  const source = useMockDevice({
    seed: 53,
    sampleInterval: 500,
    failSafe: { print: false, extrude: false },
  });
  return <Panel source={source} {...props} />;
}

/**
 * A job owns its heaters, the head and its own end, and changes them without being asked. Once
 * the device has, the page's last request is history and is dropped, so the card reads what the
 * device holds and not a mismatch. A request still on its way, or one that failed, is kept.
 */
export function followDevice<T extends ActuatorValue>(state: ActuatorState<T>): ActuatorState<T> {
  const overridden =
    !state.pending &&
    !state.error &&
    state.commanded !== null &&
    state.confirmed !== null &&
    state.commanded !== state.confirmed;
  return overridden ? { ...state, commanded: state.confirmed } : state;
}

function numberOf(sample: WireSample | undefined): number | null {
  return sample && typeof sample.v === "number" ? sample.v : null;
}

function Panel({
  source,
  title = "3D printer",
  layout = "grid",
  channels: overrides,
  limits,
  className,
  ...props
}: Omit<PrinterProps, "source"> & { source: SourceHandle }): ReactElement {
  const ch = { ...DEFAULT_CHANNELS, ...overrides };
  const { readings, setpoints, actuators, logs, command, send, received } = source;
  const kiosk = layout === "kiosk";
  const estop = actuators[ch.estop] ?? INITIAL_ACTUATOR_STATE;
  const print = followDevice(actuators[ch.print] ?? INITIAL_ACTUATOR_STATE);
  const pause = followDevice(actuators[ch.pause] ?? INITIAL_ACTUATOR_STATE);
  const extrude = actuators[ch.extrude] ?? INITIAL_ACTUATOR_STATE;
  const hotend = followDevice(setpoints[ch.hotend] ?? INITIAL_ACTUATOR_STATE);
  const bed = followDevice(setpoints[ch.bed] ?? INITIAL_ACTUATOR_STATE);
  const fan = setpoints[ch.fan] ?? INITIAL_ACTUATOR_STATE;
  const jogX = followDevice(setpoints[ch.jogX] ?? INITIAL_ACTUATOR_STATE);
  const jogY = followDevice(setpoints[ch.jogY] ?? INITIAL_ACTUATOR_STATE);
  const jogZ = followDevice(setpoints[ch.jogZ] ?? INITIAL_ACTUATOR_STATE);
  const stopped = estop.commanded === true || estop.confirmed === true;
  const printing = print.confirmed === true;
  // The device refuses a jog or an extrude under a job or a stop, so the controls say so first.
  const canMove = !stopped && !printing;
  const travel = limits?.travel ?? 50;
  const state = readings[ch.state]?.v;
  const phase = typeof state === "string" ? state : null;
  const progress = numberOf(readings[ch.progress]);
  const hotendTemp = numberOf(readings[ch.hotendTemp]);
  const bedTemp = numberOf(readings[ch.bedTemp]);
  const height = numberOf(readings[ch.z]);
  const temperatures = useStripSeries(source, [ch.hotendTemp, ch.bedTemp]);

  // Steps add to the last commanded target, not the confirmed one, so a fast hold does not
  // resend the same position while acknowledgements are still on their way. After a job that
  // target is where the job left the head.
  const jog = (id: string, axis: ActuatorState<number>, delta: number) => {
    const from = axis.commanded ?? axis.confirmed ?? 0;
    command(id, roundTo(Math.min(travel, Math.max(-travel, from + delta)), 2));
  };

  const stopControl = (
    <EmergencyStop
      {...estop}
      onCommand={(engaged) => command(ch.estop, engaged)}
      description="Ends the job, heaters off"
    />
  );
  // The bar carries the number for a screen reader, so the large one beside it is for the eye.
  const percent = (
    <span aria-hidden className="text-5xl leading-none font-medium tabular-nums">
      {progress === null ? "--" : Math.floor(progress)}
      <span className="text-muted-foreground ml-1 text-base font-normal">%</span>
    </span>
  );
  const bar = <Progress value={progress} aria-label="Print progress" />;
  const readbacks = (
    <InstrumentReadbacks>
      <InstrumentReadback label="Height">{reading(height, 1, "mm")}</InstrumentReadback>
      <InstrumentReadback label="Hotend">{reading(hotendTemp, 0, "°C")}</InstrumentReadback>
      <InstrumentReadback label="Bed">{reading(bedTemp, 0, "°C")}</InstrumentReadback>
    </InstrumentReadbacks>
  );
  const job = (
    <div
      data-slot="printer-job"
      className={cn(INSTRUMENT_FRAME, "gap-4", kiosk && "flex-1 justify-between")}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-sm font-medium">Job</span>
        <span
          className={cn(
            "text-xs font-medium",
            phase === "heating" || phase === "paused" ? "text-warning" : "text-muted-foreground",
          )}
        >
          {phase === null ? "--" : (PHASES[phase] ?? phase)}
        </span>
      </div>
      {kiosk ? (
        <>
          <div className="flex flex-col gap-3">
            {percent}
            {bar}
          </div>
          {readbacks}
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-4">
            {percent}
            <div className="w-full sm:w-80">{readbacks}</div>
          </div>
          {bar}
        </>
      )}
    </div>
  );
  const printControl = (
    <ActuatorControl
      label="Print"
      description="Heats first"
      {...print}
      onCommand={(next) => command(ch.print, next)}
    />
  );
  const pauseControl = (
    <ActuatorControl
      label="Pause"
      holdMs={0}
      disabled={!printing}
      {...pause}
      onCommand={(next) => command(ch.pause, next)}
    />
  );

  return (
    <section
      data-slot="printer"
      data-layout={layout}
      className={cn(
        "bg-background text-foreground flex flex-col gap-4",
        kiosk && "h-[480px] w-[800px] overflow-hidden p-4",
        className,
      )}
      {...props}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <InstrumentLabel>{title}</InstrumentLabel>
        <div className="text-muted-foreground flex flex-wrap items-center gap-x-4 gap-y-1 text-sm">
          <StatusLed label="Printing" color="green" size="sm" on={phase === "printing"} showLabel />
          <StatusLed
            label="Heaters"
            color="amber"
            size="sm"
            on={(hotend.confirmed ?? 0) > 0 || (bed.confirmed ?? 0) > 0}
            showLabel
          />
          <StatusLed
            label="Stop"
            color="red"
            size="sm"
            pattern="blink"
            on={estop.confirmed === true}
            showLabel
          />
          <ConnectionStatus source={source} />
        </div>
      </header>

      {kiosk ? (
        // 800×480: the stop, the job with both temperatures, and its start and pause. The readout
        // rows are hidden because each card's status word already says Waiting or Confirmed.
        <div className="grid min-h-0 flex-1 grid-cols-3 gap-4 *:min-w-0 [&_[data-slot=actuator-control]_dl]:hidden">
          {stopControl}
          <div className="flex">{job}</div>
          <div className="flex min-h-0 flex-col gap-4 *:flex-1">
            {printControl}
            {pauseControl}
          </div>
        </div>
      ) : (
        // The job is a band across the top, short enough that a phone still shows the stop under
        // it. Then a row to run the job, a row for heat and a row for motion.
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Cell className="sm:col-span-2 lg:col-span-3">{job}</Cell>
          <Cell className="sm:col-span-2 lg:col-span-1">{stopControl}</Cell>
          <Cell>{printControl}</Cell>
          <Cell>{pauseControl}</Cell>
          <Cell>
            <SetpointInput
              label="Hotend"
              unit="°C"
              min={0}
              max={limits?.hotend ?? 280}
              step={5}
              value={hotendTemp}
              {...hotend}
              onCommand={(next) => command(ch.hotend, next)}
            />
          </Cell>
          <Cell>
            <SetpointInput
              label="Bed"
              unit="°C"
              min={0}
              max={limits?.bed ?? 110}
              step={5}
              value={bedTemp}
              {...bed}
              onCommand={(next) => command(ch.bed, next)}
            />
          </Cell>
          <Cell className="sm:col-span-2 lg:col-span-1">
            <PwmSlider
              label="Part fan"
              {...fan}
              onChange={(duty) => send(setCommand(ch.fan, duty))}
              onCommand={(duty) => command(ch.fan, duty)}
            />
          </Cell>
          <Cell>
            <DPad
              label="Jog"
              unit="mm"
              position={{ x: numberOf(readings[ch.x]), y: numberOf(readings[ch.y]) }}
              pending={jogX.pending || jogY.pending}
              error={jogX.error ?? jogY.error}
              disabled={!canMove}
              onJog={(move) => {
                if (move.x !== 0) jog(ch.jogX, jogX, move.x);
                if (move.y !== 0) jog(ch.jogY, jogY, move.y);
              }}
              onHome={() => {
                command(ch.jogX, 0);
                command(ch.jogY, 0);
              }}
            />
          </Cell>
          <Cell>
            <SetpointInput
              label="Z"
              unit="mm"
              min={0}
              max={limits?.height ?? 100}
              step={0.1}
              value={height}
              disabled={!canMove}
              {...jogZ}
              onCommand={(next) => command(ch.jogZ, next)}
            />
          </Cell>
          <Cell className="sm:col-span-2 lg:col-span-1">
            <MomentaryButton
              label="Extrude"
              description="Refused while cold"
              action="Hold to extrude"
              disabled={!canMove}
              {...extrude}
              onCommand={(on) => command(ch.extrude, on)}
            />
          </Cell>
          <Cell className="sm:col-span-2 lg:col-span-3">
            <StripChart
              title="Temperatures"
              series={temperatures}
              seconds={120}
              min={0}
              max={limits?.hotend ?? 280}
              height={160}
            />
          </Cell>
          <Cell className="sm:col-span-2 lg:col-span-3">
            <SerialConsole
              lines={logs.map((log, i) => ({ id: i, text: log.log, level: log.lvl, t: log.t }))}
              height={120}
              status={`${received} msgs`}
            />
          </Cell>
        </div>
      )}
    </section>
  );
}

function reading(value: number | null, decimals: number, unit: string): string {
  return value === null ? "--" : `${value.toFixed(decimals)} ${unit}`;
}

/** A grid cell whose cards fill the row's height. */
function Cell({ className, children }: { className?: string; children: ReactNode }): ReactElement {
  return <div className={cn("flex *:min-w-0 *:flex-1", className)}>{children}</div>;
}
