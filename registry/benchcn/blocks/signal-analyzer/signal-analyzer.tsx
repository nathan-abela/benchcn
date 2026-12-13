// benchcn.dev · signal-analyzer
// One input seen three ways: the waveform on a triggered scope, its spectrum, and a waterfall of
// where that spectrum has been. All three read the same samples, and one Run and Stop holds them
// on the same moment. Runs on the mock device until you pass a source.
import {
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  useCallback,
  useMemo,
  useState,
} from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useRingBuffer } from "@/registry/benchcn/hooks/use-ring-buffer";
import { INSTRUMENT_FRAME, InstrumentLabel } from "@/registry/benchcn/lib/instrument";
import { createMockDevice } from "@/registry/benchcn/lib/mock-device";
import type { SourceHandle } from "@/registry/benchcn/lib/source-store";
import { nearestPowerOfTwo } from "@/registry/benchcn/lib/spectrum-math";
import { formatSi } from "@/registry/benchcn/lib/units";
import { Scope, type ScopeChannel } from "@/registry/benchcn/ui/oscilloscope/oscilloscope";
import { Waterfall } from "@/registry/benchcn/ui/spectrogram/spectrogram";
import {
  Spectrum,
  type SpectrumChannel,
} from "@/registry/benchcn/ui/spectrum-analyzer/spectrum-analyzer";

export type SignalAnalyzerProps = ComponentProps<"section"> & {
  /**
   * Any source handle whose device sends `block` messages for the channel. Without one the block
   * runs its own mock device.
   */
  source?: SourceHandle;
  title?: string;
  /** `kiosk` fills an 800×480 touchscreen with the three screens and no readouts. */
  layout?: "grid" | "kiosk";
  /** Channel ids, if your device names them differently. */
  channels?: Partial<typeof DEFAULT_CHANNELS>;
  /** Seconds per division on the scope. */
  timebase?: number;
  voltsPerDiv?: number;
  /** FFT length of the spectrum and the waterfall, in samples. */
  fftSize?: number;
  /** High end of the spectrum and the waterfall in hertz, up to half the sample rate. */
  maxFrequency?: number;
  /** Level at the top of the spectrum and of the colour map, in decibels. */
  reference?: number;
};

const DEFAULT_CHANNELS = {
  /** The waveform. On the mock it is a sine that sweeps between 2 kHz and 10 kHz. */
  signal: "ch5",
};

const MOCK_SAMPLE_RATE = 200_000;
const MOCK_NOISE_CHANNEL = "ch4";
/** Screens of samples the scope is handed, so a trigger has room before and after it. */
const SCOPE_SCREENS = 3;
const SCOPE_DIVISIONS = 10;
/** The canvas is out of flow, or its own pixel height would size a screen that fills its cell. */
const FILL_SCREEN = "aspect-auto min-h-0 flex-1 [&>canvas]:absolute [&>canvas]:inset-0";

type Pull = (count: number) => ArrayLike<number>;

type PanelProps = Omit<SignalAnalyzerProps, "source" | "channels"> & {
  /** The newest `count` samples, newest last. */
  pull: Pull;
  sampleRate: number;
};

export function SignalAnalyzer({ source, ...props }: SignalAnalyzerProps): ReactElement {
  return source ? <SourcePanel source={source} {...props} /> : <MockPanel {...props} />;
}

function MockPanel({ channels, ...props }: Omit<SignalAnalyzerProps, "source">): ReactElement {
  const [device] = useState(() => createMockDevice({ seed: 7 }));
  const channel = channels?.signal ?? DEFAULT_CHANNELS.signal;
  // The mock waveforms are mathematically clean. Its noise channel gives them the floor a real
  // input has.
  const pull = useCallback(
    (count: number) => {
      const t0 = Date.now() - (count / MOCK_SAMPLE_RATE) * 1000;
      const samples = device.waveform(channel, t0, count, MOCK_SAMPLE_RATE);
      const noise = device.waveform(MOCK_NOISE_CHANNEL, t0, count, MOCK_SAMPLE_RATE);
      for (let i = 0; i < samples.length; i += 1) samples[i] += noise[i];
      return samples;
    },
    [device, channel],
  );
  return <Panel pull={pull} sampleRate={MOCK_SAMPLE_RATE} {...props} />;
}

function SourcePanel({
  source,
  channels,
  ...props
}: SignalAnalyzerProps & { source: SourceHandle }): ReactElement {
  const channel = channels?.signal ?? DEFAULT_CHANNELS.signal;
  const { buffer, sampleRate } = useRingBuffer(source.store, channel);
  const pull = useCallback((count: number) => buffer.tail(count).values, [buffer]);
  return <Panel pull={pull} sampleRate={sampleRate} {...props} />;
}

function Panel({
  pull,
  sampleRate,
  title = "Signal analyzer",
  layout = "grid",
  timebase = 0.0001,
  voltsPerDiv = 0.5,
  fftSize = 4096,
  maxFrequency = 20_000,
  reference = 0,
  className,
  ...props
}: PanelProps): ReactElement {
  const kiosk = layout === "kiosk";
  const [running, setRunning] = useState(true);
  const [triggerLevel, setTriggerLevel] = useState(0);
  // A source that has not sent a block yet has no rate. The screens wait instead of dividing by it.
  const rate = sampleRate > 0 ? sampleRate : 1;
  const size = nearestPowerOfTwo(fftSize);

  const signal = useMemo<SpectrumChannel>(() => {
    const count = Math.max(size, Math.ceil(timebase * SCOPE_DIVISIONS * rate * SCOPE_SCREENS));
    return { id: "signal", label: "Signal", data: () => pull(count), sampleRate: rate };
  }, [pull, rate, size, timebase]);
  const scopeChannels = useMemo<ScopeChannel[]>(
    () => [{ ...signal, voltsPerDiv }],
    [signal, voltsPerDiv],
  );
  const spectrumChannels = useMemo(() => [signal], [signal]);

  const card = kiosk ? "min-h-0" : INSTRUMENT_FRAME;
  // Given room, the screens grow wider and not taller, so the three stay on one page.
  const screen = kiosk ? FILL_SCREEN : "@4xl:aspect-[3/2]";
  const strip = kiosk ? FILL_SCREEN : "@xl:aspect-[3/1] @4xl:aspect-[4/1]";

  return (
    <section
      data-slot="signal-analyzer"
      data-layout={layout}
      className={cn(
        // The columns follow the width the block is given, not the width of the window.
        "bg-background text-foreground @container flex flex-col gap-4",
        kiosk && "h-[480px] w-[800px] overflow-hidden p-4",
        className,
      )}
      {...props}
    >
      <header className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <InstrumentLabel>{title}</InstrumentLabel>
        <div className="flex items-center gap-3">
          <span className="text-muted-foreground text-xs tabular-nums">
            {sampleRate > 0 ? formatSi(sampleRate, "Sa/s") : "--"}
          </span>
          <Button
            variant={running ? "outline" : "default"}
            size="sm"
            onClick={() => setRunning((r) => !r)}
          >
            {running ? "Stop" : "Run"}
          </Button>
        </div>
      </header>

      <div
        className={cn(
          "grid gap-4 *:min-w-0",
          kiosk ? "min-h-0 flex-1 grid-cols-2 grid-rows-[3fr_2fr]" : "@xl:grid-cols-2",
        )}
      >
        <Scope.Root
          channels={scopeChannels}
          timebase={timebase}
          trigger={{ source: signal.id, level: triggerLevel }}
          running={running}
          onTriggerLevelChange={setTriggerLevel}
          className={card}
        >
          {kiosk ? null : (
            <Heading label="Waveform">
              <Scope.Status />
            </Heading>
          )}
          <Scope.Screen className={screen} />
          {kiosk ? null : (
            <>
              <Scope.Readout />
              <Scope.Measurements
                items={["frequency", "peakToPeak", "rms"]}
                className="sm:grid-cols-3"
              />
            </>
          )}
        </Scope.Root>

        <Spectrum.Root
          channels={spectrumChannels}
          fftSize={size}
          averages={2}
          maxFrequency={maxFrequency}
          reference={reference}
          marker="peak"
          // A kiosk screen stays put under a finger.
          zoomable={!kiosk}
          running={running}
          className={card}
        >
          {kiosk ? null : (
            <Heading label="Spectrum">
              <Spectrum.Status />
            </Heading>
          )}
          <Spectrum.Screen className={screen} />
          {kiosk ? null : (
            <>
              <Spectrum.Readout />
              <Spectrum.Measurements
                items={["frequency", "level", "noiseFloor"]}
                className="sm:grid-cols-3"
              />
            </>
          )}
        </Spectrum.Root>

        <Waterfall.Root
          data={signal.data}
          sampleRate={rate}
          fftSize={size}
          maxFrequency={maxFrequency}
          reference={reference}
          orientation="horizontal"
          running={running}
          className={cn(card, kiosk ? "col-span-2" : "@xl:col-span-2")}
        >
          {kiosk ? null : (
            <Heading label="Waterfall">
              <Waterfall.Status />
            </Heading>
          )}
          <Waterfall.Screen className={strip} />
          {kiosk ? null : (
            <>
              <Waterfall.Legend />
              <Waterfall.Cursor />
            </>
          )}
        </Waterfall.Root>
      </div>
    </section>
  );
}

function Heading({ label, children }: { label: string; children: ReactNode }): ReactElement {
  return (
    <div className="flex items-center justify-between gap-2">
      <InstrumentLabel>{label}</InstrumentLabel>
      {children}
    </div>
  );
}
