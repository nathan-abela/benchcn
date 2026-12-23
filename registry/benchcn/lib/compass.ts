// benchcn.dev · compass
// Headings for a compass: any angle brought into 0 to 360, the short way from a heading to a
// target, a card that never turns the long way round, the sixteen points, the marks on the card
// and the readings as words.
//
// The sixteen points share the circle evenly: each covers 22.5 degrees centred on its bearing, so
// north runs from 348.75 to 11.25. A boundary belongs to the sector that starts on it.
//
// The points and their names in words are the ones in FAA Order 7340.2P, appendix "Compass
// Directions":
// https://www.faa.gov/air_traffic/publications/atpubs/cnt_html/appendix_f.html

export type CompassPoint = {
  abbreviation: string;
  name: string;
  /** Degrees clockwise from north at the middle of the sector. */
  bearing: number;
};

/** Degrees each point covers, half of it either side of its bearing. */
export const POINT_SECTOR = 22.5;

export const COMPASS_POINTS: readonly CompassPoint[] = [
  { abbreviation: "N", name: "north", bearing: 0 },
  { abbreviation: "NNE", name: "north-north east", bearing: 22.5 },
  { abbreviation: "NE", name: "north-east", bearing: 45 },
  { abbreviation: "ENE", name: "east-north east", bearing: 67.5 },
  { abbreviation: "E", name: "east", bearing: 90 },
  { abbreviation: "ESE", name: "east-south east", bearing: 112.5 },
  { abbreviation: "SE", name: "south-east", bearing: 135 },
  { abbreviation: "SSE", name: "south-south east", bearing: 157.5 },
  { abbreviation: "S", name: "south", bearing: 180 },
  { abbreviation: "SSW", name: "south-south west", bearing: 202.5 },
  { abbreviation: "SW", name: "south-west", bearing: 225 },
  { abbreviation: "WSW", name: "west-south west", bearing: 247.5 },
  { abbreviation: "W", name: "west", bearing: 270 },
  { abbreviation: "WNW", name: "west-north west", bearing: 292.5 },
  { abbreviation: "NW", name: "north-west", bearing: 315 },
  { abbreviation: "NNW", name: "north-north west", bearing: 337.5 },
];

/** The same angle from 0 to 360, not included. */
function withinTurn(angle: number): number {
  return ((angle % 360) + 360) % 360;
}

/**
 * The same direction from 0 to 360, not included, clockwise from north. A value that is missing
 * or not a finite number comes back as null.
 */
export function normalizeHeading(heading: number | null | undefined): number | null {
  if (typeof heading !== "number" || !Number.isFinite(heading)) return null;
  return withinTurn(heading);
}

/**
 * A compass heading from a yaw counted the way maths and ROS count it: degrees counterclockwise
 * from the x axis. It is only a compass heading if that x axis points east.
 */
export function headingFromYaw(yaw: number): number {
  return withinTurn(90 - yaw);
}

/**
 * Degrees to turn from `heading` to reach `target` the short way, from -180, not included, to
 * 180. Positive is clockwise, a turn to the right.
 */
export function headingError(heading: number, target: number): number {
  const turn = withinTurn(target - heading);
  return turn > 180 ? turn - 360 : turn;
}

/**
 * `next` plus whole turns, as close to `previous` as it gets. A card turned by this angle crosses
 * from 359 to 1 degree by two degrees, not by 358 the other way.
 */
export function unwrapHeading(previous: number, next: number): number {
  return next + 360 * Math.round((previous - next) / 360);
}

/** The point whose sector holds `heading`, ex. NE for 45. */
export function compassPoint(heading: number): CompassPoint {
  const sectors = Math.floor((withinTurn(heading) + POINT_SECTOR / 2) / POINT_SECTOR);
  return COMPASS_POINTS[sectors % COMPASS_POINTS.length];
}

/**
 * The card's own layout, not taken from a document: a mark every 5 degrees, a longer one every
 * 10, and a letter or a number every 30.
 */
export const CARD_MARKS = { minor: 5, major: 10, labelled: 30 } as const;

export type CardMark = {
  bearing: number;
  major: boolean;
  /** The letter of a cardinal point, the degrees at the other labelled marks, null between them. */
  label: string | null;
};

function markLabel(bearing: number): string | null {
  if (bearing % CARD_MARKS.labelled !== 0) return null;
  return bearing % 90 === 0 ? compassPoint(bearing).abbreviation : String(bearing);
}

/** Every mark of the card, clockwise from north. */
export function cardMarks(): CardMark[] {
  const marks: CardMark[] = [];
  for (let bearing = 0; bearing < 360; bearing += CARD_MARKS.minor) {
    marks.push({ bearing, major: bearing % CARD_MARKS.major === 0, label: markLabel(bearing) });
  }
  return marks;
}

/** A heading rounded to `precision` places. One that rounds up to a full turn reads as north. */
function rounded(heading: number, precision: number): number {
  return Number(heading.toFixed(precision)) % 360;
}

/** A heading with three digits before the point, ex. "045", or `--` without a reading. */
export function formatHeading(heading: number | null, precision: number): string {
  if (heading === null) return "--";
  const width = precision > 0 ? 4 + precision : 3;
  return rounded(heading, precision).toFixed(precision).padStart(width, "0");
}

export const TURN_DIRECTIONS = ["right", "left"] as const;

export type ErrorReading = {
  /** The size of the turn without a sign, or `--` without both readings. */
  value: string;
  /** Which way to turn. Null on target and without both readings. */
  direction: (typeof TURN_DIRECTIONS)[number] | null;
};

/** The turn from a heading to its target as a size and a word for its sign, ex. 45 and "right". */
export function errorReading(
  heading: number | null,
  target: number | null,
  precision: number,
): ErrorReading {
  if (heading === null || target === null) return { value: "--", direction: null };
  const error = headingError(heading, target);
  const value = Math.abs(error).toFixed(precision);
  if (Number(value) === 0) return { value, direction: null };
  return { value, direction: error > 0 ? TURN_DIRECTIONS[0] : TURN_DIRECTIONS[1] };
}

function degrees(value: string): string {
  return `${value} ${value === "1" ? "degree" : "degrees"}`;
}

function spoken(label: string, heading: number | null, precision: number): string {
  if (heading === null) return `${label} unknown`;
  const value = String(rounded(heading, precision));
  return `${label} ${degrees(value)} ${compassPoint(heading).name}`;
}

/**
 * The compass in one sentence for a screen reader, ex. "Heading 45 degrees north-east, target 90
 * degrees east, 45 degrees right". Leave `target` undefined for a compass without one.
 */
export function describeHeading(
  heading: number | null,
  target: number | null | undefined,
  precision: number,
): string {
  const parts = [spoken("Heading", heading, precision)];
  if (target === undefined) return parts[0];
  parts.push(spoken("target", target, precision));
  const error = errorReading(heading, target, precision);
  if (error.direction) parts.push(`${degrees(error.value)} ${error.direction}`);
  return parts.join(", ");
}
