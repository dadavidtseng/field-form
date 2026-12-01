/**
 * ---------------------------------------------------------------------------------------------------
 * describe.ts
 *
 * Pure functions that turn a space into what Claude reads, and Claude's words back into ids. Kept
 * free of I/O so they are unit-tested without a server.
 *
 * @module mcp/describe
 * ---------------------------------------------------------------------------------------------------
 */

import {
  featureNames,
  formatArea,
  formatLength,
  layoutSummary,
  measureSlots,
  type CommentTarget,
  type Layout,
  type LayoutSummary,
  type Slot,
  type UnitSystem,
  type Um,
} from '@field-form/shared';

/**
 * ---------------------------------------------------------------------------------------------------
 * What each feature measurement means, for a reader who cannot see the app's corner marker.
 */
const MEASUREMENT_NAME: Record<string, string> = {
  width: 'width',
  offset: 'offset from the wall corner',
  dx: 'along the wall from its start corner',
  dy: 'out from that wall',
  height: 'height',
  sill: 'sill height',
  rise: 'rise',
  run: 'run (tread depth)',
  size: 'size',
};

/**
 * ---------------------------------------------------------------------------------------------------
 * Finds a space by exact id, else by name (case-insensitive, partial).
 *
 * @throws If nothing matches, or more than one space does: ambiguity is an error, not a guess.
 */
export function findSpace(spaces: LayoutSummary[], query: string): LayoutSummary {
  const exact = spaces.find((s) => s.id === query);
  if (exact) return exact;
  const needle = query.trim().toLowerCase();
  const byName = spaces.filter((s) => s.name.toLowerCase().includes(needle));
  if (byName.length === 1) return byName[0]!;
  if (byName.length === 0) throw new Error(`No space matches "${query}". Use list_spaces to see them.`);
  throw new Error(`"${query}" matches ${byName.length} spaces: ${byName.map((s) => `"${s.name}"`).join(', ')}.`);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Describes everything an estimator needs about one space, in plain values Claude can reason about.
 */
export function describeSpace(layout: Layout, system: UnitSystem = 'imperial') {
  const slots = measureSlots(layout);
  const names = featureNames(layout);
  const summary = layoutSummary(layout);

  // Short names Claude can say back to add_comment: "Wall 2", "Last wall", "Door 1".
  const walls = slots
    .filter((s) => s.target.kind !== 'feature')
    .map((s, i) => ({
      id: s.target.kind === 'wall' ? s.target.wallId : layout.outline.closingWallId,
      name: s.target.kind === 'closing' ? 'Last wall' : `Wall ${i + 1}`,
      ...describeSlot(s, system),
    }));
  const features = Object.values(layout.features).map((f) => ({
    id: f.id,
    name: names[f.id],
    kind: f.kind,
    ...(f.kind === 'post'
      ? { fromCornerOf: walls.find((w) => w.id === f.cornerWallId)?.name }
      : {
          onWall: walls.find((w) => w.id === f.wallId)?.name,
          offsetMeasuredFrom: f.from === 'end' ? 'end corner of the wall' : 'start corner of the wall',
        }),
    measurements: slots
      .filter((s) => s.target.kind === 'feature' && s.target.featureId === f.id)
      .map((s) => describeSlot(s, system)),
  }));
  const targetName = (target: CommentTarget) =>
    !target
      ? 'whole space'
      : target.kind === 'wall'
        ? walls.find((w) => w.id === target.wallId)?.name
        : names[target.featureId];

  return {
    name: layout.name,
    shape: layout.outline.closingWallId ? 'closed shape' : 'open line',
    units: system === 'imperial' ? 'feet-inches' : 'millimetres',
    [summary.areaSqUm === null ? 'length' : 'perimeter']: formatOptional(summary.perimeterUm, system),
    ...(summary.areaSqUm !== null ? { area: formatArea(summary.areaSqUm, system) } : {}),
    ...(summary.closure
      ? {
          closureError: formatOptional(Math.abs(summary.closure.errorUm), system),
          closureCheck: summary.closure.level,
        }
      : {}),
    progress: `${summary.measured} of ${summary.total} required measurements taken`,
    readyToQuote: summary.readyToQuote,
    ...(summary.misfitIds.length ? { doesNotFit: summary.misfitIds.map((id) => names[id]) } : {}),
    stillToMeasure: [
      ...walls.filter((w) => w.value === null).map((w) => w.name),
      ...features.flatMap((f) =>
        f.measurements.filter((m) => m.value === null && !m.optional).map((m) => `${f.name} ${m.measurement}`),
      ),
    ],
    walls,
    features,
    comments: Object.values(layout.comments ?? {}).map((c) => ({
      id: c.id,
      on: targetName(c.target),
      tag: c.tag,
      text: c.text,
      by: c.by,
      at: new Date(c.at).toISOString(),
      resolved: c.resolved,
    })),
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Resolves what a comment should be pinned to, from an id or a name Claude read in get_space
 * ("Wall 2", "Door 1", "Last wall").
 *
 * @param target - The id or name; omit it (or say "space") for the whole space.
 * @throws If no wall or feature has that id or name.
 */
export function resolveTarget(layout: Layout, target: string | undefined): CommentTarget {
  if (!target || /^(space|whole space|this space)$/i.test(target.trim())) return null;
  const trimmed = target.trim();
  const closingId = layout.outline.closingWallId;
  if (layout.outline.walls.some((w) => w.id === trimmed) || trimmed === closingId) {
    return { kind: 'wall', wallId: trimmed };
  }
  if (layout.features[trimmed]) return { kind: 'feature', featureId: trimmed };

  const lower = trimmed.toLowerCase();
  const names = featureNames(layout);
  const featureId = Object.keys(names).find((id) => names[id]!.toLowerCase() === lower);
  if (featureId) return { kind: 'feature', featureId };

  const wallNumberText = /^wall\s+(\d+)$/i.exec(trimmed)?.[1];
  const segmentCount = layout.outline.walls.length + (closingId ? 1 : 0);
  if (wallNumberText) {
    const wallNumber = Number(wallNumberText);
    if (wallNumber >= 1 && wallNumber <= layout.outline.walls.length) {
      return { kind: 'wall', wallId: layout.outline.walls[wallNumber - 1]!.id };
    }
    if (closingId && wallNumber === segmentCount) return { kind: 'wall', wallId: closingId };
  }
  if (closingId && /^(last wall|closing wall)/i.test(trimmed)) return { kind: 'wall', wallId: closingId };
  throw new Error(`No wall or feature called "${target}" in this space. Use get_space to see the names.`);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Describes one measurement: what it is, its value or sketch estimate, and where the value came from.
 */
function describeSlot(slot: Slot, system: UnitSystem) {
  return {
    measurement: slot.target.kind === 'feature' ? (MEASUREMENT_NAME[slot.target.field] ?? slot.target.field) : 'length',
    value: formatOptional(slot.value, system, slot.detail),
    ...(slot.value === null ? { sketchEstimate: formatOptional(slot.estimateUm, system, slot.detail) } : {}),
    ...(slot.dim?.source
      ? {
          source: slot.dim.source,
          device: slot.dim.device,
          capturedAt: slot.dim.capturedAt ? new Date(slot.dim.capturedAt).toISOString() : undefined,
        }
      : {}),
    ...(slot.optional ? { optional: true } : {}),
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Formats a length, passing null through for an unmeasured value.
 */
function formatOptional(um: Um | null, system: UnitSystem, detail = false): string | null {
  return um === null ? null : formatLength(um, system, detail);
}
