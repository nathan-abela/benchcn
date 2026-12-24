import { useEffect, useRef, useState } from "react";

const SETTLE_MS = 250;
// The instruments mark what glides with `transition-transform`.
const STUCK = "[&_.transition-transform]:duration-0";
const SETTLING = "[&_.transition-transform]:duration-250 [&_.transition-transform]:ease-out-strong";

export type DragGlide = {
  className: string | undefined;
  hold: () => void;
  release: () => void;
};

/**
 * The instruments glide for 100 ms between readings. That bridges a feed of ten readings a second,
 * and makes a picture that is dragged trail the pointer. Held, or `stuck` to a feed fast enough
 * to need no bridge, the picture moves at once. Let go, it eases back to the feed and then the
 * glide takes over again.
 */
export function useDragGlide(stuck = false): DragGlide {
  const [phase, setPhase] = useState<"feed" | "held" | "settling">("feed");
  const timer = useRef(0);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  return {
    className: phase === "held" || stuck ? STUCK : phase === "settling" ? SETTLING : undefined,
    hold() {
      window.clearTimeout(timer.current);
      setPhase("held");
    },
    release() {
      setPhase("settling");
      timer.current = window.setTimeout(() => setPhase("feed"), SETTLE_MS);
    },
  };
}
