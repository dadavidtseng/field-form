/**
 * ---------------------------------------------------------------------------------------------------
 * sync-state.ts
 *
 * Client sync state machine. The server orders every edit; the client shows `confirmed` (server
 * commits) with its own unacknowledged `pending` edits on top.
 *
 * Pure and generic over the document and op types, so it is unit-testable without a socket and
 * unchanged as the domain grows.
 *
 * @module shared/sync-state
 * ---------------------------------------------------------------------------------------------------
 */

/**
 * ---------------------------------------------------------------------------------------------------
 * Applies one op to a document, throwing if it no longer applies.
 */
export type Apply<D, O> = (doc: D, op: O) => D;

/**
 * ---------------------------------------------------------------------------------------------------
 * A local op waiting for the server, tagged with the id the server echoes back.
 */
export interface Pending<O> {
  opId: string;
  op: O;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Everything the client knows about one document.
 */
export interface SyncState<D, O> {
  /** Document built only from server commits, in seq order. */
  confirmed: D;

  /** Highest seq applied to `confirmed`. */
  lastSeq: number;

  /** Local ops not yet committed, in submission order. */
  pending: Pending<O>[];

  /** What the user sees: `confirmed` with `pending` re-applied on top. */
  view: D;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * A pending op that was given up, and why.
 */
export interface Dropped<O> extends Pending<O> {
  reason: string;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * The new state after an event, plus any pending ops it dropped.
 */
export interface Transition<D, O> {
  state: SyncState<D, O>;

  /** Pending ops removed because they were rejected or now fail. Never silent: callers must surface these. */
  dropped: Dropped<O>[];
}

/**
 * ---------------------------------------------------------------------------------------------------
 * A commit arrived with seq > lastSeq + 1: ops are missing, so the client must reconnect and replay.
 */
export class SyncGapError extends Error {
  constructor(expected: number, got: number) {
    super(`Expected seq ${expected}, got ${got}`);
    this.name = 'SyncGapError';
  }
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the state for a document the client has never synced: nothing confirmed beyond it,
 * nothing pending.
 */
export function initialState<D, O>(doc: D): SyncState<D, O> {
  return { confirmed: doc, lastSeq: 0, pending: [], view: doc };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Rebuilds the state saved on the device (after an app restart): the confirmed document, its
 * `lastSeq`, and the edits not yet acknowledged.
 *
 * @remarks The view is recomputed, never trusted from storage, and any pending edit that no longer
 * applies is dropped and reported.
 */
export function restoreState<D, O>(
  confirmed: D,
  lastSeq: number,
  pending: Pending<O>[],
  apply: Apply<D, O>,
): Transition<D, O> {
  return rebuild({ confirmed, lastSeq, pending, view: confirmed }, apply);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Applies a new local op optimistically. Throws (and changes nothing) if it fails on the current view.
 */
export function submitLocal<D, O>(state: SyncState<D, O>, local: Pending<O>, apply: Apply<D, O>): SyncState<D, O> {
  const view = apply(state.view, local.op);
  return { ...state, pending: [...state.pending, local], view };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Applies a commit from the server and rebuilds the view on top of it.
 *
 * @remarks
 * A commit already applied is ignored, so replays are safe. A commit that skips a seq throws
 * {@link SyncGapError}. If the commit is one of our own pending ops, it leaves `pending`, because
 * the commit is its acknowledgement.
 */
export function receiveCommit<D, O>(
  state: SyncState<D, O>,
  commit: { seq: number; opId: string; op: O },
  apply: Apply<D, O>,
): Transition<D, O> {
  if (commit.seq <= state.lastSeq) return { state, dropped: [] };
  if (commit.seq !== state.lastSeq + 1) throw new SyncGapError(state.lastSeq + 1, commit.seq);

  // Server order is authoritative: the commit goes onto `confirmed`, then pending ops are replayed.
  const confirmed = apply(state.confirmed, commit.op);
  const pending = state.pending.filter((p) => p.opId !== commit.opId);
  return rebuild({ ...state, confirmed, lastSeq: commit.seq, pending }, apply);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Removes a rejected op, then drops any pending op that depended on it.
 */
export function receiveReject<D, O>(
  state: SyncState<D, O>,
  rejection: { opId: string; message: string },
  apply: Apply<D, O>,
): Transition<D, O> {
  const rejected = state.pending.find((p) => p.opId === rejection.opId);
  if (!rejected) return { state, dropped: [] };
  const pending = state.pending.filter((p) => p.opId !== rejection.opId);
  return rebuild({ ...state, pending }, apply, [{ ...rejected, reason: rejection.message }]);
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Recomputes the view from `confirmed` and the pending ops, dropping any op that now fails.
 */
function rebuild<D, O>(state: SyncState<D, O>, apply: Apply<D, O>, dropped: Dropped<O>[] = []): Transition<D, O> {
  let view = state.confirmed;
  const kept: Pending<O>[] = [];
  for (const p of state.pending) {
    try {
      view = apply(view, p.op);
      kept.push(p);
    } catch (error) {
      dropped.push({ ...p, reason: error instanceof Error ? error.message : String(error) });
    }
  }
  return { state: { ...state, pending: kept, view }, dropped };
}
