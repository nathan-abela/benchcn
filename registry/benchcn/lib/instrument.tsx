// benchcn.dev · instrument
// Shared chrome for bench instruments: the bezel, engraved labels, numeric readouts, the key press
// and the status badge the controls share, plus the reduced-motion query every instrument respects.
import {
  type ComponentProps,
  type ReactElement,
  type ReactNode,
  useSyncExternalStore,
} from "react";

import { cn } from "@/lib/utils";

export const INSTRUMENT_FRAME =
  "bg-card text-card-foreground flex flex-col gap-3 rounded-xl border p-3 shadow-[inset_0_1px_0_0_rgb(255_255_255/0.05),0_1px_2px_rgb(0_0_0/0.25)]";

export function InstrumentFrame({ className, ...props }: ComponentProps<"div">): ReactElement {
  return <div data-slot="instrument" className={cn(INSTRUMENT_FRAME, className)} {...props} />;
}

export function InstrumentLabel({ className, ...props }: ComponentProps<"span">): ReactElement {
  return (
    <span
      data-slot="instrument-label"
      className={cn("text-muted-foreground text-xs leading-none", className)}
      {...props}
    />
  );
}

/** The name of an instrument, at the top of its frame. */
export function InstrumentTitle({ className, ...props }: ComponentProps<"span">): ReactElement {
  return (
    <span
      data-slot="instrument-title"
      className={cn("text-sm font-medium", className)}
      {...props}
    />
  );
}

/**
 * A key that sinks when pressed. Travel and shadow share one 60 ms transition, so the cap and its
 * shadow never part company mid-press. `data-pressed` covers what `:active` cannot see: a key
 * held from the keyboard, or a hold the component tracks itself.
 */
export const INSTRUMENT_KEY = [
  "shadow-[inset_0_1px_0_0_rgb(255_255_255/0.06),0_1px_2px_0_rgb(0_0_0/0.2)]",
  "transition-[translate,box-shadow,background-color,border-color,color] duration-[60ms] ease-out motion-reduce:transition-none",
  "not-aria-disabled:active:translate-y-px not-aria-disabled:active:shadow-[inset_0_1px_3px_0_rgb(0_0_0/0.35)]",
  "data-pressed:translate-y-px data-pressed:shadow-[inset_0_1px_3px_0_rgb(0_0_0/0.35)]",
].join(" ");

/**
 * For a button given `focusableWhenDisabled`, so one that disables itself under the keyboard keeps
 * the focus. Such a button carries `data-disabled` and not the `disabled` attribute the shadcn
 * button dims.
 */
export const FOCUSABLE_DISABLED = "data-disabled:pointer-events-none data-disabled:opacity-50";

/**
 * Grows the area a small control answers to by 10 px each way on a touch screen, which takes a
 * 24 px button to 44 px without changing how it looks. Neighbours need 20 px between them. The
 * inset counts from inside the button's 1 px border.
 */
export const TOUCH_TARGET =
  "relative pointer-coarse:after:absolute pointer-coarse:after:-inset-[11px]";

/** Where a command stands, in the words the controls already use for it. */
export type InstrumentStatusTone =
  | "unknown"
  | "idle"
  | "pending"
  | "streaming"
  | "confirmed"
  | "mismatch"
  | "error";

const STATUS_DOT: Record<InstrumentStatusTone, string> = {
  unknown: "bg-muted-foreground/40",
  idle: "bg-muted-foreground/60",
  pending: "bg-warning motion-safe:animate-pulse",
  streaming: "bg-primary",
  confirmed: "bg-success motion-safe:animate-[benchcn-confirm_350ms_ease-out]",
  mismatch: "bg-warning",
  error: "bg-destructive",
};

export type InstrumentStatusProps = Omit<ComponentProps<"span">, "children"> & {
  tone: InstrumentStatusTone;
  /** The status word beside the dot. */
  children: ReactNode;
  /** Names the control in the announcement, so "Confirmed" says what was confirmed. */
  label: ReactNode;
  /** Announce this state. Defaults to outcomes only, so states that pass in a moment stay quiet. */
  announce?: boolean;
  /** `assertive` interrupts the screen reader, for a stop. */
  live?: "polite" | "assertive";
};

/**
 * The dot and word every control shows for where its command stands. As tall as a title line, so
 * the two share a centre line when a description sits under the title.
 */
export function InstrumentStatus({
  tone,
  label,
  announce,
  live = "polite",
  className,
  children,
  ...props
}: InstrumentStatusProps): ReactElement {
  const spoken = announce ?? (tone === "confirmed" || tone === "mismatch" || tone === "error");
  return (
    <span
      data-slot="instrument-status"
      className={cn("inline-flex min-h-5 shrink-0 items-center gap-1.5 text-xs", className)}
      {...props}
    >
      <span aria-hidden className={cn("size-1.5 rounded-full", STATUS_DOT[tone])} />
      {/* One accessible copy at a time: the word itself, or the named announcement below. */}
      <span aria-hidden={spoken || undefined}>{children}</span>
      <span className="sr-only" aria-live={live} aria-atomic>
        {spoken ? (
          <>
            {label}: {children}
          </>
        ) : null}
      </span>
    </span>
  );
}

/**
 * The readbacks under a control: three across, or label and value rows where the card is too
 * narrow for columns, so the last one never sits alone under the other two. A value too long to
 * share its row moves under the label whole, so a reading never splits from its unit.
 */
export function InstrumentReadbacks({ className, ...props }: ComponentProps<"dl">): ReactElement {
  return (
    <div className="@container">
      <dl
        className={cn(
          "grid grid-cols-3 gap-x-4 gap-y-3 text-sm font-medium tabular-nums @max-[240px]:grid-cols-1 @max-[240px]:gap-y-2",
          className,
        )}
        {...props}
      />
    </div>
  );
}

export type InstrumentReadbackProps = ComponentProps<"dd"> & { label: ReactNode };

export function InstrumentReadback({ label, ...props }: InstrumentReadbackProps): ReactElement {
  return (
    <div className="flex flex-col gap-1 @max-[240px]:flex-row @max-[240px]:flex-wrap @max-[240px]:items-baseline @max-[240px]:justify-end @max-[240px]:gap-x-3">
      <dt className="@max-[240px]:mr-auto">
        <InstrumentLabel>{label}</InstrumentLabel>
      </dt>
      <dd {...props} />
    </div>
  );
}

export type ReadoutProps = ComponentProps<"div"> & {
  label: ReactNode;
  value: ReactNode;
  unit?: ReactNode;
};

export function Readout({ label, value, unit, className, ...props }: ReadoutProps): ReactElement {
  return (
    <div data-slot="readout" className={cn("flex min-w-0 flex-col gap-1", className)} {...props}>
      <InstrumentLabel>{label}</InstrumentLabel>
      <span className="text-sm leading-none font-medium tabular-nums">
        {value}
        {unit ? <span className="text-muted-foreground ml-1 text-xs">{unit}</span> : null}
      </span>
    </div>
  );
}

/** Colour of channel `n` (1-based): the benchcn channel token, falling back to the shadcn chart token. */
export function channelToken(n: number): string {
  const i = ((n - 1) % 5) + 1;
  return `var(--channel-${i}, var(--chart-${i}))`;
}

/** Resolves `var(--x)` and `var(--x, fallback)` against computed styles so canvas code can use it. */
export function resolveCssColor(styles: CSSStyleDeclaration, color: string): string {
  const match = /^var\((--[\w-]+)(?:\s*,\s*(.+))?\)$/.exec(color.trim());
  if (!match) return color;
  const value = styles.getPropertyValue(match[1]).trim();
  if (value) return value;
  return match[2] ? resolveCssColor(styles, match[2]) : color;
}

const REDUCED_MOTION = "(prefers-reduced-motion: reduce)";

export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    (onChange) => {
      const query = window.matchMedia(REDUCED_MOTION);
      query.addEventListener("change", onChange);
      return () => query.removeEventListener("change", onChange);
    },
    () => window.matchMedia(REDUCED_MOTION).matches,
    () => false,
  );
}
