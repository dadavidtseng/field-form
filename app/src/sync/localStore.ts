/**
 * ---------------------------------------------------------------------------------------------------
 * localStore.ts
 *
 * On-device storage for sync state, in SQLite, so unsent edits survive an app restart.
 *
 * @module app/sync/localStore
 * ---------------------------------------------------------------------------------------------------
 */

import type { LayoutDoc, Op, Pending } from '@field-form/shared';
import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';

/**
 * ---------------------------------------------------------------------------------------------------
 * What has to survive an app restart for one layout. The view is always recomputed from it.
 */
export interface SavedState {
  confirmed: LayoutDoc;
  lastSeq: number;
  pending: Pending<Op>[];
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Storage seam, so the sync client does not depend on SQLite directly.
 */
export interface StateStorage {
  load(layoutId: string): SavedState | null;
  save(layoutId: string, state: SavedState): void;

  /** Every layout saved on this device, newest first (for spaces the server has not seen yet). */
  list(): { layoutId: string; savedAt: number; state: SavedState }[];
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One row of the `layout_state` table.
 */
interface StateRow {
  layout_id: string;
  confirmed: string;
  last_seq: number;
  saved_at: number;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One row of the `pending_op` table, as read back.
 */
interface PendingRow {
  op_id: string;
  op: string;
}

let openedDatabase: SQLiteDatabase | null = null;

/**
 * ---------------------------------------------------------------------------------------------------
 * expo-sqlite implementation. The whole state is rewritten in one transaction: a crash keeps the old
 * or the new, never half.
 */
export const sqliteStorage: StateStorage = {
  load(layoutId) {
    const db = getDatabase();
    const row = db.getFirstSync<StateRow>('SELECT * FROM layout_state WHERE layout_id = ?', layoutId);
    return row ? toSavedState(db, row) : null;
  },

  save(layoutId, state) {
    const db = getDatabase();
    db.withTransactionSync(() => {
      db.runSync(
        `INSERT INTO layout_state (layout_id, confirmed, last_seq, saved_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(layout_id) DO UPDATE SET confirmed = excluded.confirmed, last_seq = excluded.last_seq,
         saved_at = excluded.saved_at`,
        layoutId,
        JSON.stringify(state.confirmed),
        state.lastSeq,
        Date.now(),
      );
      db.runSync('DELETE FROM pending_op WHERE layout_id = ?', layoutId);
      state.pending.forEach((pending, position) =>
        db.runSync(
          'INSERT INTO pending_op (layout_id, position, op_id, op) VALUES (?, ?, ?, ?)',
          layoutId,
          position,
          pending.opId,
          JSON.stringify(pending.op),
        ),
      );
    });
  },

  list() {
    const db = getDatabase();
    return db
      .getAllSync<StateRow>('SELECT * FROM layout_state ORDER BY saved_at DESC')
      .map((row) => ({ layoutId: row.layout_id, savedAt: row.saved_at, state: toSavedState(db, row) }));
  },
};

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns the app's database, opening it and creating its tables on first use.
 */
function getDatabase(): SQLiteDatabase {
  if (openedDatabase) return openedDatabase;
  openedDatabase = openDatabaseSync('field-form.db');
  openedDatabase.execSync(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS layout_state (
      layout_id TEXT PRIMARY KEY,
      confirmed TEXT NOT NULL,
      last_seq  INTEGER NOT NULL,
      saved_at  INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS pending_op (
      layout_id TEXT NOT NULL,
      position  INTEGER NOT NULL,
      op_id     TEXT NOT NULL,
      op        TEXT NOT NULL,
      PRIMARY KEY (layout_id, position)
    );
  `);
  return openedDatabase;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts a `layout_state` row, plus its pending ops, back into a saved state.
 */
function toSavedState(db: SQLiteDatabase, row: StateRow): SavedState {
  return {
    confirmed: JSON.parse(row.confirmed) as LayoutDoc,
    lastSeq: row.last_seq,
    pending: readPending(db, row.layout_id),
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Returns a layout's pending ops in the order they were submitted.
 */
function readPending(db: SQLiteDatabase, layoutId: string): Pending<Op>[] {
  return db
    .getAllSync<PendingRow>('SELECT op_id, op FROM pending_op WHERE layout_id = ? ORDER BY position', layoutId)
    .map((row) => ({ opId: row.op_id, op: JSON.parse(row.op) as Op }));
}
