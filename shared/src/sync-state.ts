// Client sync state machine. The server orders every edit; the client shows
// `confirmed` (server commits) with its own unacknowledged `pending` edits on top.
// Pure and generic over the document and op types, so it is unit-testable
// without a socket and unchanged as the domain grows.

export type Apply<D, O> = (doc: D, op: O) => D;

export interface Pending<O> {
  opId: string;
  op: O;
}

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

export interface Dropped<O> extends Pending<O> {
  reason: string;
}

export interface Transition<D, O> {
  state: SyncState<D, O>;
  /** Pending ops removed because they were rejected or now fail. Never silent: callers must surface these. */
  dropped: Dropped<O>[];
}

/** A commit arrived with seq > lastSeq + 1: ops are missing, so the client must reconnect and replay. */
export class SyncGapError extends Error {
  constructor(expected: number, got: number) {
    super(`Expected seq ${expected}, got ${got}`);
    this.name = 'SyncGapError';
  }
}

export function initialState<D, O>(doc: D): SyncState<D, O> {
  return { confirmed: doc, lastSeq: 0, pending: [], view: doc };
}

/**
 * Rebuild the state saved on the device (after an app restart): the confirmed document, its
 * `lastSeq`, and the edits not yet acknowledged. The view is recomputed, never trusted from
 * storage, and any pending edit that no longer applies is dropped and reported.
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

/** Rules 1–4 of the commit contract. */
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

/** Remove a rejected op, then drop any pending op that depended on it. */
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
