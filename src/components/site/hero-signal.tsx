import { type ReactElement, useCallback, useRef } from "react";

import { type CanvasFrame, useCanvas } from "@/registry/benchcn/hooks/use-canvas";

const PITCH = 12;
const WAVELENGTH = 460;
const BAND = 46;
/** Pixels a second. Slow enough to notice only when looking at it. */
const DRIFT = 14;
/** Half the width kept empty for the headline, and how far past it the dots take to come up. */
const CLEAR = 370;
const RISE = 220;

/** A sine drawn on a dot matrix, the way an LCD would, on either side of the headline. */
export function HeroSignal(): ReactElement {
  const ref = useRef<HTMLCanvasElement>(null);

  const draw = useCallback(({ ctx, width, height, time }: CanvasFrame) => {
    ctx.clearRect(0, 0, width, height);
    ctx.fillStyle = getComputedStyle(ctx.canvas).color;
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const phase = still ? 0 : (time / 1000) * DRIFT;
    const middle = height / 2;
    const swing = height / 2 - BAND;

    for (let x = PITCH / 2; x < width; x += PITCH) {
      const aside = (Math.abs(x - width / 2) - CLEAR) / RISE;
      if (aside <= 0) continue;
      const fade = 0.6 * Math.min(1, aside);
      const trace = middle - swing * Math.sin(((x + phase) / WAVELENGTH) * Math.PI * 2);
      for (let y = PITCH / 2; y < height; y += PITCH) {
        const near = 1 - Math.abs(y - trace) / BAND;
        if (near <= 0) continue;
        ctx.globalAlpha = fade * near;
        ctx.beginPath();
        ctx.arc(x, y, 1 + 2.6 * near, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.globalAlpha = 1;
  }, []);

  useCanvas(ref, { draw, fps: 30 });

  return (
    <canvas
      ref={ref}
      aria-hidden
      className="text-muted-foreground pointer-events-none absolute inset-x-0 top-0 -z-10 hidden h-72 w-full md:block"
    />
  );
}
