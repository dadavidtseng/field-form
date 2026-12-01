/**
 * ---------------------------------------------------------------------------------------------------
 * protocol.ts
 *
 * Wire protocol between app and sync server. Every message is JSON with a `type` field.
 *
 * Client messages are untrusted: the server validates them with these schemas before anything else,
 * so malformed input is rejected as `invalid` instead of reaching the reducer.
 *
 * @module shared/protocol
 * ---------------------------------------------------------------------------------------------------
 */

import { z } from 'zod';
import { Id, LayoutKind } from './model';
import { Op } from './ops';

export const SYNC_PORT = 8787;

const Seq = z.number().int().min(0);

/**
 * ---------------------------------------------------------------------------------------------------
 * Which app a client is: the crew in the field, or the office.
 */
export const Role = z.enum(['field', 'office']);
export type Role = z.infer<typeof Role>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Why an op was rejected: a malformed message, a role not allowed to send it, or a failed
 * precondition in the reducer.
 */
export const RejectCode = z.enum(['invalid', 'forbidden', 'conflict']);
export type RejectCode = z.infer<typeof RejectCode>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Client to server
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * Opens one layout. The server replays every commit after `lastSeq`, then sends `ready`.
 */
export const Hello = z.object({
  type: z.literal('hello'),
  layoutId: Id,
  clientId: Id,
  role: Role,
  lastSeq: Seq,
});

/**
 * ---------------------------------------------------------------------------------------------------
 * Sends one op. The server answers with a `commit` to everyone, or a `reject` to the author only.
 */
export const Submit = z.object({
  type: z.literal('submit'),
  opId: Id,
  op: Op,
});

/**
 * ---------------------------------------------------------------------------------------------------
 * Subscribes to the live list of layouts (both roles start on the layout list).
 */
export const WatchIndex = z.object({
  type: z.literal('watchIndex'),
  clientId: Id,
  role: Role,
});

/**
 * ---------------------------------------------------------------------------------------------------
 * Any message a client may send.
 */
export const ClientMsg = z.discriminatedUnion('type', [Hello, Submit, WatchIndex]);
export type ClientMsg = z.infer<typeof ClientMsg>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Server to client
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * The single authoritative envelope. Sent to every subscriber, author included (it doubles as the ack).
 */
export const Commit = z.object({
  type: z.literal('commit'),
  layoutId: Id,
  seq: Seq.min(1),
  opId: Id,
  clientId: Id,
  op: Op,
  at: z.number(),
});
export type Commit = z.infer<typeof Commit>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Replay since `lastSeq` is complete; the client may now resubmit pending ops.
 */
export const Ready = z.object({
  type: z.literal('ready'),
  layoutId: Id,
  headSeq: Seq,
});

/**
 * ---------------------------------------------------------------------------------------------------
 * Sent to the author only. Rejected ops never get a seq and are never logged as commits.
 */
export const Reject = z.object({
  type: z.literal('reject'),
  opId: Id,
  code: RejectCode,
  message: z.string(),
});
export type Reject = z.infer<typeof Reject>;

/**
 * ---------------------------------------------------------------------------------------------------
 * One row of the layout list.
 */
export const LayoutSummary = z.object({
  id: Id,
  name: z.string(),
  kind: LayoutKind,
  updatedAt: z.number(),
  walls: z.number().int().nonnegative(),

  /** Closed shape (has an area) vs open line such as a fence (has a length). */
  closed: z.boolean(),

  /** A field device has this layout open right now. */
  live: z.boolean(),
});
export type LayoutSummary = z.infer<typeof LayoutSummary>;

/**
 * ---------------------------------------------------------------------------------------------------
 * The full list, most recently edited first. Re-sent whenever any entry changes; it is small.
 */
export const Index = z.object({
  type: z.literal('index'),
  layouts: z.array(LayoutSummary),
});

/**
 * ---------------------------------------------------------------------------------------------------
 * Who has this space open right now, by role. Sent to everyone on the space when it changes.
 */
export const Presence = z.object({
  type: z.literal('presence'),
  layoutId: Id,
  field: z.number().int().nonnegative(),
  office: z.number().int().nonnegative(),
});
export type Presence = z.infer<typeof Presence>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Any message the server may send.
 */
export const ServerMsg = z.discriminatedUnion('type', [Commit, Ready, Reject, Index, Presence]);
export type ServerMsg = z.infer<typeof ServerMsg>;

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns whether a role may send an op. The server checks this after validating the message and
 * rejects a disallowed op as `forbidden`.
 */
export function canSend(role: Role, op: Op): boolean {
  const steps = op.t === 'batch' ? op.ops : [op];
  return steps.every((step) => {
    // Nobody may post a comment in the other role's name.
    if (step.t === 'comment.add' && step.comment.by !== role) return false;
    // Comments are the office's only write path; the field may send everything.
    return role === 'field' || step.t.startsWith('comment.');
  });
}
