/**
 * ---------------------------------------------------------------------------------------------------
 * features.ts
 *
 * Placing features from a single tap. The tap only sets a sketch position; the real offset and width
 * come from measurements, exactly like sketched walls.
 *
 * @module shared/features
 * ---------------------------------------------------------------------------------------------------
 */

import { distance, segmentFor, segments, wallFrame, type Point, type Segment } from './geometry';
import { EMPTY_DIMENSION, type FeatureKind, type Layout, type PostFeature, type WallFeature } from './model';
import { inches, type Um } from './units';

/**
 * ---------------------------------------------------------------------------------------------------
 * The kinds of feature that sit in a wall: door, window, opening or step.
 */
export type WallFeatureKind = WallFeature['kind'];

/**
 * ---------------------------------------------------------------------------------------------------
 * Typical sizes, so a new feature is drawn plausibly before it is measured.
 */
const DEFAULT_WIDTH: Record<WallFeatureKind, Um> = {
  door: inches(36),
  window: inches(48),
  opening: inches(36),
  step: inches(48),
};

/**
 * ---------------------------------------------------------------------------------------------------
 * Display names, numbered per kind by {@link featureNames}.
 */
const KIND_NAME: Record<FeatureKind, string> = {
  door: 'Door',
  window: 'Window',
  opening: 'Opening',
  step: 'Step',
  post: 'Post',
};

const SNAP_UM = inches(1);

/**
 * ---------------------------------------------------------------------------------------------------
 * Places a door, window, opening or step centred on where the wall was tapped (or mid-wall), clamped
 * so it stays on the wall.
 *
 * @param at - The tap position; omit it to centre the feature on the wall.
 * @returns The feature, or null if the wall no longer exists.
 */
export function placeWallFeature(
  layout: Layout,
  wallId: string,
  kind: WallFeatureKind,
  id: string,
  at?: Point,
): WallFeature | null {
  const s = segmentFor(layout.outline, wallId);
  if (!s) return null;
  const { ux, uy } = wallFrame(s);
  const length = segmentLength(s);
  const width = Math.min(DEFAULT_WIDTH[kind], Math.round(length));
  const along = at ? (at.x - s.a.x) * ux + (at.y - s.a.y) * uy : length / 2;
  const start = Math.min(Math.max(0, snapToInch(along - width / 2)), Math.max(0, Math.floor(length - width)));

  // Measure from whichever corner is nearer: nobody walks to the far end of a wall to tape a door.
  const fromEnd = start + width / 2 > length / 2;
  const offset = fromEnd ? Math.max(0, Math.round(length - start - width)) : start;
  return {
    id,
    kind,
    wallId,
    from: fromEnd ? 'end' : 'start',
    offset: EMPTY_DIMENSION,
    width: EMPTY_DIMENSION,
    sketch: { offset, width },
  } as WallFeature;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Places a post at the tap, anchored to the nearest corner it lies "ahead" of. Its position is
 * expressed as the two distances Dana will measure: along that wall, and out from it.
 *
 * @returns The post, or null if nothing has been drawn yet.
 */
export function placePost(layout: Layout, at: Point, id: string): PostFeature | null {
  const candidates = segments(layout.outline).map((s) => {
    const { ux, uy, nx, ny } = wallFrame(s);
    const along = (at.x - s.a.x) * ux + (at.y - s.a.y) * uy;
    const out = (at.x - s.a.x) * nx + (at.y - s.a.y) * ny;
    return { s, along, out, toCorner: distance(at, s.a) };
  });
  if (!candidates.length) return null;

  // Prefer corners the post is in front of, so "along the wall" is a positive tape reading.
  const ahead = candidates.filter((c) => c.along >= 0);
  const best = (ahead.length ? ahead : candidates).reduce((nearest, c) =>
    c.toCorner < nearest.toCorner ? c : nearest,
  );
  return {
    id,
    kind: 'post',
    cornerWallId: best.s.wallId,
    dx: EMPTY_DIMENSION,
    dy: EMPTY_DIMENSION,
    sketch: { dx: Math.max(0, snapToInch(best.along)), dy: snapToInch(best.out) },
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Names every feature, e.g. "Door 2", numbered per kind in the order the features were added.
 *
 * @returns Names keyed by feature id.
 */
export function featureNames(layout: Layout): Record<string, string> {
  const counts: Partial<Record<FeatureKind, number>> = {};
  const names: Record<string, string> = {};
  for (const f of Object.values(layout.features)) {
    counts[f.kind] = (counts[f.kind] ?? 0) + 1;
    names[f.id] = `${KIND_NAME[f.kind]} ${counts[f.kind]}`;
  }
  return names;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Straight-line length between a segment's corners, never zero (so it is safe to divide by).
 */
function segmentLength(s: Segment): number {
  return distance(s.a, s.b) || 1;
}

/**
 * ---------------------------------------------------------------------------------------------------
 */
function snapToInch(value: number): number {
  return Math.round(value / SNAP_UM) * SNAP_UM;
}
