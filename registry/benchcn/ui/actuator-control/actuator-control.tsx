// benchcn.dev · actuator-control
// A press-and-hold control for relays, pumps and motor enables that never pretends: it shows
// what was commanded next to what the device confirmed, with latency, timeout and fail-safe.
import {
  type ComponentProps,
  type KeyboardEvent,
  type PointerEvent,
  type ReactElement,
  type ReactNode,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";

import { cn } from "@/lib/utils";
import {
  INSTRUMENT_FRAME,
  INSTRUMENT_KEY,
  InstrumentReadback,
  InstrumentReadbacks,
  InstrumentStatus,
} from "@/registry/benchcn/lib/instrument";

export type ActuatorStatus = "unknown" | "idle" | "pending" | "confirmed" | "mismatch" | "error";

export type ActuatorControlProps = Omit<ComponentProps<"div">, "onChange"> & {
  label: ReactNode;
  description?: ReactNode;
  /** What the user last asked for. */
  commanded: boolean | null;
  /** What the device last confirmed. `null` means unknown. */
  confirmed: boolean | null;
  pending?: boolean;
  error?: string | null;
  /** Round trip of the last acknowledgement, in milliseconds. */
  latency?: number | null;
  /** Time of the last change. Accepted so a tracked state can be spread in, not rendered. */
  updatedAt?: number;
  onCommand: (next: boolean) => void;
  /** How long the button must be held before the command is sent. 0 makes it a plain tap. */
  holdMs?: number;
  disabled?: boolean;
  labels?: { on?: string; off?: string };
};

export function actuatorStatus(
  props: Pick<ActuatorControlProps, "commanded" | "confirmed" | "pending" | "error">,
): ActuatorStatus {
  if (props.pending) return "pending";
  if (props.error) return "error";
  if (props.confirmed === null) return "unknown";
  if (props.commanded !== null && props.commanded !== props.confirmed) return "mismatch";
  if (props.commanded === null) return "idle";
  return "confirmed";
}

const STATUS_TEXT: Record<ActuatorStatus, string> = {
  unknown: "Unknown",
  idle: "Idle",
  pending: "Waiting",
  confirmed: "Confirmed",
  mismatch: "Mismatch",
  error: "Error",
};

type HoldOptions = {
  holdMs: number;
  disabled: boolean;
  onComplete: () => void;
};

function useHold({ holdMs, disabled, onComplete }: HoldOptions) {
  const [holding, setHolding] = useState(false);
  const timer = useRef<number | null>(null);
  const completeRef = useRef(onComplete);

  useEffect(() => {
    completeRef.current = onComplete;
  }, [onComplete]);

  const cancel = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
    setHolding(false);
  }, []);

  const begin = useCallback(() => {
    if (disabled || timer.current !== null) return;
    if (holdMs <= 0) {
      completeRef.current();
      return;
    }
    setHolding(true);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      setHolding(false);
      completeRef.current();
    }, holdMs);
  }, [disabled, holdMs]);

  useEffect(() => cancel, [cancel]);

  return { holding, begin, cancel };
}

export function ActuatorControl({
  label,
  description,
  commanded,
  confirmed,
  pending = false,
  error = null,
  latency = null,
  updatedAt: _updatedAt,
  onCommand,
  holdMs = 600,
  disabled = false,
  labels,
  className,
  children,
  ...props
}: ActuatorControlProps): ReactElement {
  const status = actuatorStatus({ commanded, confirmed, pending, error });
  const next = !(commanded ?? confirmed ?? false);
  const onLabel = labels?.on ?? "On";
  const offLabel = labels?.off ?? "Off";
  const locked = disabled || pending;

  const { holding, begin, cancel } = useHold({
    holdMs,
    disabled: locked,
    onComplete: () => onCommand(next),
  });

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key !== " " && event.key !== "Enter") return;
    event.preventDefault();
    if (!event.repeat) begin();
  };
  const onKeyUp = (event: KeyboardEvent<HTMLButtonElement>) => {
    if (event.key === " " || event.key === "Enter") cancel();
  };
  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0) return;
    // A touch stays captured by whatever it landed on, which hides the finger sliding off.
    // Released, it leaves the button the way a mouse does and the hold is let go.
    const target = event.target as Element;
    if (target.hasPointerCapture(event.pointerId)) target.releasePointerCapture(event.pointerId);
    begin();
  };

  const target = (next ? onLabel : offLabel).toLowerCase();
  const action = pending
    ? "Waiting for device"
    : holdMs > 0
      ? `Hold to turn ${target}`
      : `Turn ${target}`;

  // The fill stays full until the device answers, so a sent but unconfirmed command still shows.
  const filled = holding || pending;

  return (
    <div
      data-slot="actuator-control"
      data-status={status}
      className={cn(INSTRUMENT_FRAME, "gap-4", className)}
      {...props}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-1">
          <span className="truncate text-sm font-medium">{label}</span>
          {description ? (
            <span className="text-muted-foreground text-xs text-pretty">{description}</span>
          ) : null}
        </div>
        <InstrumentStatus tone={status} label={label}>
          {STATUS_TEXT[status]}
        </InstrumentStatus>
      </div>

      <button
        type="button"
        role="switch"
        aria-checked={confirmed ?? "mixed"}
        aria-busy={pending}
        aria-disabled={locked || undefined}
        disabled={disabled}
        data-pressed={holding || undefined}
        className={cn(
          "bg-background relative isolate flex h-12 w-full touch-none items-center overflow-hidden rounded-lg border px-4 text-left text-sm font-medium select-none",
          "focus-visible:ring-ring/50 outline-none focus-visible:ring-[3px]",
          INSTRUMENT_KEY,
          pending && "cursor-progress",
          disabled && "cursor-not-allowed opacity-50",
        )}
        onPointerDown={onPointerDown}
        onPointerUp={cancel}
        onPointerCancel={cancel}
        onPointerLeave={cancel}
        onKeyDown={onKeyDown}
        onKeyUp={onKeyUp}
        onBlur={cancel}
        onContextMenu={(event) => event.preventDefault()}
      >
        {action}
        <span
          aria-hidden
          className={cn(
            "bg-primary text-primary-foreground absolute inset-0 flex items-center px-4 transition-[clip-path] motion-reduce:transition-none",
            holding ? "ease-linear" : "ease-out",
          )}
          style={{
            clipPath: filled ? "inset(0 0 0 0)" : "inset(0 100% 0 0)",
            transitionDuration: `${holding ? holdMs : pending ? 120 : 220}ms`,
          }}
        >
          {action}
        </span>
      </button>

      <InstrumentReadbacks>
        <InstrumentReadback label="Commanded">
          {commanded === null ? "--" : commanded ? onLabel : offLabel}
        </InstrumentReadback>
        <InstrumentReadback
          label="Confirmed"
          className={cn(
            status === "mismatch" && "text-warning",
            status === "error" && "text-destructive",
            status === "confirmed" && "text-success",
          )}
        >
          {confirmed === null ? "--" : confirmed ? onLabel : offLabel}
        </InstrumentReadback>
        <InstrumentReadback
          label={error ? "Error" : "Latency"}
          className={cn(error && "text-destructive")}
        >
          {error ? error : latency === null ? "--" : `${Math.round(latency)} ms`}
        </InstrumentReadback>
      </InstrumentReadbacks>
      {children}
    </div>
  );
}
