import { type PointerEvent, type ReactElement, useEffect, useId, useRef, useState } from "react";

import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { useMockDevice } from "@/registry/benchcn/hooks/use-mock-device";
import { headingError, headingFromYaw } from "@/registry/benchcn/lib/compass";
import { INSTRUMENT_FRAME, InstrumentLabel } from "@/registry/benchcn/lib/instrument";
import { setCommand, type WireSample } from "@/registry/benchcn/lib/wire";
import { Compass, Heading } from "@/registry/benchcn/ui/compass/compass";

import { useDragGlide } from "./use-drag-glide";

/** Radians a second the mock robot turns for each degree it is off target. */
const TURN_GAIN = 0.03;
const TURN_LIMIT = 1.2;

type Grip = { angle: number; heading: number };

export function CompassDemo(): ReactElement {
  const { readings, store, command, send } = useMockDevice({
    seed: 7,
    sampleInterval: 100,
    faultRate: 0,
  });
  const [target, setTarget] = useState(45);
  const [held, setHeld] = useState<number | null>(null);
  const grip = useRef<Grip | null>(null);
  const glide = useDragGlide();
  const sliderLabel = useId();
  const shown = held ?? compassHeading(readings.heading);

  useEffect(() => command("drive", true), [command]);

  // Steer the mock robot to the target, so the marker is the command and the card is the answer.
  useEffect(() => {
    const timer = window.setInterval(() => {
      const heading = compassHeading(store.getSnapshot().readings.heading);
      if (heading === null) return;
      // The mock counts a turn to the left as positive, the same way as the yaw it reports.
      const rate = -headingError(heading, target) * TURN_GAIN;
      send(setCommand("angular", Math.max(-TURN_LIMIT, Math.min(TURN_LIMIT, rate))));
    }, 100);
    return () => window.clearInterval(timer);
  }, [store, send, target]);

  function grab(event: PointerEvent<HTMLDivElement>): void {
    if (event.pointerType === "touch" || event.button !== 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    grip.current = { angle: pointerAngle(event), heading: shown ?? 0 };
    setHeld(grip.current.heading);
    glide.hold();
  }

  function drag(event: PointerEvent<HTMLDivElement>): void {
    const from = grip.current;
    if (!from) return;
    // Pulling the card clockwise brings the headings to its left under the lubber line.
    setHeld(from.heading - (pointerAngle(event) - from.angle));
  }

  function release(): void {
    if (!grip.current) return;
    grip.current = null;
    setHeld(null);
    glide.release();
  }

  return (
    <div className="mx-auto grid w-full max-w-xl grid-cols-2 items-start gap-4 sm:grid-cols-[2fr_1fr]">
      <Heading.Root
        className={cn(INSTRUMENT_FRAME, "col-span-2 sm:col-span-1 sm:row-span-2")}
        heading={shown}
        target={target}
      >
        <InstrumentLabel>Compass</InstrumentLabel>
        <Heading.Card
          className={cn(
            "select-none pointer-fine:cursor-grab pointer-fine:active:cursor-grabbing",
            glide.className,
          )}
          onPointerDown={grab}
          onPointerMove={drag}
          onLostPointerCapture={release}
        />
        <Heading.Readout />
        <span id={sliderLabel} className="sr-only">
          Target heading
        </span>
        <Slider
          aria-labelledby={sliderLabel}
          // The thumb answers to 44 px. A track that tall would take every scroll that starts on it.
          className="my-2.5 touch-manipulation [&_[data-slot=slider-thumb]]:after:-inset-[17px]"
          value={[target]}
          min={0}
          max={355}
          step={5}
          onValueChange={(value) => setTarget(typeof value === "number" ? value : value[0])}
        />
      </Heading.Root>
      <Compass title="Wind vane" heading={225} />
      <Compass title="No reading" heading={null} target={90} />
    </div>
  );
}

/** The mock reports yaw, counterclockwise from east. The compass wants clockwise from north. */
function compassHeading(sample: WireSample | undefined): number | null {
  return sample && typeof sample.v === "number" ? headingFromYaw(sample.v) : null;
}

/** Where the pointer is round the middle of the card, in degrees clockwise from straight up. */
function pointerAngle(event: PointerEvent<HTMLDivElement>): number {
  const box = event.currentTarget.getBoundingClientRect();
  const x = event.clientX - (box.left + box.width / 2);
  const y = event.clientY - (box.top + box.height / 2);
  return (Math.atan2(x, -y) * 180) / Math.PI;
}
