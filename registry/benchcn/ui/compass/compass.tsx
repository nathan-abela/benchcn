// benchcn.dev · compass
// A heading display for a robot, drone, rover or wind vane. The card turns under a fixed lubber
// line at the top, so the direction the vehicle points is always read there. An optional target
// rides the card as a marker, with the turn to reach it as text. Flat SVG on theme tokens.
import {
  type ComponentProps,
  createContext,
  type ReactElement,
  type ReactNode,
  use,
  useMemo,
  useState,
} from "react";

import { cn } from "@/lib/utils";
import {
  cardMarks,
  compassPoint,
  describeHeading,
  errorReading,
  formatHeading,
  normalizeHeading,
  unwrapHeading,
} from "@/registry/benchcn/lib/compass";
import {
  INSTRUMENT_FRAME,
  InstrumentLabel,
  InstrumentReadback,
  InstrumentReadbacks,
} from "@/registry/benchcn/lib/instrument";

export type HeadingRootProps = ComponentProps<"div"> & {
  /** Degrees clockwise from north, so 90 is east. Any number, wrapped into 0 to 360. */
  heading: number | null | undefined;
  /** The heading asked for, in the same degrees. Draws a marker on the card and adds two readouts. */
  target?: number | null;
  /** Decimal places in the readouts. */
  precision?: number;
  /** Colour of the lubber line. Any CSS colour. */
  color?: string;
};

type HeadingContextValue = {
  heading: number | null;
  /** Undefined on a compass without a target, null while the target is not known. */
  target: number | null | undefined;
  precision: number;
  color: string;
};

const HeadingContext = createContext<HeadingContextValue | null>(null);

function useHeading(): HeadingContextValue {
  const context = use(HeadingContext);
  if (!context) throw new Error("Heading parts must be rendered inside <Heading.Root>.");
  return context;
}

const CENTER = 100;
const ORIGIN = `${CENTER}px ${CENTER}px`;
const CARD_RADIUS = 80;
const LABEL_RADIUS = 59;
const ROSE_RADIUS = 44;
/** Carries the card from one sample to the next. A tenth of a second suits ten samples a second. */
const GLIDE = "transition-transform duration-100 ease-linear motion-reduce:transition-none";

/** A point `degrees` clockwise from straight up. */
function polar(radius: number, degrees: number): string {
  const a = (degrees * Math.PI) / 180;
  // Server and browser can disagree in the last digit of sin and cos, which breaks hydration.
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return `${round(CENTER + radius * Math.sin(a))} ${round(CENTER - radius * Math.cos(a))}`;
}

function ticks(bearings: readonly number[], length: number): string {
  return bearings
    .map((bearing) => `M ${polar(CARD_RADIUS, bearing)} L ${polar(CARD_RADIUS - length, bearing)}`)
    .join(" ");
}

const MARKS = cardMarks();
const LABELS = MARKS.filter((mark) => mark.label !== null);
const TICKS_LABELLED = ticks(
  LABELS.map((mark) => mark.bearing),
  10,
);
const TICKS_MAJOR = ticks(
  MARKS.filter((mark) => mark.major && mark.label === null).map((mark) => mark.bearing),
  7,
);
const TICKS_MINOR = ticks(
  MARKS.filter((mark) => !mark.major).map((mark) => mark.bearing),
  4,
);

// A cross from north to south and east to west, so a card too small for its numbers still shows
// which way it lies.
const ROSE = [0, 90]
  .map((bearing) => `M ${polar(ROSE_RADIUS, bearing)} L ${polar(ROSE_RADIUS, bearing + 180)}`)
  .join(" ");

// The lubber line is the marker's notch carried on upward, so on target it seats in the marker.
const LUBBER = "100,17 93,5 107,5";
const TARGET_MARKER = "M 91 10 H 96 L 100 17 L 104 10 H 109 V 19 H 91 Z";

function aboutCenter(degrees: number): string {
  return `rotate(${degrees} ${CENTER} ${CENTER})`;
}

function Root({
  heading,
  target,
  precision = 0,
  color = "var(--primary)",
  className,
  ...props
}: HeadingRootProps): ReactElement {
  const shown = normalizeHeading(heading);
  const wanted = target === undefined ? undefined : normalizeHeading(target);
  const value = useMemo<HeadingContextValue>(
    () => ({ heading: shown, target: wanted, precision, color }),
    [shown, wanted, precision, color],
  );

  return (
    <HeadingContext value={value}>
      <div data-slot="compass" className={cn("flex flex-col gap-3", className)} {...props} />
    </HeadingContext>
  );
}

export type HeadingCardProps = ComponentProps<"div">;

function Card({ className, ...props }: HeadingCardProps): ReactElement {
  const { heading, target, precision, color } = useHeading();
  const [turned, setTurned] = useState(0);
  const live = heading !== null;
  // The card keeps counting past a full turn, so going from 359 to 1 degree glides two degrees on
  // and does not spin back the long way round.
  const turn = live ? unwrapHeading(turned, heading) : turned;
  if (turn !== turned) setTurned(turn);

  return (
    <div
      data-slot="compass-card"
      data-state={live ? "live" : "unknown"}
      className={cn("@container", className)}
      {...props}
    >
      <svg
        // An img element cannot hold a picture that moves with its props. A named SVG can.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label={describeHeading(heading, target, precision)}
        viewBox="0 0 200 200"
        className="bg-background block aspect-square w-full rounded-lg border"
      >
        <g className={cn("stroke-foreground", !live && "opacity-40")} fill="none">
          <circle
            cx={CENTER}
            cy={CENTER}
            r={CARD_RADIUS}
            className="fill-muted/50"
            vectorEffect="non-scaling-stroke"
          />
          {live ? (
            <g
              className={GLIDE}
              style={{ transform: `rotate(${-turn}deg)`, transformOrigin: ORIGIN }}
            >
              <path d={ROSE} className="stroke-foreground/20" vectorEffect="non-scaling-stroke" />
              <path
                d={TICKS_MINOR}
                className="stroke-foreground/60 @max-[140px]:hidden"
                vectorEffect="non-scaling-stroke"
              />
              <path d={TICKS_MAJOR} vectorEffect="non-scaling-stroke" />
              <path d={TICKS_LABELLED} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
              <g className="fill-foreground" stroke="none" textAnchor="middle">
                {LABELS.map((mark) => {
                  const cardinal = mark.bearing % 90 === 0;
                  return (
                    <text
                      key={mark.bearing}
                      x={CENTER}
                      y={CENTER - LABEL_RADIUS}
                      transform={aboutCenter(mark.bearing)}
                      dominantBaseline="central"
                      fontSize={cardinal ? 13 : 9}
                      className={cardinal ? "font-medium" : "opacity-80 @max-[180px]:hidden"}
                    >
                      {mark.label}
                    </text>
                  );
                })}
              </g>
              {typeof target === "number" ? (
                <path
                  d={TARGET_MARKER}
                  transform={aboutCenter(target)}
                  className="fill-background"
                  strokeWidth={1.25}
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
              ) : null}
            </g>
          ) : null}
          <polygon points={LUBBER} fill={color} stroke="none" />
        </g>
      </svg>
    </div>
  );
}

/** Where a frame is too narrow for a label and its value on one line, the value wraps flush right. */
const VALUE = "@max-[240px]:text-right";

function Bearing({
  label,
  heading,
  precision,
}: {
  label: string;
  heading: number | null;
  precision: number;
}): ReactElement {
  return (
    <InstrumentReadback label={label} className={VALUE}>
      {heading === null ? (
        "--"
      ) : (
        <>
          {formatHeading(heading, precision)}°{" "}
          <span className="text-muted-foreground text-xs font-normal">
            {compassPoint(heading).abbreviation}
          </span>
        </>
      )}
    </InstrumentReadback>
  );
}

export type HeadingReadoutProps = ComponentProps<"dl">;

function Readout({ className, ...props }: HeadingReadoutProps): ReactElement {
  const { heading, target, precision } = useHeading();
  const tracking = target !== undefined;
  const error = errorReading(heading, target ?? null, precision);
  return (
    <InstrumentReadbacks
      data-slot="compass-readout"
      className={cn(tracking ? "grid-cols-3" : "grid-cols-1", className)}
      {...props}
    >
      <Bearing label="Heading" heading={heading} precision={precision} />
      {tracking ? (
        <>
          <Bearing label="Target" heading={target} precision={precision} />
          <InstrumentReadback label="Turn" className={VALUE}>
            {error.value === "--" ? error.value : `${error.value}°`}
            {error.direction ? (
              <>
                {" "}
                <span className="text-muted-foreground text-xs font-normal">{error.direction}</span>
              </>
            ) : null}
          </InstrumentReadback>
        </>
      ) : null}
    </InstrumentReadbacks>
  );
}

export const Heading = { Root, Card, Readout };

export type CompassProps = Omit<HeadingRootProps, "title"> & {
  title?: ReactNode;
};

export function Compass({
  title = "Compass",
  className,
  children,
  ...props
}: CompassProps): ReactElement {
  return (
    <Root className={cn(INSTRUMENT_FRAME, className)} {...props}>
      <InstrumentLabel>{title}</InstrumentLabel>
      <Card />
      <Readout />
      {children}
    </Root>
  );
}
