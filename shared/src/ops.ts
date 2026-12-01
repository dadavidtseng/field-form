/**
 * ---------------------------------------------------------------------------------------------------
 * ops.ts
 *
 * Ops are the only way a layout changes. The same pure reducer runs on the device
 * (optimistically) and on the server (authoritatively), so they cannot disagree.
 *
 * @module shared/ops
 * ---------------------------------------------------------------------------------------------------
 */

import { z } from 'zod';
import {
  Comment,
  Dimension,
  DimensionTarget,
  EMPTY_DIMENSION,
  FEATURE_FIELDS,
  Feature,
  Id,
  LayoutKind,
  Wall,
  featureDimension,
  isWallFeature,
  type Layout,
  type LayoutDoc,
} from './model';

/**
 * ---------------------------------------------------------------------------------------------------
 * A layout name as typed: trimmed, never empty.
 */
const Name = z.string().trim().min(1).max(120);

/**
 * ---------------------------------------------------------------------------------------------------
 * Every op except `batch`, one schema per kind of change.
 */
const baseOps = [
  z.object({ t: z.literal('layout.create'), name: Name, kind: LayoutKind }),
  z.object({ t: z.literal('layout.rename'), name: Name }),
  z.object({ t: z.literal('layout.archive'), archived: z.boolean() }),
  z.object({ t: z.literal('wall.add'), wall: Wall, index: z.number().int().nonnegative().optional() }),
  z.object({
    t: z.literal('wall.update'),
    id: Id,
    patch: Wall.pick({ turnDeg: true, sketchUm: true }).partial(),
  }),
  z.object({ t: z.literal('wall.remove'), id: Id }),
  z.object({ t: z.literal('outline.close'), closingWallId: Id, closingLength: Dimension.optional() }),
  z.object({ t: z.literal('outline.open') }),
  z.object({ t: z.literal('feature.add'), feature: Feature }),
  z.object({ t: z.literal('feature.remove'), id: Id }),
  z.object({ t: z.literal('dimension.set'), target: DimensionTarget, dim: Dimension }),
  z.object({ t: z.literal('comment.add'), comment: Comment }),
  z.object({ t: z.literal('comment.resolve'), id: Id, resolved: z.boolean() }),

  /** Only ever sent as the undo of `comment.add`. */
  z.object({ t: z.literal('comment.remove'), id: Id }),
] as const;

/**
 * ---------------------------------------------------------------------------------------------------
 * One change that is not a batch. A batch holds only these, so batches never nest.
 */
export const BaseOp = z.discriminatedUnion('t', [...baseOps]);
export type BaseOp = z.infer<typeof BaseOp>;

/**
 * ---------------------------------------------------------------------------------------------------
 * One user action = one op. A batch applies all of its ops or none, and undoes as one step.
 */
export const Op = z.discriminatedUnion('t', [
  ...baseOps,
  z.object({ t: z.literal('batch'), ops: z.array(BaseOp).max(500) }),
]);
export type Op = z.infer<typeof Op>;

/**
 * ---------------------------------------------------------------------------------------------------
 * A domain precondition failed. Maps to the `conflict` rejection code.
 */
export class OpError extends Error {
  readonly code = 'conflict' as const;
  constructor(message: string) {
    super(message);
    this.name = 'OpError';
  }
}

/**
 * ---------------------------------------------------------------------------------------------------
 * The result of applying an op, with the op that undoes it.
 */
export interface Applied {
  doc: LayoutDoc;

  /** Applying this op to `doc` restores the previous document. Undo sends it as a new op. */
  inverse: Op;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Applies an op to a document and returns the new document with the op that undoes it.
 *
 * @remarks
 * Pure: never mutates `doc`. Throws OpError on a failed precondition, in which case the
 * caller still holds the untouched previous document, which is what makes batches atomic.
 */
export function applyWithInverse(doc: LayoutDoc, op: Op): Applied {
  if (op.t === 'batch') {
    let current = doc;
    const inverse: BaseOp[] = [];
    for (const step of op.ops) {
      const applied = applyBase(current, step);
      current = applied.doc;
      inverse.unshift(...applied.inverse); // undo in reverse order
    }
    return { doc: current, inverse: { t: 'batch', ops: inverse } };
  }
  const applied = applyBase(doc, op);
  const [only] = applied.inverse;
  return {
    doc: applied.doc,
    inverse: applied.inverse.length === 1 && only ? only : { t: 'batch', ops: applied.inverse },
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Applies an op and returns only the new document; see {@link applyWithInverse}.
 */
export const applyOp = (doc: LayoutDoc, op: Op): LayoutDoc => applyWithInverse(doc, op).doc;

/**
 * ---------------------------------------------------------------------------------------------------
 * The result of applying one non-batch op. Its inverse may take several ops, e.g. a removed wall
 * and the features and comments that went with it.
 */
interface BaseApplied {
  doc: Layout;
  inverse: BaseOp[];
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Applies one non-batch op, checking its preconditions first.
 */
function applyBase(doc: LayoutDoc, op: BaseOp): BaseApplied {
  if (op.t === 'layout.create') {
    if (doc) throw new OpError('Layout already exists');
    return {
      doc: {
        name: op.name,
        kind: op.kind,
        archived: false,
        comments: {},
        outline: { walls: [], closingWallId: null, closingLength: EMPTY_DIMENSION },
        features: {},
      },
      inverse: [], // layouts are never removed by undo
    };
  }
  if (!doc) throw new OpError('Layout does not exist yet');
  const { outline } = doc;

  switch (op.t) {
    case 'layout.rename':
      return { doc: { ...doc, name: op.name }, inverse: [{ t: 'layout.rename', name: doc.name }] };

    case 'layout.archive':
      return {
        doc: { ...doc, archived: op.archived },
        inverse: [{ t: 'layout.archive', archived: doc.archived ?? false }],
      };

    case 'wall.add': {
      if (hasWall(doc, op.wall.id)) throw new OpError(`Wall ${op.wall.id} already exists`);
      const index = op.index ?? outline.walls.length;
      if (index > outline.walls.length) throw new OpError('Wall index out of range');
      const walls = [...outline.walls];
      walls.splice(index, 0, op.wall);
      return { doc: withOutline(doc, { walls }), inverse: [{ t: 'wall.remove', id: op.wall.id }] };
    }

    case 'wall.update': {
      const wall = findWall(doc, op.id);
      const before = Object.fromEntries(
        Object.keys(op.patch).map((key) => [key, wall[key as keyof typeof op.patch]]),
      ) as typeof op.patch;
      const walls = outline.walls.map((w) => (w.id === op.id ? { ...w, ...op.patch } : w));
      return { doc: withOutline(doc, { walls }), inverse: [{ t: 'wall.update', id: op.id, patch: before }] };
    }

    case 'wall.remove': {
      const index = outline.walls.findIndex((w) => w.id === op.id);
      const wall = outline.walls[index];
      if (!wall) throw new OpError(`Wall ${op.id} does not exist`);
      const { kept, removed } = detachFeatures(doc, op.id);
      const detached = detachComments(doc, op.id, removed);
      return {
        doc: { ...withOutline(detached.doc, { walls: outline.walls.filter((w) => w.id !== op.id) }), features: kept },
        // Restore the wall at the same position, then everything that was attached to it.
        inverse: [
          { t: 'wall.add', wall, index },
          ...removed.map((f) => ({ t: 'feature.add', feature: f }) as const),
          ...detached.inverse,
        ],
      };
    }

    case 'outline.close': {
      if (outline.closingWallId) throw new OpError('Outline is already closed');
      if (outline.walls.length < 2) throw new OpError('Draw at least two walls before closing');
      if (hasWall(doc, op.closingWallId)) throw new OpError(`Wall ${op.closingWallId} already exists`);
      return {
        doc: withOutline(doc, { closingWallId: op.closingWallId, closingLength: op.closingLength ?? EMPTY_DIMENSION }),
        inverse: [{ t: 'outline.open' }],
      };
    }

    case 'outline.open': {
      const id = outline.closingWallId;
      if (!id) throw new OpError('Outline is not closed');
      const { kept, removed } = detachFeatures(doc, id);
      const detached = detachComments(doc, id, removed);
      return {
        doc: { ...withOutline(detached.doc, { closingWallId: null, closingLength: EMPTY_DIMENSION }), features: kept },
        inverse: [
          { t: 'outline.close', closingWallId: id, closingLength: outline.closingLength },
          ...removed.map((f) => ({ t: 'feature.add', feature: f }) as const),
          ...detached.inverse,
        ],
      };
    }

    case 'feature.add': {
      const f = op.feature;
      if (doc.features[f.id]) throw new OpError(`Feature ${f.id} already exists`);
      if (!hasWall(doc, anchorWallId(f))) throw new OpError(`Cannot add ${f.kind}: its wall was deleted`);
      return {
        doc: { ...doc, features: { ...doc.features, [f.id]: f } },
        inverse: [{ t: 'feature.remove', id: f.id }],
      };
    }

    case 'feature.remove': {
      const f = doc.features[op.id];
      if (!f) throw new OpError(`Feature ${op.id} does not exist`);
      const { [op.id]: _removed, ...features } = doc.features;
      const detached = detachComments(doc, null, [f]);
      return { doc: { ...detached.doc, features }, inverse: [{ t: 'feature.add', feature: f }, ...detached.inverse] };
    }

    case 'comment.add': {
      const c = op.comment;
      const comments = doc.comments ?? {};
      if (comments[c.id]) throw new OpError(`Comment ${c.id} already exists`);
      if (c.target?.kind === 'wall' && !hasWall(doc, c.target.wallId)) {
        throw new OpError("Can't comment: that wall was deleted");
      }
      if (c.target?.kind === 'feature' && !doc.features[c.target.featureId]) {
        throw new OpError("Can't comment: that feature was deleted");
      }
      return { doc: { ...doc, comments: { ...comments, [c.id]: c } }, inverse: [{ t: 'comment.remove', id: c.id }] };
    }

    case 'comment.resolve': {
      const c = doc.comments?.[op.id];
      if (!c) throw new OpError(`Comment ${op.id} does not exist`);
      return {
        doc: { ...doc, comments: { ...doc.comments, [op.id]: { ...c, resolved: op.resolved } } },
        inverse: [{ t: 'comment.resolve', id: op.id, resolved: c.resolved }],
      };
    }

    case 'comment.remove': {
      const c = doc.comments?.[op.id];
      if (!c) throw new OpError(`Comment ${op.id} does not exist`);
      const { [op.id]: _removed, ...comments } = doc.comments ?? {};
      return { doc: { ...doc, comments }, inverse: [{ t: 'comment.add', comment: c }] };
    }

    case 'dimension.set': {
      const before = readDimension(doc, op.target);
      return {
        doc: writeDimension(doc, op.target, op.dim),
        inverse: [{ t: 'dimension.set', target: op.target, dim: before }],
      };
    }
  }
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Helpers
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns a copy of the layout with part of its outline replaced.
 */
function withOutline(doc: Layout, patch: Partial<Layout['outline']>): Layout {
  return { ...doc, outline: { ...doc.outline, ...patch } };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * True for any drawn wall or the closing wall.
 */
function hasWall(doc: Layout, id: string): boolean {
  return doc.outline.closingWallId === id || doc.outline.walls.some((w) => w.id === id);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns a drawn wall by id, or throws OpError. The closing wall is not a drawn wall.
 */
function findWall(doc: Layout, id: string): Wall {
  const wall = doc.outline.walls.find((w) => w.id === id);
  if (!wall) throw new OpError(`Wall ${id} does not exist`);
  return wall;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the wall a feature hangs on: its own wall, or the wall that starts at a post's corner.
 */
function anchorWallId(f: Feature): string {
  return isWallFeature(f) ? f.wallId : f.cornerWallId;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Features anchored to a wall, or to the corner that wall starts at, go with it.
 */
function detachFeatures(doc: Layout, wallId: string) {
  const kept: Record<string, Feature> = {};
  const removed: Feature[] = [];
  for (const f of Object.values(doc.features)) {
    if (anchorWallId(f) === wallId) removed.push(f);
    else kept[f.id] = f;
  }
  return { kept, removed };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Comments pinned to a wall or features that are being removed go with them, so none is left
 * pointing at nothing (it could never be seen or resolved, and would block "ready to quote").
 * The inverse re-adds them after their targets.
 */
function detachComments(doc: Layout, wallId: string | null, features: Feature[]) {
  const removedFeatureIds = new Set(features.map((f) => f.id));
  const removed = Object.values(doc.comments ?? {}).filter(
    (c) =>
      (c.target?.kind === 'wall' && c.target.wallId === wallId) ||
      (c.target?.kind === 'feature' && removedFeatureIds.has(c.target.featureId)),
  );
  if (removed.length === 0) return { doc, inverse: [] as BaseOp[] };
  const comments = { ...doc.comments };
  for (const c of removed) delete comments[c.id];
  return {
    doc: { ...doc, comments },
    inverse: removed.map((c): BaseOp => ({ t: 'comment.add', comment: c })),
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns a feature by id after checking it has a field of that name, or throws OpError.
 */
function findFeatureWithField(doc: Layout, featureId: string, field: string): Feature {
  const f = doc.features[featureId];
  if (!f) throw new OpError(`Feature ${featureId} does not exist`);
  if (!(FEATURE_FIELDS[f.kind] as readonly string[]).includes(field)) {
    throw new OpError(`A ${f.kind} has no ${field} measurement`);
  }
  return f;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the dimension stored at a target, so `dimension.set` can record what to restore.
 */
function readDimension(doc: Layout, target: DimensionTarget): Dimension {
  switch (target.kind) {
    case 'wall':
      return findWall(doc, target.wallId).length;
    case 'closing':
      if (!doc.outline.closingWallId) throw new OpError('Outline is not closed');
      return doc.outline.closingLength;
    case 'feature': {
      const f = findFeatureWithField(doc, target.featureId, target.field);
      return featureDimension(f, target.field) ?? EMPTY_DIMENSION;
    }
  }
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns a copy of the layout with the dimension at a target replaced.
 */
function writeDimension(doc: Layout, target: DimensionTarget, dim: Dimension): Layout {
  switch (target.kind) {
    case 'wall':
      findWall(doc, target.wallId);
      return withOutline(doc, {
        walls: doc.outline.walls.map((w) => (w.id === target.wallId ? { ...w, length: dim } : w)),
      });
    case 'closing':
      return withOutline(doc, { closingLength: dim });
    case 'feature': {
      const f = findFeatureWithField(doc, target.featureId, target.field);
      return { ...doc, features: { ...doc.features, [f.id]: { ...f, [target.field]: dim } as Feature } };
    }
  }
}
