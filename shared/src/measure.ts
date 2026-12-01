/**
 * ---------------------------------------------------------------------------------------------------
 * measure.ts
 *
 * The measuring flow: which slots exist, in what order Dana fills them, and how far a closed outline
 * is out once the closing wall is measured.
 *
 * @module shared/measure
 * ---------------------------------------------------------------------------------------------------
 */

import { featureNames } from './features';
import { area, closure, featureFits, perimeter, segments } from './geometry';
import {
  DETAIL_FIELDS,
  type Dimension,
  type DimensionTarget,
  type Feature,
  type FeatureKind,
  type Layout,
} from './model';
import { SQ_UM_PER_SQ_FT, inches, type SqUm, type Um } from './units';

/**
 * ---------------------------------------------------------------------------------------------------
 * The two measurements that fix a feature's position and size, in the order Dana takes them.
 */
// Width first: it is the thing Dana is looking at. Then where it sits.
const BASIC_FIELDS: Record<FeatureKind, string[]> = {
  door: ['width', 'offset'],
  window: ['width', 'offset'],
  opening: ['width', 'offset'],
  step: ['width', 'offset'],
  post: ['dx', 'dy'],
};

/**
 * ---------------------------------------------------------------------------------------------------
 * Extras for quoting and cut lists; measured only when they matter for the job.
 */
const OPTIONAL_FIELDS: Record<FeatureKind, string[]> = {
  door: ['height'],
  window: ['sill', 'height'],
  opening: [],
  step: ['rise', 'run'],
  post: ['size'],
};

/**
 * ---------------------------------------------------------------------------------------------------
 * Typical values offered as the next reading until measured.
 */
const OPTIONAL_ESTIMATE: Record<string, Um> = {
  height: inches(80),
  sill: inches(36),
  rise: inches(7),
  run: inches(11),
  size: inches(3.5), // a nominal 4x4 post
};

/**
 * ---------------------------------------------------------------------------------------------------
 * How each field is named in a slot label.
 */
// Labels refer to what the canvas shows: the yellow corner and the dimension line.
const FIELD_LABEL: Record<string, string> = {
  width: 'width',
  offset: 'from the yellow corner',
  dx: 'along the wall from the yellow corner',
  dy: 'out from that wall',
  height: 'height',
  sill: 'sill height',
  rise: 'rise',
  run: 'run (tread depth)',
  size: 'size',
};

/**
 * ---------------------------------------------------------------------------------------------------
 * Largest closure error that is normal tape slop.
 */
const CLOSURE_OK_UM = inches(0.25);

/**
 * ---------------------------------------------------------------------------------------------------
 * Largest closure error that is only worth a second look; anything beyond means re-measure.
 */
const CLOSURE_WARN_UM = inches(1);

/**
 * ---------------------------------------------------------------------------------------------------
 * One value waiting to be measured: a wall, the closing wall, or one field of a feature.
 */
export interface Slot {
  target: DimensionTarget;

  /** Stable key for React lists and "which slot is armed". */
  key: string;
  label: string;

  /** What the slot shows until measured (sketch or computed length). */
  estimateUm: Um;
  value: Um | null;

  /** The stored measurement with its provenance (source, device, time, who), if any. */
  dim: Dimension | null;

  /** Nice to have (door height, sill, post size…): never auto-armed, never blocks "ready to quote". */
  optional: boolean;

  /** Fine detail measured with calipers by default, and shown to 1/32" / 0.01 mm. */
  detail: boolean;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * How far off a closed outline is: within tape slop, worth a second look, or re-measure.
 */
export type ClosureLevel = 'ok' | 'warn' | 'bad';

/**
 * ---------------------------------------------------------------------------------------------------
 * A closure error and how serious it is.
 */
export interface ClosureCheck {
  errorUm: Um;
  level: ClosureLevel;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * The numbers an estimator reads first, from {@link layoutSummary}.
 */
export interface LayoutSummaryNumbers {
  /** Linear length: fences and trim. Uses measured lengths where taken, sketch estimates otherwise. */
  perimeterUm: Um;

  /** Square feet for closed shapes (decks, floors); null for an open line. */
  areaSqFt: number | null;

  /** The same area in µm², for formatting in either unit system. */
  areaSqUm: SqUm | null;
  closure: ClosureCheck | null;
  measured: number;
  total: number;

  /** Unresolved comments: an open question also means "not ready to quote". */
  openComments: number;

  /** Features that no longer fit their wall after a re-measure (flagged, never moved). */
  misfitIds: string[];

  /**
   * Safe to quote from: something drawn, every required measurement taken, no open questions,
   * no feature hanging off its wall, and the shape closes to within an inch.
   */
  readyToQuote: boolean;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns a stable string key for a measurable slot, e.g. `wall:w1` or `feature:d1:width`.
 */
export function targetKey(target: DimensionTarget): string {
  switch (target.kind) {
    case 'wall':
      return `wall:${target.wallId}`;
    case 'closing':
      return 'closing';
    case 'feature':
      return `feature:${target.featureId}:${target.field}`;
  }
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns every measurable slot, in walking order: drawn walls, then the closing wall, then each
 * feature's basic measurements followed by its optional extras.
 */
export function measureSlots(layout: Layout): Slot[] {
  const outlineSegments = segments(layout.outline);
  const total = outlineSegments.length;
  const wallSlots: Slot[] = outlineSegments.map((s, i) => {
    const target: DimensionTarget = s.closing ? { kind: 'closing' } : { kind: 'wall', wallId: s.wallId };
    const dim = s.closing
      ? layout.outline.closingLength
      : (layout.outline.walls.find((w) => w.id === s.wallId)?.length ?? null);
    return {
      target,
      key: targetKey(target),
      label: s.closing ? `Last wall · back to start (${i + 1} of ${total})` : `Wall ${i + 1} of ${total}`,
      estimateUm: Math.round(s.length),
      value: dim?.value ?? null,
      dim,
      optional: false,
      detail: false,
    };
  });

  // Features come in the order they were added.
  const names = featureNames(layout);
  const featureSlots: Slot[] = Object.values(layout.features).flatMap((f) =>
    [...BASIC_FIELDS[f.kind], ...OPTIONAL_FIELDS[f.kind]].map((field) => {
      const target: DimensionTarget = { kind: 'feature', featureId: f.id, field };
      const dim = featureDimension(f, field);
      const optional = OPTIONAL_FIELDS[f.kind].includes(field);
      return {
        target,
        key: targetKey(target),
        label: `${names[f.id]} · ${FIELD_LABEL[field]}`,
        estimateUm: optional ? (OPTIONAL_ESTIMATE[field] ?? 0) : Math.abs(sketchFor(f, field)),
        value: dim?.value ?? null,
        dim: dim ?? null,
        optional,
        detail: DETAIL_FIELDS.has(field),
      };
    }),
  );
  return [...wallSlots, ...featureSlots];
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the next empty required slot after `afterKey` (wrapping round), or null when everything
 * required is measured.
 *
 * @remarks Optional extras are never auto-armed; Dana picks them when they matter.
 */
export function nextUnmeasured(slots: Slot[], afterKey?: string | null): Slot | null {
  const start = afterKey ? slots.findIndex((s) => s.key === afterKey) + 1 : 0;
  for (let i = 0; i < slots.length; i++) {
    const s = slots[(start + i) % slots.length]!;
    if (s.value === null && !s.optional) return s;
  }
  return null;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Counts measured and total required slots; optional extras never hold up a quote.
 */
export function requiredProgress(slots: Slot[]): { measured: number; total: number } {
  const required = slots.filter((s) => !s.optional);
  return { measured: required.filter((s) => s.value !== null).length, total: required.length };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Grades a closure error: within 1/4" is normal tape slop, up to 1" is worth a second look, and
 * beyond that, re-measure.
 */
export function closureLevel(errorUm: Um): ClosureLevel {
  const magnitude = Math.abs(errorUm);
  if (magnitude <= CLOSURE_OK_UM) return 'ok';
  if (magnitude <= CLOSURE_WARN_UM) return 'warn';
  return 'bad';
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the closure error of a closed outline whose closing wall is measured, or null if it cannot
 * be judged yet.
 */
export function closureCheck(layout: Layout): ClosureCheck | null {
  const c = closure(layout.outline);
  if (!c || c.error === null) return null;
  return { errorUm: c.error, level: closureLevel(c.error) };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Summarises what an estimator needs first: size, how trustworthy it is, and what is still missing.
 */
export function layoutSummary(layout: Layout): LayoutSummaryNumbers {
  const slots = measureSlots(layout);
  const areaSqUm = area(layout.outline);
  const progress = requiredProgress(slots);
  const closureResult = closureCheck(layout);
  const openComments = Object.values(layout.comments ?? {}).filter((c) => !c.resolved).length;
  const misfitIds = Object.values(layout.features)
    .filter((f) => !featureFits(layout, f))
    .map((f) => f.id);
  return {
    perimeterUm: perimeter(layout.outline),
    areaSqFt: areaSqUm === null ? null : areaSqUm / SQ_UM_PER_SQ_FT,
    areaSqUm,
    closure: closureResult,
    ...progress,
    openComments,
    misfitIds,
    readyToQuote:
      progress.total > 0 &&
      progress.measured === progress.total &&
      openComments === 0 &&
      misfitIds.length === 0 &&
      closureResult?.level !== 'bad',
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the stored dimension for one field of a feature, if the feature has that field.
 */
function featureDimension(f: Feature, field: string): Dimension | undefined {
  return (f as Record<string, unknown>)[field] as Dimension | undefined;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the sketch value behind a basic field: a post's along/out distances, or a wall feature's
 * offset/width.
 */
function sketchFor(f: Feature, field: string): Um {
  if (f.kind === 'post') return field === 'dx' ? f.sketch.dx : f.sketch.dy;
  return field === 'offset' ? f.sketch.offset : f.sketch.width;
}
