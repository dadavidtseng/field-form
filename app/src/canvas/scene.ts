/**
 * ---------------------------------------------------------------------------------------------------
 * scene.ts
 *
 * Turns a layout into flat drawing instructions in canvas world units (inches, y up).
 * Inches rather than µm keep numbers small enough for Skia's 32-bit floats at any zoom.
 *
 * @module app/canvas/scene
 * ---------------------------------------------------------------------------------------------------
 */

import {
  UM_PER_INCH,
  valueOrSketch,
  formatLength,
  isWallFeature,
  postPosition,
  segments,
  wallFeatureSpan,
  type FeatureKind,
  type Layout,
  type Point,
  type UnitSystem,
} from '@field-form/shared';

/**
 * ---------------------------------------------------------------------------------------------------
 * Side length used to draw a post until its size is measured.
 */
const DEFAULT_POST_IN = 4;

/**
 * ---------------------------------------------------------------------------------------------------
 * One wall to draw, in inches.
 */
export interface WallLine {
  id: string;
  a: Point;
  b: Point;

  /** Measured walls are drawn solid; sketched ones dashed. */
  measured: boolean;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One feature to draw, in inches. A post has `a` equal to `b`, at its centre.
 */
export interface FeatureMark {
  id: string;
  kind: FeatureKind;
  a: Point;
  b: Point;

  /** Unit normal pointing into the space (doors swing in, steps go out). */
  inward: Point;

  /** Post side length, inches. */
  size: number;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One wall's length label.
 */
export interface Label {
  key: string;
  at: Point;

  /** Unit normal (world) to push the label off the line, away from the space. */
  offset: Point;
  text: string;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Everything the canvas draws for one layout.
 */
export interface Scene {
  walls: WallLine[];
  features: FeatureMark[];
  labels: Label[];
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Builds the walls, features and length labels to draw for a layout. A `~` before a label marks a
 * sketch estimate.
 */
export function buildScene(layout: Layout, system: UnitSystem = 'imperial'): Scene {
  const outlineSegments = segments(layout.outline);
  const walls: WallLine[] = outlineSegments.map((s) => ({
    id: s.wallId,
    a: toInches(s.a),
    b: toInches(s.b),
    measured: s.closing ? layout.outline.closingLength.value !== null : s.measured,
  }));
  const insideLeft = insideIsLeft(walls);

  const inwardOf = (a: Point, b: Point): Point => {
    const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const nx = -(b.y - a.y) / length;
    const ny = (b.x - a.x) / length;
    return insideLeft ? { x: nx, y: ny } : { x: -nx, y: -ny };
  };

  const labels: Label[] = outlineSegments.map((s, i) => {
    const wall = walls[i]!;
    const inward = inwardOf(wall.a, wall.b);
    const length =
      s.closing && layout.outline.closingLength.value !== null ? layout.outline.closingLength.value : s.length;
    return {
      key: s.wallId,
      at: { x: (wall.a.x + wall.b.x) / 2, y: (wall.a.y + wall.b.y) / 2 },
      offset: { x: -inward.x, y: -inward.y },
      text: `${wall.measured ? '' : '~'}${formatLength(Math.round(length), system)}`,
    };
  });

  const features: FeatureMark[] = [];
  for (const f of Object.values(layout.features)) {
    if (isWallFeature(f)) {
      const span = wallFeatureSpan(layout, f);
      if (!span) continue;
      const a = toInches(span.a);
      const b = toInches(span.b);
      features.push({ id: f.id, kind: f.kind, a, b, inward: inwardOf(a, b), size: 0 });
    } else {
      const centre = postPosition(layout, f);
      if (!centre) continue;
      const centreIn = toInches(centre);
      const size = valueOrSketch(f.size, DEFAULT_POST_IN * UM_PER_INCH) / UM_PER_INCH;
      features.push({ id: f.id, kind: 'post', a: centreIn, b: centreIn, inward: { x: 0, y: 1 }, size });
    }
  }

  return { walls, features, labels };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts a point from µm to inches.
 */
function toInches(p: Point): Point {
  return { x: p.x / UM_PER_INCH, y: p.y / UM_PER_INCH };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Signed area > 0 means the walls were drawn counter-clockwise, so the inside is on the left.
 */
function insideIsLeft(walls: WallLine[]): boolean {
  let twice = 0;
  for (const wall of walls) twice += wall.a.x * wall.b.y - wall.b.x * wall.a.y;
  return twice >= 0;
}
