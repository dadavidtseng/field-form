/**
 * ---------------------------------------------------------------------------------------------------
 * sketch.ts
 *
 * Turning imprecise, gloved taps into clean walls.
 *
 * Snapping is applied to each wall's absolute direction (not to the turn), so a sketched
 * rectangle stays square even if every tap is a little off.
 *
 * @module shared/sketch
 * ---------------------------------------------------------------------------------------------------
 */

import { distance, toDegrees, toRadians, type Point } from './geometry';
import { EMPTY_DIMENSION, type Wall } from './model';
import { inches, type Um } from './units';

const SNAP_DEG = 15;
const SNAP_UM: Um = inches(6);

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts tapped corners (in order, first corner first) into unmeasured walls whose
 * sketch lengths and turns are snapped.
 *
 * @param newId - Supplies a fresh id for each wall, keeping this function pure.
 * @remarks Closing is a separate step: tapping the first corner again becomes
 * `outline.close`, not an extra wall.
 */
export function wallsFromCorners(points: Point[], newId: () => string): Wall[] {
  const walls: Wall[] = [];
  let heading = 0;
  for (let i = 0; i + 1 < points.length; i++) {
    const w = snapWall(points[i]!, points[i + 1]!);
    walls.push({
      id: newId(),
      turnDeg: normalizeDeg(w.headingDeg - heading),
      length: EMPTY_DIMENSION,
      sketchUm: w.length,
    });
    heading = w.headingDeg;
  }
  return walls;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns where the next corner lands after snapping; used to preview a tap before it is committed.
 */
export function snapCorner(from: Point, raw: Point): Point {
  const { headingDeg, length } = snapWall(from, raw);
  const r = toRadians(headingDeg);
  return { x: from.x + length * Math.cos(r), y: from.y + length * Math.sin(r) };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Snapped direction (degrees) and length of a wall from `a` towards `b`.
 */
function snapWall(a: Point, b: Point): { headingDeg: number; length: Um } {
  const raw = toDegrees(Math.atan2(b.y - a.y, b.x - a.x));
  return {
    headingDeg: normalizeDeg(snap(raw, SNAP_DEG)),
    length: Math.max(SNAP_UM, snap(distance(a, b), SNAP_UM)),
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 */
function snap(value: number, step: number): number {
  return Math.round(value / step) * step;
}

/**
 * Converts tapped corners (in order, first corner first) into unmeasured walls whose
 * sketch lengths and turns are snapped. Closing is a separate step: tapping the first
 * corner again becomes `outline.close`, not an extra wall.
 */
function normalizeDeg(deg: number): number {
  const d = ((deg % 360) + 360) % 360;
  return d > 180 ? d - 360 : d;
}
