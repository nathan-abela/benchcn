// benchcn.dev · attitude-indicator
// An artificial horizon for roll and pitch, ex. from an inertial sensor on a robot, drone or
// gimbal. The screen is the view from the vehicle: banking right turns the horizon anticlockwise
// and raising the nose lowers it. Flat SVG on theme tokens, with both angles as text beside it.
import {
  type ComponentProps,
  createContext,
  type CSSProperties,
  type ReactElement,
  type ReactNode,
  use,
  useId,
  useMemo,
  useState,
} from "react";

import { cn } from "@/lib/utils";
import {
  type AngleReading,
  angleReading,
  type AttitudeAngles,
  BANK_MARKS,
  describeAttitude,
  normalizeAttitude,
  PITCH_DIRECTIONS,
  pitchMarks,
  ROLL_DIRECTIONS,
  unwrapDegrees,
} from "@/registry/benchcn/lib/attitude";
import {
  INSTRUMENT_FRAME,
  InstrumentLabel,
  InstrumentReadback,
  InstrumentReadbacks,
} from "@/registry/benchcn/lib/instrument";

export type AttitudeRootProps = ComponentProps<"div"> & {
  /** Degrees, positive with the right side down. Wraps past 180. */
  roll: number | null | undefined;
  /** Degrees, positive with the nose up. Past 90 it folds back and the roll turns half a circle. */
  pitch: number | null | undefined;
  /** For a sensor that counts roll positive with the left side down. */
  invertRoll?: boolean;
  /** For a sensor that counts pitch positive with the nose down. */
  invertPitch?: boolean;
  /** Decimal places in the readouts. */
  precision?: number;
  /** Colour of the aircraft reference and the roll pointer. Any CSS colour. */
  color?: string;
  /** Any CSS colour. Defaults to a light tone of the theme. */
  skyColor?: string;
  /** Any CSS colour. Defaults to a dark tone of the theme. */
  groundColor?: string;
};

type AttitudeContextValue = AttitudeAngles & {
  precision: number;
  color: string;
  skyColor: string | undefined;
  groundColor: string | undefined;
};

const AttitudeContext = createContext<AttitudeContextValue | null>(null);

function useAttitude(): AttitudeContextValue {
  const context = use(AttitudeContext);
  if (!context) throw new Error("Attitude parts must be rendered inside <Attitude.Root>.");
  return context;
}

const CENTER = 100;
const ORIGIN = `${CENTER}px ${CENTER}px`;
/** Screen units the horizon moves for one degree of pitch. */
const PITCH_SCALE = 2.4;
const SCALE_RADIUS = 86;
/** The pitch scale shows through a round window that fades out short of the roll scale. */
const LADDER_WINDOW = 66;
/** Half the side of the sky and the ground, enough to fill the screen at any roll and pitch. */
const WORLD = 400;

// The sky is the lighter half in both colour schemes, so the two are told apart by tone alone.
const SKY =
  "fill-[color-mix(in_oklab,var(--foreground)_5%,var(--background))] dark:fill-[color-mix(in_oklab,var(--foreground)_24%,var(--background))]";
const GROUND =
  "fill-[color-mix(in_oklab,var(--foreground)_18%,var(--background))] dark:fill-[color-mix(in_oklab,var(--foreground)_6%,var(--background))]";
/** Carries the picture from one sample to the next. A tenth of a second suits ten samples a second. */
const GLIDE = "transition-transform duration-100 ease-linear motion-reduce:transition-none";

/** A point on the roll scale, `degrees` clockwise from straight up. */
function polar(radius: number, degrees: number): string {
  const a = (degrees * Math.PI) / 180;
  // Server and browser can disagree in the last digit of sin and cos, which breaks hydration.
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return `${round(CENTER + radius * Math.sin(a))} ${round(CENTER - radius * Math.cos(a))}`;
}

function bankTicks(angles: readonly number[], length: number): string {
  return angles
    .flatMap((angle) => [angle, -angle])
    .map((angle) => `M ${polar(SCALE_RADIUS, angle)} L ${polar(SCALE_RADIUS + length, angle)}`)
    .join(" ");
}

const BANK_END = Math.max(...BANK_MARKS.major);
const BANK_ARC = `M ${polar(SCALE_RADIUS, -BANK_END)} A ${SCALE_RADIUS} ${SCALE_RADIUS} 0 0 1 ${polar(SCALE_RADIUS, BANK_END)}`;
const BANK_MAJOR = bankTicks(BANK_MARKS.major, 8);
const BANK_MINOR = bankTicks(BANK_MARKS.minor, 5);
const BANK_INDEX = "100,13 95.5,5 104.5,5";
const ROLL_POINTER = "100,16 95,25 105,25";

const LADDER = pitchMarks().map((mark) => ({ ...mark, y: CENTER - mark.pitch * PITCH_SCALE }));

function ladderLines(major: boolean, half: number): string {
  return LADDER.filter((mark) => mark.major === major)
    .map((mark) => `M ${CENTER - half} ${mark.y} H ${CENTER + half}`)
    .join(" ");
}

const LADDER_MAJOR = ladderLines(true, 16);
const LADDER_MINOR = ladderLines(false, 8);
const LADDER_LABELS = LADDER.filter((mark) => mark.major);

const WINGS = "M 38 100 H 70 V 106 M 162 100 H 130 V 106";

function Root({
  roll,
  pitch,
  invertRoll = false,
  invertPitch = false,
  precision = 0,
  color = "var(--primary)",
  skyColor,
  groundColor,
  className,
  ...props
}: AttitudeRootProps): ReactElement {
  const angles = normalizeAttitude(
    invertRoll && typeof roll === "number" ? -roll : roll,
    invertPitch && typeof pitch === "number" ? -pitch : pitch,
  );
  const value = useMemo<AttitudeContextValue>(
    () => ({
      roll: angles.roll,
      pitch: angles.pitch,
      precision,
      color,
      skyColor,
      groundColor,
    }),
    [angles.roll, angles.pitch, precision, color, skyColor, groundColor],
  );

  return (
    <AttitudeContext value={value}>
      <div
        data-slot="attitude-indicator"
        className={cn("flex flex-col gap-3", className)}
        {...props}
      />
    </AttitudeContext>
  );
}

function fillOf(color: string | undefined): CSSProperties | undefined {
  return color ? { fill: color } : undefined;
}

export type AttitudeHorizonProps = ComponentProps<"div">;

function Horizon({ className, ...props }: AttitudeHorizonProps): ReactElement {
  const { roll, pitch, precision, color, skyColor, groundColor } = useAttitude();
  const id = useId();
  const [turned, setTurned] = useState(0);
  const live = roll !== null && pitch !== null;
  // The picture keeps counting past half a turn, so going from 179 to -179 degrees glides two
  // degrees on and does not spin back the long way round.
  const turn = live ? unwrapDegrees(turned, roll) : turned;
  if (turn !== turned) setTurned(turn);

  const rolled = `rotate(${-turn}deg)`;
  const world: CSSProperties = {
    transform: `${rolled} translateY(${(pitch ?? 0) * PITCH_SCALE}px)`,
    transformOrigin: ORIGIN,
  };

  return (
    <div
      data-slot="attitude-indicator-horizon"
      data-state={live ? "live" : "unknown"}
      className={cn("@container", className)}
      {...props}
    >
      <svg
        // An img element cannot hold a picture that moves with its props. A named SVG can.
        // oxlint-disable-next-line jsx-a11y/prefer-tag-over-role
        role="img"
        aria-label={describeAttitude({ roll, pitch }, precision)}
        viewBox="0 0 200 200"
        className="bg-background block aspect-square w-full rounded-lg border"
      >
        {/* White shows the pitch scale and black hides it, so marks fade out at the window's edge. */}
        <radialGradient
          id={`${id}-fade`}
          gradientUnits="userSpaceOnUse"
          cx={CENTER}
          cy={CENTER}
          r={LADDER_WINDOW}
        >
          <stop offset={0.7} stopColor="white" />
          <stop offset={1} stopColor="black" />
        </radialGradient>
        <mask id={`${id}-window`}>
          <circle cx={CENTER} cy={CENTER} r={LADDER_WINDOW} fill={`url(#${id}-fade)`} />
        </mask>
        {live ? (
          <>
            <g className={GLIDE} style={world}>
              <rect
                x={CENTER - WORLD}
                y={CENTER - WORLD}
                width={WORLD * 2}
                height={WORLD}
                className={SKY}
                style={fillOf(skyColor)}
              />
              <rect
                x={CENTER - WORLD}
                y={CENTER}
                width={WORLD * 2}
                height={WORLD}
                className={GROUND}
                style={fillOf(groundColor)}
              />
              <path
                d={`M ${CENTER - WORLD} ${CENTER} H ${CENTER + WORLD}`}
                className="stroke-foreground"
                strokeWidth={1.5}
                vectorEffect="non-scaling-stroke"
              />
            </g>
            <g mask={`url(#${id}-window)`}>
              <g className={GLIDE} style={world}>
                <path
                  d={LADDER_MAJOR}
                  className="stroke-foreground"
                  strokeWidth={1.25}
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d={LADDER_MINOR}
                  className="stroke-foreground/60 @max-[140px]:hidden"
                  vectorEffect="non-scaling-stroke"
                />
                <g className="fill-foreground/80 @max-[160px]:hidden" fontSize={8}>
                  {LADDER_LABELS.flatMap((mark) =>
                    [-1, 1].map((side) => (
                      <text
                        key={`${mark.pitch}:${side}`}
                        x={CENTER + side * 20}
                        y={mark.y}
                        textAnchor={side < 0 ? "end" : "start"}
                        dominantBaseline="central"
                      >
                        {Math.abs(mark.pitch)}
                      </text>
                    )),
                  )}
                </g>
              </g>
            </g>
          </>
        ) : null}
        <g className={cn("stroke-foreground", !live && "opacity-40")} fill="none">
          <path d={`${BANK_ARC} ${BANK_MINOR}`} vectorEffect="non-scaling-stroke" />
          <path d={BANK_MAJOR} strokeWidth={1.5} vectorEffect="non-scaling-stroke" />
          <polygon points={BANK_INDEX} className="fill-foreground" stroke="none" />
          {live ? (
            <polygon
              points={ROLL_POINTER}
              className={GLIDE}
              style={{ transform: rolled, transformOrigin: ORIGIN, fill: color }}
              stroke="none"
            />
          ) : null}
          <path
            d={WINGS}
            stroke="var(--background)"
            strokeWidth={5}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={WINGS}
            stroke={color}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
            vectorEffect="non-scaling-stroke"
          />
          <circle
            cx={CENTER}
            cy={CENTER}
            r={2.5}
            fill={color}
            stroke="var(--background)"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      </svg>
    </div>
  );
}

function Angle({ label, reading }: { label: string; reading: AngleReading }): ReactElement {
  return (
    <InstrumentReadback label={label}>
      {reading.value === "--" ? reading.value : `${reading.value}°`}
      {reading.direction ? (
        <>
          {" "}
          <span className="text-muted-foreground text-xs font-normal">{reading.direction}</span>
        </>
      ) : null}
    </InstrumentReadback>
  );
}

export type AttitudeReadoutProps = ComponentProps<"dl">;

function Readout({ className, ...props }: AttitudeReadoutProps): ReactElement {
  const { roll, pitch, precision } = useAttitude();
  return (
    <InstrumentReadbacks
      data-slot="attitude-indicator-readout"
      className={cn("grid-cols-2", className)}
      {...props}
    >
      <Angle label="Roll" reading={angleReading(roll, precision, ROLL_DIRECTIONS)} />
      <Angle label="Pitch" reading={angleReading(pitch, precision, PITCH_DIRECTIONS)} />
    </InstrumentReadbacks>
  );
}

export const Attitude = { Root, Horizon, Readout };

export type AttitudeIndicatorProps = Omit<AttitudeRootProps, "title"> & {
  title?: ReactNode;
};

export function AttitudeIndicator({
  title = "Attitude",
  className,
  children,
  ...props
}: AttitudeIndicatorProps): ReactElement {
  return (
    <Root className={cn(INSTRUMENT_FRAME, className)} {...props}>
      <InstrumentLabel>{title}</InstrumentLabel>
      <Horizon />
      <Readout />
      {children}
    </Root>
  );
}
