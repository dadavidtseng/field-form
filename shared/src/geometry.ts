/**
 * ---------------------------------------------------------------------------------------------------
 * geometry.ts
 *
 * Geometry derived from a layout: corners, wall segments, closure, area, feature
 * positions, measurement guides and hit testing.
 *
 * Nothing here is stored, so the drawing can never disagree with the measurements.
 * World coordinates are µm, x right, y up, with the first corner at the origin.
 *
 * @module shared/geometry
 * ---------------------------------------------------------------------------------------------------
 */

import {
  isWallFeature,
  type Dimension,
  type DimensionTarget,
  type Feature,
  type Layout,
  type Outline,
  type PostFeature,
  type Wall,
  type WallFeature,
} from './model';
import type { SqUm, Um } from './units';

/**
 * ---------------------------------------------------------------------------------------------------
 * A position in world coordinates (µm).
 */
export interface Point {
  x: number;
  y: number;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One wall as a straight line from corner `a` to corner `b`.
 */
export interface Segment {
  wallId: string;
  a: Point;
  b: Point;
  length: Um;
  measured: boolean;

  /** True for the derived wall from the last corner back to the first. */
  closing: boolean;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * How well the drawn walls meet the measured closing wall.
 */
export interface Closure {
  /** Closing wall length implied by the other walls. */
  computed: Um;

  /** What was measured for the closing wall, if anything. */
  measured: Um | null;

  /** measured − computed. Shown, never corrected: a misread tape stays visible. */
  error: Um | null;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * A dimension line to draw for the measurement about to be taken.
 */
export interface Guide {
  /** The two ends of the distance being measured. */
  a: Point;
  b: Point;

  /** The corner the distance is measured from (shown as the yellow corner). */
  corner: Point;

  /** Unit direction to push the line off the wall on screen, so it does not sit on top of it. */
  normal: Point;

  /** The wall the guide is drawn beside, whose own length label it replaces while shown. */
  wallId: string | null;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * What a tap landed on.
 */
export type Hit = { kind: 'wall'; id: string } | { kind: 'feature'; id: string };

/**
 * ---------------------------------------------------------------------------------------------------
 * Extent of a drawing in world coordinates.
 */
export interface Bounds {
  minX: Um;
  minY: Um;
  maxX: Um;
  maxY: Um;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Outline
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the measured value, or the sketch estimate while it is unmeasured.
 */
export const valueOrSketch = (d: Dimension | undefined, sketch: Um): Um => d?.value ?? sketch;

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns a wall's measured length, or its sketch length while unmeasured.
 */
export const wallLength = (w: Wall): Um => valueOrSketch(w.length, w.sketchUm);

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the corner positions: the origin, then the end of each drawn wall in order.
 */
export function corners(outline: Outline): Point[] {
  const points: Point[] = [{ x: 0, y: 0 }];
  let heading = 0;
  let p = points[0]!;

  for (const w of outline.walls) {
    heading += w.turnDeg;
    const length = wallLength(w);
    p = { x: p.x + length * Math.cos(toRadians(heading)), y: p.y + length * Math.sin(toRadians(heading)) };
    points.push(p);
  }
  return points;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns every wall as a line segment, plus the derived closing wall when the outline is closed.
 */
export function segments(outline: Outline): Segment[] {
  const points = corners(outline);
  const result: Segment[] = outline.walls.map((w, i) => ({
    wallId: w.id,
    a: points[i]!,
    b: points[i + 1]!,
    length: wallLength(w),
    measured: w.length.value !== null,
    closing: false,
  }));

  if (outline.closingWallId) {
    const a = points[points.length - 1]!;
    const b = points[0]!;
    result.push({ wallId: outline.closingWallId, a, b, length: distance(a, b), measured: false, closing: true });
  }
  return result;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the segment a wall id refers to, including the closing wall.
 */
export function segmentFor(outline: Outline, wallId: string): Segment | undefined {
  return segments(outline).find((s) => s.wallId === wallId);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Compares the closing wall implied by the drawn walls with its measurement, or null for an open outline.
 */
export function closure(outline: Outline): Closure | null {
  const closing = segments(outline).find((s) => s.closing);

  if (!closing) return null;
  const computed = Math.round(closing.length);
  const measured = outline.closingLength.value;
  return { computed, measured, error: measured === null ? null : measured - computed };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the linear length (fences and trim), including the computed closing wall when closed.
 */
export const perimeter = (outline: Outline): Um => Math.round(segments(outline).reduce((sum, s) => sum + s.length, 0));

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the enclosed area, or null for an open outline.
 */
export function area(outline: Outline): SqUm | null {
  if (!outline.closingWallId) return null;
  return Math.abs(signedArea(corners(outline)));
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Features
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the start and end of a wall feature along its wall, using sketch values until measured.
 */
export function wallFeatureSpan(layout: Layout, f: WallFeature): { a: Point; b: Point } | null {
  const s = segmentFor(layout.outline, f.wallId);

  if (!s) return null;
  const { ux, uy } = wallFrame(s);
  const offset = valueOrSketch(f.offset, f.sketch.offset);
  const width = valueOrSketch(f.width, f.sketch.width);

  // The offset runs from whichever end of the wall the feature is measured from.
  const start = f.from === 'end' ? s.length - offset - width : offset;
  const end = start + width;
  return {
    a: { x: s.a.x + ux * start, y: s.a.y + uy * start },
    b: { x: s.a.x + ux * end, y: s.a.y + uy * end },
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns a post's centre.
 * Measured offsets are distances; the side of the wall comes from the sketch tap.
 */
export function postPosition(layout: Layout, f: PostFeature): Point | null {
  const s = segmentFor(layout.outline, f.cornerWallId);
  if (!s) return null;
  const { ux, uy, nx, ny } = wallFrame(s);
  const along = valueOrSketch(f.dx, f.sketch.dx);
  const side = f.sketch.dy < 0 ? -1 : 1;
  const out = f.dy.value === null ? f.sketch.dy : side * f.dy.value;
  return { x: s.a.x + ux * along + nx * out, y: s.a.y + uy * along + ny * out };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns false when a wall feature no longer fits its wall (e.g. after a re-measure).
 * Flagged, never moved.
 */
export function featureFits(layout: Layout, f: Feature): boolean {
  if (!isWallFeature(f)) return true;
  const s = segmentFor(layout.outline, f.wallId);
  if (!s) return false;
  const end = valueOrSketch(f.offset, f.sketch.offset) + valueOrSketch(f.width, f.sketch.width);
  return end <= s.length + 1; // 1 µm slack for float rounding
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Measurement guides
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns what to draw so the crew can see exactly which distance the armed measurement means.
 */
export function measureGuide(layout: Layout, target: DimensionTarget): Guide | null {
  if (target.kind !== 'feature') return null;
  const f = layout.features[target.featureId];
  if (!f) return null;
  return isWallFeature(f) ? wallFeatureGuide(layout, f, target.field) : postGuide(layout, f, target.field);
}

/**
 * ---------------------------------------------------------------------------------------------------
 */
function postGuide(layout: Layout, f: PostFeature, field: string): Guide | null {
  const s = segmentFor(layout.outline, f.cornerWallId);
  const centre = postPosition(layout, f);
  if (!s || !centre) return null;
  const { ux, uy } = wallFrame(s);
  const along = valueOrSketch(f.dx, f.sketch.dx);
  const foot = { x: s.a.x + ux * along, y: s.a.y + uy * along };
  const line = field === 'dx' ? { a: s.a, b: foot } : { a: foot, b: centre };
  return { ...line, corner: s.a, normal: { x: 0, y: 0 }, wallId: null };
}

/**
 * ---------------------------------------------------------------------------------------------------
 */
function wallFeatureGuide(layout: Layout, f: WallFeature, field: string): Guide | null {
  const s = segmentFor(layout.outline, f.wallId);
  const span = wallFeatureSpan(layout, f);
  const out = outwardNormal(layout.outline, f.wallId);
  if (!s || !span || !out) return null;
  const fromEnd = f.from === 'end';
  const corner = fromEnd ? s.b : s.a;
  const line = field === 'offset' ? { a: corner, b: fromEnd ? span.b : span.a } : { a: span.a, b: span.b };
  return { ...line, corner, normal: out, wallId: f.wallId };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the unit normal pointing out of the space from a wall (including the closing wall), or null.
 */
export function outwardNormal(outline: Outline, wallId: string): Point | null {
  const s = segmentFor(outline, wallId);
  if (!s) return null;
  const { nx, ny } = wallFrame(s);

  // Drawn counter-clockwise (positive area), the inside is to the left of every wall.
  const insideIsLeft = signedArea(corners(outline)) >= 0;
  return insideIsLeft ? { x: -nx, y: -ny } : { x: nx, y: ny };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Hit testing and bounds
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns what a tap at `p` refers to, or null.
 *
 * @param radius - Tap tolerance in world µm; callers convert a glove-sized screen radius.
 * @remarks Features win over the wall they sit on, so a door is selectable.
 */
export function hitTest(layout: Layout, p: Point, radius: number): Hit | null {
  const candidates: { hit: Hit; d: number }[] = [];
  for (const f of Object.values(layout.features)) {
    const hit: Hit = { kind: 'feature', id: f.id };
    if (isWallFeature(f)) {
      const span = wallFeatureSpan(layout, f);
      if (span) candidates.push({ hit, d: distanceToSegment(p, span.a, span.b) });
    } else {
      const centre = postPosition(layout, f);
      if (centre) candidates.push({ hit, d: distance(p, centre) });
    }
  }
  const featureCount = candidates.length;
  for (const s of segments(layout.outline)) {
    candidates.push({ hit: { kind: 'wall', id: s.wallId }, d: distanceToSegment(p, s.a, s.b) });
  }

  let best: { hit: Hit; score: number } | null = null;
  for (const [i, { hit, d }] of candidates.entries()) {
    if (d > radius) continue;
    // A feature's score is lowered by a full radius, so it beats any wall within reach.
    const score = i < featureCount ? d - radius : d;
    if (!best || score < best.score) best = { hit, score };
  }
  return best?.hit ?? null;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the extent of everything drawn (corners and posts), or null for an empty layout.
 */
export function bounds(layout: Layout): Bounds | null {
  const points = layout.outline.walls.length ? corners(layout.outline) : [];
  for (const f of Object.values(layout.features)) {
    if (f.kind === 'post') {
      const centre = postPosition(layout, f);
      if (centre) points.push(centre);
    }
  }
  if (!points.length) return null;
  return {
    minX: Math.min(...points.map((p) => p.x)),
    minY: Math.min(...points.map((p) => p.y)),
    maxX: Math.max(...points.map((p) => p.x)),
    maxY: Math.max(...points.map((p) => p.y)),
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Helpers
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts degrees to radians.
 */
export function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts radians to degrees.
 */
export function toDegrees(radians: number): number {
  return (radians * 180) / Math.PI;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the straight-line distance between two points.
 */
export function distance(a: Point, b: Point): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/**
 * ---------------------------------------------------------------------------------------------------
 */
function distanceToSegment(p: Point, a: Point, b: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const lengthSq = dx * dx + dy * dy;
  const t = lengthSq === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lengthSq));
  return distance(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Signed polygon area (shoelace formula): positive when the points run counter-clockwise.
 */
function signedArea(points: Point[]): number {
  let twice = 0;
  for (let i = 0; i < points.length; i++) {
    const a = points[i]!;
    const b = points[(i + 1) % points.length]!;
    twice += a.x * b.y - b.x * a.y;
  }
  return twice / 2;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Unit vector along a segment (ux, uy) and its left-hand normal (nx, ny).
 */
export function wallFrame(s: Segment) {
  const length = distance(s.a, s.b) || 1;
  const ux = (s.b.x - s.a.x) / length;
  const uy = (s.b.y - s.a.y) / length;
  return { ux, uy, nx: -uy, ny: ux };
}
