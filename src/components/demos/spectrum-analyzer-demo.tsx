import { type ReactElement, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { FOCUSABLE_DISABLED } from "@/registry/benchcn/lib/instrument";
import { createMockDevice } from "@/registry/benchcn/lib/mock-device";
import type { FrequencyScale, WindowFunction } from "@/registry/benchcn/lib/spectrum-math";
import {
  SpectrumAnalyzer,
  type SpectrumAnalyzerProps,
  type SpectrumChannel,
} from "@/registry/benchcn/ui/spectrum-analyzer/spectrum-analyzer";

import { CycleLabel } from "./cycle-label";

const FFT_SIZE = 4096;
const SAMPLE_RATE = 50_000;
const MAX_AVERAGES = 64;
/** Reaches half the sample rate from 1 kHz, so the upper harmonics of the square wave count as
 * distortion and not as noise. */
const HARMONICS = 25;

const SIGNALS = [
  { id: "ch2", label: "Square" },
  { id: "ch1", label: "Sine" },
  { id: "ch3", label: "Triangle" },
];

const NEXT_WINDOW: Partial<Record<WindowFunction, WindowFunction>> = {
  hann: "blackman-harris",
  "blackman-harris": "flat-top",
  "flat-top": "hann",
};
const WINDOW_LABELS: Partial<Record<WindowFunction, string>> = {
  hann: "Hann window",
  "blackman-harris": "Blackman-Harris window",
  "flat-top": "Flat top window",
};

const AXIS_LABELS = ["Linear axis", "Log axis"];
const RUN_LABELS = ["Stop", "Run"];

type Marker = NonNullable<SpectrumAnalyzerProps["marker"]>;

const NEXT_MARKER: Record<Marker, Marker> = { manual: "peak", peak: "off", off: "manual" };
const MARKER_LABELS: Record<Marker, string> = {
  peak: "Peak marker",
  manual: "Manual marker",
  off: "Marker off",
};

export function SpectrumAnalyzerDemo(): ReactElement {
  const device = useMemo(() => createMockDevice({ seed: 7 }), []);
  const [signal, setSignal] = useState(SIGNALS[0]);
  const [windowFunction, setWindowFunction] = useState<WindowFunction>("hann");
  const [averages, setAverages] = useState(8);
  const [frequencyScale, setFrequencyScale] = useState<FrequencyScale>("linear");
  const [marker, setMarker] = useState<Marker>("manual");
  const [maxHold, setMaxHold] = useState(false);
  const [running, setRunning] = useState(true);

  const channels = useMemo<SpectrumChannel[]>(() => {
    const spanMs = (FFT_SIZE / SAMPLE_RATE) * 1000;
    return [
      {
        id: signal.id,
        label: signal.label,
        sampleRate: SAMPLE_RATE,
        // The mock waveforms are mathematically clean. Its noise channel gives them the floor a
        // real input has.
        data: () => {
          const t0 = Date.now() - spanMs;
          const samples = device.waveform(signal.id, t0, FFT_SIZE, SAMPLE_RATE);
          const noise = device.waveform("ch4", t0, FFT_SIZE, SAMPLE_RATE);
          for (let i = 0; i < samples.length; i += 1) samples[i] += noise[i];
          return samples;
        },
      },
    ];
  }, [device, signal]);

  return (
    <SpectrumAnalyzer
      channels={channels}
      fftSize={FFT_SIZE}
      window={windowFunction}
      averages={averages}
      maxHold={maxHold}
      frequencyScale={frequencyScale}
      reference={10}
      marker={marker}
      peaks={5}
      harmonics={HARMONICS}
      running={running}
    >
      <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border-t pt-3">
        <div className="flex items-center gap-1">
          {SIGNALS.map((option) => (
            <Button
              key={option.id}
              variant={option.id === signal.id ? "secondary" : "ghost"}
              size="sm"
              aria-pressed={option.id === signal.id}
              onClick={() => setSignal(option)}
            >
              {option.label}
            </Button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <div className="flex flex-col gap-1">
            <span className="text-muted-foreground text-xs leading-none">Averages</span>
            <span className="text-sm leading-none font-medium tabular-nums">{averages}</span>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Fewer averages"
              disabled={averages <= 1}
              focusableWhenDisabled
              className={FOCUSABLE_DISABLED}
              onClick={() => setAverages((n) => Math.max(1, n / 2))}
            >
              −
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="More averages"
              disabled={averages >= MAX_AVERAGES}
              focusableWhenDisabled
              className={FOCUSABLE_DISABLED}
              onClick={() => setAverages((n) => Math.min(MAX_AVERAGES, n * 2))}
            >
              +
            </Button>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setWindowFunction((current) => NEXT_WINDOW[current] ?? "hann")}
        >
          <CycleLabel
            options={Object.values(WINDOW_LABELS)}
            value={WINDOW_LABELS[windowFunction] ?? ""}
          />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setFrequencyScale((scale) => (scale === "linear" ? "log" : "linear"))}
        >
          <CycleLabel
            options={AXIS_LABELS}
            value={frequencyScale === "linear" ? "Linear axis" : "Log axis"}
          />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setMarker((current) => NEXT_MARKER[current])}
        >
          <CycleLabel options={Object.values(MARKER_LABELS)} value={MARKER_LABELS[marker]} />
        </Button>
        <Button
          variant={maxHold ? "secondary" : "outline"}
          size="sm"
          aria-pressed={maxHold}
          onClick={() => setMaxHold((hold) => !hold)}
        >
          Max hold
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
    </SpectrumAnalyzer>
  );
}
