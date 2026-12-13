// Deterministic sine, cosine and arctangent.
//
// `Math.sin`, `Math.cos` and `Math.atan2` may give different last digits in different JavaScript
// engines and versions, which would make a battle in the browser drift away from the same battle on
// the server. These use the `@stdlib` packages, which are pure JavaScript ports of the classic C math
// library (fdlibm / FreeBSD msun) and use only `+ - * /` and exact bit operations, so every engine
// gives bit-identical results. The versions are pinned and test/math.test.ts compares recorded bit
// patterns. Accuracy is within about 1 unit in the last place.
//
// Angles in the game are in DEGREES (0 = up the screen, clockwise like a compass), so the main
// functions are sinDeg/cosDeg. Multiples of 90 degrees give exact results, and a result is never -0.
import stdAtan2 from '@stdlib/math-base-special-atan2';
import stdCos from '@stdlib/math-base-special-cos';
import stdSin from '@stdlib/math-base-special-sin';

export const PI = 3.141592653589793;
export const HALF_PI = 1.5707963267948966;
export const DEG_TO_RAD = PI / 180;
export const RAD_TO_DEG = 180 / PI;

const MAX_DEGREES = 1e9;

function finite(x: number): number {
  if (!Number.isFinite(x)) throw new RangeError(`angle must be a finite number, got ${x}`);
  return x;
}

/** Sine of an angle in radians. */
export function sin(x: number): number {
  return stdSin(finite(x)) + 0; // + 0 turns -0 into +0
}

/** Cosine of an angle in radians. */
export function cos(x: number): number {
  return stdCos(finite(x)) + 0;
}

/** Quadrant 0..3 and the remainder in radians, within [-45, 45] degrees. Exact at multiples of 90. */
function reduceDegrees(deg: number): [number, number] {
  finite(deg);
  if (deg > MAX_DEGREES || deg < -MAX_DEGREES) throw new RangeError(`angle ${deg} degrees is too large`);
  const n = Math.floor(deg / 90 + 0.5);
  return [((n % 4) + 4) % 4, (deg - n * 90) * DEG_TO_RAD];
}

/** Sine of an angle in degrees. */
export function sinDeg(deg: number): number {
  const [q, y] = reduceDegrees(deg);
  // sin(y + q * 90 degrees): q = 0 sin, 1 cos, 2 -sin, 3 -cos
  switch (q) {
    case 0: return stdSin(y) + 0;
    case 1: return stdCos(y) + 0;
    case 2: return -stdSin(y) + 0;
    default: return -stdCos(y) + 0;
  }
}

/** Cosine of an angle in degrees. */
export function cosDeg(deg: number): number {
  const [q, y] = reduceDegrees(deg);
  switch (q) {
    case 0: return stdCos(y) + 0;
    case 1: return -stdSin(y) + 0;
    case 2: return -stdCos(y) + 0;
    default: return stdSin(y) + 0;
  }
}

/** Angle of the point (x, y) from the positive x axis in radians, -pi..pi. atan2(0, 0) is 0. */
export function atan2(y: number, x: number): number {
  if (Number.isNaN(x) || Number.isNaN(y)) throw new RangeError('atan2 of NaN');
  return stdAtan2(y, x) + 0;
}

export function toRadians(deg: number): number {
  return deg * DEG_TO_RAD;
}

export function toDegrees(rad: number): number {
  return rad * RAD_TO_DEG;
}
