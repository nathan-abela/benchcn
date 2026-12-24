import { type ReactElement, useCallback, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import type { ColorMapName } from "@/registry/benchcn/lib/color-maps";
import { FOCUSABLE_DISABLED } from "@/registry/benchcn/lib/instrument";
import { createMockDevice } from "@/registry/benchcn/lib/mock-device";
import type { FrequencyScale } from "@/registry/benchcn/lib/spectrum-math";
import {
  Spectrogram,
  type SpectrogramOrientation,
} from "@/registry/benchcn/ui/spectrogram/spectrogram";

import { CycleLabel } from "./cycle-label";

const SAMPLE_RATE = 50_000;
const MIN_FFT_SIZE = 256;
const MAX_FFT_SIZE = 8192;

const SIGNALS = [
  { id: "ch5", label: "Sweep" },
  { id: "ch2", label: "Square" },
  { id: "ch1", label: "Sine" },
];

const COLOR_MAP_LABELS: Record<ColorMapName, string> = {
  inferno: "Inferno",
  viridis: "Viridis",
};
const AXIS_LABELS = ["Linear axis", "Log axis"];
const ORIENTATION_LABELS = ["Time down", "Time across"];
const RUN_LABELS = ["Stop", "Run"];

export function SpectrogramDemo(): ReactElement {
  const device = useMemo(() => createMockDevice({ seed: 7 }), []);
  const [signal, setSignal] = useState(SIGNALS[0]);
  const [fftSize, setFftSize] = useState(2048);
  const [frequencyScale, setFrequencyScale] = useState<FrequencyScale>("linear");
  const [colorMap, setColorMap] = useState<ColorMapName>("inferno");
  const [orientation, setOrientation] = useState<SpectrogramOrientation>("vertical");
  const [running, setRunning] = useState(true);

  // The mock waveforms are mathematically clean. Its noise channel gives them the floor a real
  // input has.
  const data = useCallback(() => {
    const t0 = Date.now() - (fftSize / SAMPLE_RATE) * 1000;
    const samples = device.waveform(signal.id, t0, fftSize, SAMPLE_RATE);
    const noise = device.waveform("ch4", t0, fftSize, SAMPLE_RATE);
    for (let i = 0; i < samples.length; i += 1) samples[i] += noise[i];
    return samples;
  }, [device, signal, fftSize]);

  return (
    <Spectrogram
      data={data}
      sampleRate={SAMPLE_RATE}
      fftSize={fftSize}
      frequencyScale={frequencyScale}
      minFrequency={frequencyScale === "log" ? 200 : 0}
      maxFrequency={20_000}
      reference={10}
      range={80}
      colorMap={colorMap}
      orientation={orientation}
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
            <span className="text-muted-foreground text-xs leading-none">FFT size</span>
            <span className="text-sm leading-none font-medium tabular-nums">{fftSize}</span>
          </div>
          <div className="flex items-center gap-1">
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Shorter FFT"
              disabled={fftSize <= MIN_FFT_SIZE}
              focusableWhenDisabled
              className={FOCUSABLE_DISABLED}
              onClick={() => setFftSize((n) => Math.max(MIN_FFT_SIZE, n / 2))}
            >
              −
            </Button>
            <Button
              variant="outline"
              size="icon-sm"
              aria-label="Longer FFT"
              disabled={fftSize >= MAX_FFT_SIZE}
              focusableWhenDisabled
              className={FOCUSABLE_DISABLED}
              onClick={() => setFftSize((n) => Math.min(MAX_FFT_SIZE, n * 2))}
            >
              +
            </Button>
          </div>
        </div>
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
          onClick={() => setColorMap((map) => (map === "inferno" ? "viridis" : "inferno"))}
        >
          <CycleLabel
            options={Object.values(COLOR_MAP_LABELS)}
            value={COLOR_MAP_LABELS[colorMap]}
          />
        </Button>
        <Button
          variant="outline"
          size="sm"
          onClick={() => setOrientation((way) => (way === "vertical" ? "horizontal" : "vertical"))}
        >
          <CycleLabel
            options={ORIENTATION_LABELS}
            value={orientation === "vertical" ? "Time down" : "Time across"}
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
    </Spectrogram>
  );
}
