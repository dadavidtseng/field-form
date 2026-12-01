import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type { Op } from '@field-form/shared';

export interface StoredCommit {
  layoutId: string;
  seq: number;
  opId: string;
  clientId: string;
  op: Op;
  at: number;
}

/** Storage seam: moving from SQLite to Postgres means one new implementation of this interface. */
export interface CommitStore {
  since(layoutId: string, afterSeq: number): StoredCommit[];
  byOpId(opId: string): StoredCommit | undefined;
  append(commit: StoredCommit): void;
  /** Every layout that has at least one commit. */
  layoutIds(): string[];
}

/**
 * ---------------------------------------------------------------------------------------------------
 * One row of the `commits` table.
 */
interface CommitRow {
  layout_id: string;
  seq: number;
  op_id: string;
  client_id: string;
  op: string;
  at: number;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Opens (and creates if needed) a SQLite commit store.
 *
 * @param path - Database file, or `':memory:'` for tests.
 */
export function openSqliteStore(path: string): CommitStore {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS commits (
      layout_id TEXT    NOT NULL,
      seq       INTEGER NOT NULL,
      op_id     TEXT    NOT NULL UNIQUE,
      client_id TEXT    NOT NULL,
      op        TEXT    NOT NULL,
      at        INTEGER NOT NULL,
      PRIMARY KEY (layout_id, seq)
    );
  `);
  const selectSince = db.prepare('SELECT * FROM commits WHERE layout_id = ? AND seq > ? ORDER BY seq');
  const selectByOpId = db.prepare('SELECT * FROM commits WHERE op_id = ?');
  const insertCommit = db.prepare(
    'INSERT INTO commits (layout_id, seq, op_id, client_id, op, at) VALUES (?, ?, ?, ?, ?, ?)',
  );
  const selectLayoutIds = db.prepare('SELECT DISTINCT layout_id FROM commits');

  return {
    since: (layoutId, afterSeq) => (selectSince.all(layoutId, afterSeq) as unknown as CommitRow[]).map(toCommit),
    byOpId: (opId) => {
      const row = selectByOpId.get(opId) as unknown as CommitRow | undefined;
      return row ? toCommit(row) : undefined;
    },
    // A single INSERT is atomic; the (layout_id, seq) key and UNIQUE op_id reject duplicates.
    append: (commit) => {
      insertCommit.run(commit.layoutId, commit.seq, commit.opId, commit.clientId, JSON.stringify(commit.op), commit.at);
    },
    layoutIds: () => (selectLayoutIds.all() as unknown as { layout_id: string }[]).map((row) => row.layout_id),
  };
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Converts a database row back into a commit.
 */
function toCommit(row: CommitRow): StoredCommit {
  return {
    layoutId: row.layout_id,
    seq: row.seq,
    opId: row.op_id,
    clientId: row.client_id,
    op: JSON.parse(row.op) as Op,
    at: row.at,
  };
}
