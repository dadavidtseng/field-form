/**
 * ---------------------------------------------------------------------------------------------------
 * targets.ts
 *
 * What comments are pinned to: the target for the current selection, the comments on a target, and
 * where to draw each open-comment badge.
 *
 * @module app/comments/targets
 * ---------------------------------------------------------------------------------------------------
 */

import {
  outwardNormal,
  postPosition,
  segmentFor,
  wallFeatureSpan,
  type Comment,
  type CommentTarget,
  type DimensionTarget,
  type Layout,
  type Point,
} from '@field-form/shared';

/**
 * ---------------------------------------------------------------------------------------------------
 * Posts are already inside the space, so their badge simply sits up and to the right.
 */
const DIAGONAL: Point = { x: Math.SQRT1_2, y: Math.SQRT1_2 };

/**
 * ---------------------------------------------------------------------------------------------------
 * One open-comment badge to draw on the canvas.
 */
export interface Pin {
  key: string;

  /** World µm. */
  at: Point;
  count: number;

  /** Unit direction (world) to place the badge: into the space, away from labels and guides outside. */
  inward: Point;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the comment target for whatever is armed or selected (a measurement belongs to its wall or
 * feature).
 */
export function commentTargetFor(layout: Layout, armed: DimensionTarget | null): CommentTarget {
  if (!armed) return null;
  if (armed.kind === 'wall') return { kind: 'wall', wallId: armed.wallId };
  if (armed.kind === 'closing')
    return layout.outline.closingWallId ? { kind: 'wall', wallId: layout.outline.closingWallId } : null;
  return { kind: 'feature', featureId: armed.featureId };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the comments pinned to one target, newest first.
 */
export function commentsOn(layout: Layout, target: CommentTarget): Comment[] {
  return Object.values(layout.comments ?? {})
    .filter((comment) => sameTarget(comment.target, target))
    .sort((a, b) => b.at - a.at);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns one badge per wall or feature with open comments, at its middle. Space-wide comments have
 * no pin.
 */
export function pinsFor(layout: Layout): Pin[] {
  const counts = new Map<string, { target: NonNullable<CommentTarget>; count: number }>();
  for (const comment of Object.values(layout.comments ?? {})) {
    if (comment.resolved || !comment.target) continue;
    const target = comment.target;
    const key = target.kind === 'wall' ? `w:${target.wallId}` : `f:${target.featureId}`;
    counts.set(key, { target, count: (counts.get(key)?.count ?? 0) + 1 });
  }
  const inwardFrom = (wallId: string): Point => {
    const out = outwardNormal(layout.outline, wallId);
    return out ? { x: -out.x, y: -out.y } : DIAGONAL;
  };
  const pins: Pin[] = [];
  for (const [key, { target, count }] of counts) {
    let at: Point | null = null;
    let inward = DIAGONAL;
    if (target.kind === 'wall') {
      const segment = segmentFor(layout.outline, target.wallId);
      if (segment) at = { x: (segment.a.x + segment.b.x) / 2, y: (segment.a.y + segment.b.y) / 2 };
      inward = inwardFrom(target.wallId);
    } else {
      const feature = layout.features[target.featureId];
      if (feature?.kind === 'post') at = postPosition(layout, feature);
      else if (feature) {
        const span = wallFeatureSpan(layout, feature);
        if (span) at = { x: (span.a.x + span.b.x) / 2, y: (span.a.y + span.b.y) / 2 };
        inward = inwardFrom(feature.wallId);
      }
    }
    if (at) pins.push({ key, at, count, inward });
  }
  return pins;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns whether two comment targets point at the same wall, feature, or the whole space.
 */
function sameTarget(a: CommentTarget, b: CommentTarget): boolean {
  if (a === null || b === null) return a === b;
  if (a.kind === 'wall' && b.kind === 'wall') return a.wallId === b.wallId;
  return a.kind === 'feature' && b.kind === 'feature' && a.featureId === b.featureId;
}
