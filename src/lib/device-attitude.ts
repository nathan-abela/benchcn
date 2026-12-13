const RADIANS = Math.PI / 180;

/** Closer to lying flat than this and the screen has no usable "up", so there is no roll to give. */
const FLAT_LIMIT = Math.sin(5 * RADIANS);

export type ViewAttitude = {
  roll: number | null;
  pitch: number;
};

/**
 * Attitude of the view through the screen, the way a camera held in the hand would report it:
 * level with the screen upright, roll positive with the right edge down, pitch positive looking up.
 *
 * `beta` and `gamma` are the Z-X'-Y'' angles of the W3C Device Orientation specification
 * (https://www.w3.org/TR/orientation-event/). Those two fix where up is, so `alpha` is not needed.
 * `screenAngle` is `screen.orientation.angle`, counter-clockwise from the natural orientation
 * (https://www.w3.org/TR/screen-orientation/).
 */
export function attitudeFromOrientation(
  beta: number,
  gamma: number,
  screenAngle: number,
): ViewAttitude {
  const upX = -Math.cos(beta * RADIANS) * Math.sin(gamma * RADIANS);
  const upY = Math.sin(beta * RADIANS);
  const upZ = Math.cos(beta * RADIANS) * Math.cos(gamma * RADIANS);

  const turn = screenAngle * RADIANS;
  const right = upX * Math.cos(turn) - upY * Math.sin(turn);
  const top = upX * Math.sin(turn) + upY * Math.cos(turn);

  return {
    roll: Math.hypot(right, top) < FLAT_LIMIT ? null : Math.atan2(-right, top) / RADIANS,
    pitch: Math.asin(-upZ) / RADIANS,
  };
}
