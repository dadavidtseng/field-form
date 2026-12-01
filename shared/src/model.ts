/**
 * ---------------------------------------------------------------------------------------------------
 * model.ts
 *
 * The layout domain model: walls, features, measurements and comments.
 *
 * Each zod schema here is also the wire format, so the server validates untrusted input against
 * exactly the types both sides compile against. All lengths are integer micrometres (µm).
 *
 * @module shared/model
 * ---------------------------------------------------------------------------------------------------
 */

import { z } from 'zod';

/**
 * ---------------------------------------------------------------------------------------------------
 * A stable id for a layout, wall, feature, comment, op or client.
 */
export const Id = z.string().min(1).max(64);

const LengthUm = z.number().int().nonnegative();

/**
 * ---------------------------------------------------------------------------------------------------
 * What is being laid out. It changes the wording and icons only, not the geometry.
 */
export const LayoutKind = z.enum(['room', 'deck', 'patio', 'fence', 'other']);
export type LayoutKind = z.infer<typeof LayoutKind>;

/**
 * ---------------------------------------------------------------------------------------------------
 * How a value was captured: by a Bluetooth tape, by calipers, or typed on the keypad.
 */
export const MeasurementSource = z.enum(['tape', 'caliper', 'manual']);
export type MeasurementSource = z.infer<typeof MeasurementSource>;

/**
 * ---------------------------------------------------------------------------------------------------
 * One measurable value and where it came from.
 *
 * @remarks
 * `value` stays null until measured; until then the drawing uses a sketch estimate kept
 * beside it. The provenance fields let the office see how much to trust each number.
 */
export const Dimension = z.object({
  value: LengthUm.nullable(),
  source: MeasurementSource.optional(),

  /** Name of the device that sent the reading, e.g. "Simulated tape". */
  device: z.string().max(64).optional(),

  /** When the value was captured, in milliseconds since the Unix epoch. */
  capturedAt: z.number().optional(),

  /** A display label for who captured it, e.g. "Field". */
  capturedBy: z.string().max(64).optional(),
});
export type Dimension = z.infer<typeof Dimension>;

/**
 * ---------------------------------------------------------------------------------------------------
 * An unmeasured dimension.
 */
export const EMPTY_DIMENSION: Dimension = { value: null };

/**
 * ---------------------------------------------------------------------------------------------------
 * One drawn wall.
 *
 * @remarks
 * Geometry is derived from the ordered walls, turtle-style: each wall turns relative to the previous
 * one, then runs for its measured length, or its sketch estimate until measured. So re-measuring wall
 * 3 moves every later corner automatically.
 */
export const Wall = z.object({
  id: Id,

  /**
   * Turn applied before this wall, in degrees, positive = left. The first wall's turn is its
   * absolute heading.
   */
  turnDeg: z.number().gt(-360).lt(360),
  length: Dimension,

  /** Length from the sketch, used until `length` is measured. */
  sketchUm: LengthUm.positive(),
});
export type Wall = z.infer<typeof Wall>;

/**
 * ---------------------------------------------------------------------------------------------------
 * The walls of one space, in drawing order.
 *
 * @remarks
 * The closing wall (last corner back to the start) is derived geometry, but it is a real, addressable
 * wall: it has a stable id so features can attach to it, and it can be measured.
 *
 * `closingWallId` is null while the outline is open (e.g. a fence).
 */
export const Outline = z.object({
  walls: z.array(Wall),
  closingWallId: Id.nullable(),
  closingLength: Dimension,
});
export type Outline = z.infer<typeof Outline>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Where a tap placed the feature; used for drawing until the real dimensions are measured.
 */
const WallSketch = z.object({ offset: LengthUm, width: LengthUm.positive() });

/**
 * ---------------------------------------------------------------------------------------------------
 * Fields shared by every feature that sits in a wall.
 */
const OnWall = {
  id: Id,
  wallId: Id,

  /** Which end of the wall `offset` is measured from: whichever corner was nearer when placed. */
  from: z.enum(['start', 'end']).optional(),
  offset: Dimension,
  width: Dimension,
  sketch: WallSketch,
};

/**
 * ---------------------------------------------------------------------------------------------------
 * Something marked on the layout. Doors, windows, openings and steps sit in a wall;
 * a post stands free, positioned from a corner.
 */
export const Feature = z.discriminatedUnion('kind', [
  z.object({ ...OnWall, kind: z.literal('door'), height: Dimension.optional() }),
  z.object({ ...OnWall, kind: z.literal('window'), sill: Dimension.optional(), height: Dimension.optional() }),
  z.object({ ...OnWall, kind: z.literal('opening') }),
  z.object({
    ...OnWall,
    kind: z.literal('step'),
    rise: Dimension.optional(),
    run: Dimension.optional(),
    count: z.number().int().positive().max(50).optional(),
  }),
  z.object({
    id: Id,
    kind: z.literal('post'),

    /** The corner is identified by the wall that starts there, never by index. */
    cornerWallId: Id,

    /** Distance along that wall from the corner. */
    dx: Dimension,

    /** Distance out from that wall, measured perpendicular to it. */
    dy: Dimension,
    size: Dimension.optional(),

    /** Tap position in the same frame; `dy` is signed (left of the wall is positive). */
    sketch: z.object({ dx: z.number().int(), dy: z.number().int() }),
  }),
]);
export type Feature = z.infer<typeof Feature>;
export type FeatureKind = Feature['kind'];

/**
 * ---------------------------------------------------------------------------------------------------
 * A feature that sits in a wall: door, window, opening or step.
 */
export type WallFeature = Exclude<Feature, { kind: 'post' }>;

/**
 * ---------------------------------------------------------------------------------------------------
 * A free-standing post.
 */
export type PostFeature = Extract<Feature, { kind: 'post' }>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Narrows a feature to one that sits in a wall.
 */
export const isWallFeature = (f: Feature): f is WallFeature => f.kind !== 'post';

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the stored dimension for one field of a feature, or undefined if it has none.
 */
export function featureDimension(f: Feature, field: string): Dimension | undefined {
  return (f as Record<string, unknown>)[field] as Dimension | undefined;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Dimension fields each feature kind may carry; ops reject any other field name.
 */
export const FEATURE_FIELDS = {
  door: ['offset', 'width', 'height'],
  window: ['offset', 'width', 'sill', 'height'],
  opening: ['offset', 'width'],
  step: ['offset', 'width', 'rise', 'run'],
  post: ['dx', 'dy', 'size'],
} as const satisfies Record<FeatureKind, readonly string[]>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Fields measured with calipers by default (fine detail rather than tape lengths).
 */
export const DETAIL_FIELDS: ReadonlySet<string> = new Set(['size']);

/**
 * ---------------------------------------------------------------------------------------------------
 * One-tap reasons, so the crew rarely has to type with gloves on.
 */
export const CommentTag = z.enum(['verify', 'obstruction', 'out_of_square', 'damage']);
export type CommentTag = z.infer<typeof CommentTag>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Which side wrote a comment.
 */
export const CommentAuthor = z.enum(['field', 'office']);
export type CommentAuthor = z.infer<typeof CommentAuthor>;

/**
 * ---------------------------------------------------------------------------------------------------
 * What a comment is pinned to; null means the space as a whole.
 */
export const CommentTarget = z
  .discriminatedUnion('kind', [
    z.object({ kind: z.literal('wall'), wallId: Id }),
    z.object({ kind: z.literal('feature'), featureId: Id }),
  ])
  .nullable();
export type CommentTarget = z.infer<typeof CommentTarget>;

/**
 * ---------------------------------------------------------------------------------------------------
 * A note between field and office. It needs a tag, some text, or both.
 */
export const Comment = z
  .object({
    id: Id,
    target: CommentTarget,
    tag: CommentTag.optional(),
    text: z.string().trim().max(500).optional(),
    by: CommentAuthor,

    /** When it was written, in milliseconds since the Unix epoch. */
    at: z.number(),
    resolved: z.boolean(),
  })
  .refine((c) => c.tag || c.text, { message: 'A comment needs a tag or some text' });
export type Comment = z.infer<typeof Comment>;

/**
 * ---------------------------------------------------------------------------------------------------
 * One space being laid out.
 *
 * @remarks
 * Unlike the types above, this has no zod schema: a whole layout never crosses the wire.
 * Devices exchange ops, and each side rebuilds the layout by applying them.
 */
export interface Layout {
  name: string;
  kind: LayoutKind;

  /** Two-way notes between field and office. Never change geometry or measurements. */
  comments?: Record<string, Comment>;

  /** Deleted from the field. Soft: the layout and its history stay, and the delete can be undone. */
  archived?: boolean;
  outline: Outline;
  features: Record<string, Feature>;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One document per layout; `null` until `layout.create` is applied.
 */
export type LayoutDoc = Layout | null;

/**
 * ---------------------------------------------------------------------------------------------------
 * Addresses one measurable slot by stable id: a drawn wall, the closing wall, or one field
 * of a feature (a name from {@link FEATURE_FIELDS}).
 */
export const DimensionTarget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('wall'), wallId: Id }),
  z.object({ kind: z.literal('closing') }),
  z.object({ kind: z.literal('feature'), featureId: Id, field: z.string().min(1).max(16) }),
]);
export type DimensionTarget = z.infer<typeof DimensionTarget>;
