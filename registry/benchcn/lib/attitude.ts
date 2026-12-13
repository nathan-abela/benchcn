// benchcn.dev · attitude-indicator
// Angles for an attitude indicator: roll and pitch brought into range, a roll that never takes the
// long way round, the marks on the two scales, and the readings as words.
//
// The marks are the ones Garmin lists for its attitude display in the AXIS Pilot's Guide for
// Experimental Aircraft, 190-03123-21 Rev B, "Attitude Direction Indicator":
// https://www8.garmin.com/manuals/webhelp/GUID-1FA95EDE-BA0A-4000-B109-7E73945389F7/EN-US/GUID-3C15377B-32FE-4604-A1BB-2B59E4205102.html

export type AttitudeAngles = {
  /** Degrees from -180 to 180, positive with the right side down. Null without a reading. */
  roll: number | null;
  /** Degrees from -90 to 90, positive with the nose up. Null without a reading. */
  pitch: number | null;
};

/** Roll scale, either side of an index at zero: major ticks at 30 and 60 degrees, minor at 10, 20 and 45. */
export const BANK_MARKS = { major: [30, 60], minor: [10, 20, 45] } as const;

/**
 * Pitch scale: a numbered mark every 10 degrees up to 90 and a shorter one at each 5 between.
 * The guide also numbers the 5 degree marks and adds marks every 2.5 degrees. Both are left out
 * here, where the screen is often a fraction of the size.
 */
export const PITCH_MARKS = { major: 10, minor: 5, limit: 90 } as const;

export type PitchMark = { pitch: number; major: boolean };

/** Every mark of the pitch scale except the horizon itself, from the lowest to the highest. */
export function pitchMarks(): PitchMark[] {
  const { major, minor, limit } = PITCH_MARKS;
  const marks: PitchMark[] = [];
  for (let pitch = -limit; pitch <= limit; pitch += minor) {
    if (pitch !== 0) marks.push({ pitch, major: pitch % major === 0 });
  }
  return marks;
}

/** The same angle from -180, not included, to 180. */
export function wrapDegrees(angle: number): number {
  const turn = ((angle % 360) + 360) % 360;
  return turn > 180 ? turn - 360 : turn;
}

function finite(value: number | null | undefined): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/**
 * Roll and pitch as the indicator shows them. A pitch past straight up or straight down is the
 * same attitude as one short of it seen upside down, so it folds back and the roll turns half a
 * circle. A value that is missing or not a finite number comes back as null.
 */
export function normalizeAttitude(
  roll: number | null | undefined,
  pitch: number | null | undefined,
): AttitudeAngles {
  if (!finite(pitch)) return { roll: finite(roll) ? wrapDegrees(roll) : null, pitch: null };
  const wrapped = wrapDegrees(pitch);
  const over = Math.abs(wrapped) > 90;
  const folded = over ? Math.sign(wrapped) * 180 - wrapped : wrapped;
  if (!finite(roll)) return { roll: null, pitch: folded };
  return { roll: wrapDegrees(over ? roll + 180 : roll), pitch: folded };
}

/**
 * `next` plus whole turns, as close to `previous` as it gets. A horizon turned by this angle
 * crosses from 179 to -179 degrees by two degrees, not by 358 the other way.
 */
export function unwrapDegrees(previous: number, next: number): number {
  return next + 360 * Math.round((previous - next) / 360);
}

export type AngleReading = {
  /** The size of the angle without a sign, or `--` without a reading. */
  value: string;
  /** Which way it leans. Null at zero and without a reading. */
  direction: string | null;
};

export const ROLL_DIRECTIONS = ["right", "left"] as const;
export const PITCH_DIRECTIONS = ["up", "down"] as const;

/** An angle as a size and a word for its sign, ex. 12 and "right". */
export function angleReading(
  angle: number | null,
  precision: number,
  directions: readonly [positive: string, negative: string],
): AngleReading {
  if (angle === null) return { value: "--", direction: null };
  const value = Math.abs(angle).toFixed(precision);
  if (Number(value) === 0) return { value, direction: null };
  return { value, direction: angle > 0 ? directions[0] : directions[1] };
}

function spoken(name: string, reading: AngleReading): string {
  if (reading.value === "--") return `${name} unknown`;
  const unit = reading.value === "1" ? "degree" : "degrees";
  return `${name} ${reading.value} ${unit}${reading.direction ? ` ${reading.direction}` : ""}`;
}

/** Both angles in one sentence for a screen reader, ex. "Roll 12 degrees right, pitch 5 degrees up". */
export function describeAttitude(attitude: AttitudeAngles, precision: number): string {
  const roll = spoken("Roll", angleReading(attitude.roll, precision, ROLL_DIRECTIONS));
  const pitch = spoken("pitch", angleReading(attitude.pitch, precision, PITCH_DIRECTIONS));
  return `${roll}, ${pitch}`;
}
