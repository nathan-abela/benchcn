import { type ReactElement, useMemo } from "react";

import { LogicAnalyzerDemo } from "@/components/demos/logic-analyzer-demo";
import { OscilloscopeDemo } from "@/components/demos/oscilloscope-demo";
import { cn } from "@/lib/utils";
import { INSTRUMENT_FRAME, InstrumentLabel } from "@/registry/benchcn/lib/instrument";
import { createMockDevice } from "@/registry/benchcn/lib/mock-device";
import {
  Spectrum,
  type SpectrumChannel,
} from "@/registry/benchcn/ui/spectrum-analyzer/spectrum-analyzer";

const FFT_SIZE = 4096;
const SAMPLE_RATE = 50_000;
/** Reaches half the sample rate from the 1 kHz square wave, so all of its harmonics count. */
const HARMONICS = 25;

/** The three signal instruments: a waveform in time, the same waveform in frequency, and a bus. */
export function SignalsBench(): ReactElement {
  const device = useMemo(() => createMockDevice({ seed: 7 }), []);

  const channels = useMemo<SpectrumChannel[]>(() => {
    const spanMs = (FFT_SIZE / SAMPLE_RATE) * 1000;
    // The scope's two channels, each over the mock's noise channel so the traces have the floor
    // a real input has. The noise is seeded by its start time: the skew gives each its own.
    const pull = (id: string, skewMs: number) => () => {
      const t0 = Date.now() - spanMs;
      const samples = device.waveform(id, t0, FFT_SIZE, SAMPLE_RATE);
      const noise = device.waveform("ch4", t0 + skewMs, FFT_SIZE, SAMPLE_RATE);
      for (let i = 0; i < samples.length; i += 1) samples[i] += noise[i];
      return samples;
    };
    return [
      { id: "ch1", label: "CH1", data: pull("ch1", 0), sampleRate: SAMPLE_RATE },
      { id: "ch2", label: "CH2", data: pull("ch2", 1), sampleRate: SAMPLE_RATE },
    ];
  }, [device]);

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <div className="min-w-0 self-start">
        <OscilloscopeDemo />
      </div>
      <div className="flex min-w-0 flex-col gap-4">
        {/* The screen takes the height left over, so the column ends where the scope does. */}
        <Spectrum.Root
          channels={channels}
          fftSize={FFT_SIZE}
          averages={8}
          reference={10}
          source="ch2"
          marker="manual"
          harmonics={HARMONICS}
          className={cn(INSTRUMENT_FRAME, "flex-1")}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <InstrumentLabel>Spectrum analyzer</InstrumentLabel>
            <div className="flex items-center gap-3">
              <Spectrum.Status />
              <Spectrum.Zoom />
            </div>
          </div>
          {/* The canvas is out of flow: its own pixel height would otherwise size the screen. */}
          <Spectrum.Screen className="aspect-auto min-h-48 flex-1 lg:min-h-32 [&>canvas]:absolute [&>canvas]:inset-0" />
          <Spectrum.Measurements items={["frequency", "level", "thd"]} className="sm:grid-cols-3" />
          <Spectrum.Marker className="sm:grid-cols-3" />
        </Spectrum.Root>
        <LogicAnalyzerDemo />
      </div>
    </div>
  );
}
