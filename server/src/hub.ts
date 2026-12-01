/**
 * ---------------------------------------------------------------------------------------------------
 * hub.ts
 *
 * Transport-independent sync logic: validates, orders, persists and broadcasts edits, and keeps every
 * list screen up to date. The WebSocket layer only moves strings in and out, so every rule is
 * testable without sockets.
 *
 * @module server/hub
 * ---------------------------------------------------------------------------------------------------
 */

import {
  ClientMsg,
  OpError,
  applyOp,
  canSend,
  type Commit,
  type LayoutDoc,
  type LayoutSummary,
  type RejectCode,
  type Role,
  type ServerMsg,
} from '@field-form/shared';
import type { CommitStore, StoredCommit } from './store';

/**
 * ---------------------------------------------------------------------------------------------------
 * Sends one message to one connected client.
 */
type Send = (msg: ServerMsg) => void;

/**
 * ---------------------------------------------------------------------------------------------------
 * Writes one line to the server log.
 */
type Log = (line: string) => void;

type HelloMsg = Extract<ClientMsg, { type: 'hello' }>;
type SubmitMsg = Extract<ClientMsg, { type: 'submit' }>;

/**
 * ---------------------------------------------------------------------------------------------------
 * One client's side of the hub: feed it raw messages, and close it when the socket closes.
 */
export interface Connection {
  receive(raw: string): void;
  close(): void;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * A client that has opened one layout with `hello`.
 */
interface Subscriber {
  layoutId: string;
  clientId: string;
  role: Role;
  send: Send;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * The server's current view of one layout, kept in memory between commits.
 */
interface LayoutState {
  doc: LayoutDoc;
  seq: number;
  updatedAt: number;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Validates, orders, persists and broadcasts edits for every layout.
 */
export class Hub {
  private readonly subscribers = new Set<Subscriber>();
  private readonly indexWatchers = new Set<Send>();
  private readonly layoutStates = new Map<string, LayoutState>();

  constructor(
    private readonly store: CommitStore,
    private readonly log: Log = () => {},
    private readonly now: () => number = Date.now,
  ) {}

  /** Registers a new client connection; `send` delivers this hub's messages to it. */
  connect(send: Send): Connection {
    let subscriber: Subscriber | null = null;

    const reject = (opId: string, code: RejectCode, message: string) => {
      this.log(`reject ${code} op=${opId}: ${message}`);
      send({ type: 'reject', opId, code, message });
    };

    const unsubscribe = () => {
      if (!subscriber) return;
      this.subscribers.delete(subscriber);
      if (subscriber.role === 'field') this.broadcastIndex(); // "live" may have changed
      this.broadcastPresence(subscriber.layoutId);
      subscriber = null;
    };

    const watchIndex = () => {
      this.indexWatchers.add(send);
      send(this.buildIndex());
    };

    const hello = (msg: HelloMsg) => {
      unsubscribe();
      subscriber = { layoutId: msg.layoutId, clientId: msg.clientId, role: msg.role, send };
      this.subscribers.add(subscriber);

      // Replay, never snapshot: a lost ack comes back as an ordinary commit.
      const missed = this.store.since(msg.layoutId, msg.lastSeq);
      for (const commit of missed) send(toWire(commit));
      send({ type: 'ready', layoutId: msg.layoutId, headSeq: this.layoutState(msg.layoutId).seq });
      if (msg.role === 'field') this.broadcastIndex();
      this.broadcastPresence(msg.layoutId);
      this.log(`hello ${msg.role} ${msg.clientId} layout=${msg.layoutId} replayed=${missed.length}`);
    };

    const submit = (msg: SubmitMsg) => {
      if (!subscriber) return reject(msg.opId, 'invalid', 'Send hello before submitting');

      // Idempotency: a known opId returns its original commit and is never applied twice.
      const known = this.store.byOpId(msg.opId);
      if (known) return send(toWire(known));

      // Layer 2: permission.
      if (!canSend(subscriber.role, msg.op)) {
        return reject(msg.opId, 'forbidden', `The ${subscriber.role} role cannot send ${msg.op.t}`);
      }

      // Layer 3: domain preconditions, then commit.
      const state = this.layoutState(subscriber.layoutId);
      let doc: LayoutDoc;
      try {
        doc = applyOp(state.doc, msg.op);
      } catch (error) {
        if (error instanceof OpError) return reject(msg.opId, 'conflict', error.message);
        throw error;
      }
      const commit: StoredCommit = {
        layoutId: subscriber.layoutId,
        seq: state.seq + 1,
        opId: msg.opId,
        clientId: subscriber.clientId,
        op: msg.op,
        at: this.now(),
      };
      this.store.append(commit); // persisted before anyone is told
      state.doc = doc;
      state.seq = commit.seq;
      state.updatedAt = commit.at;
      const wire = toWire(commit);
      for (const other of this.subscribers) if (other.layoutId === commit.layoutId) other.send(wire);
      this.broadcastIndex();
    };

    return {
      receive: (raw) => {
        let json: unknown;
        try {
          json = JSON.parse(raw);
        } catch {
          this.log('ignored non-JSON message');
          return;
        }

        // Layer 1: format.
        const parsed = ClientMsg.safeParse(json);
        if (!parsed.success) {
          const opId = (json as { opId?: unknown })?.opId;
          if (typeof opId === 'string') reject(opId, 'invalid', parsed.error.issues[0]?.message ?? 'invalid');
          else this.log('ignored malformed message without opId');
          return;
        }

        const msg = parsed.data;
        switch (msg.type) {
          case 'watchIndex':
            return watchIndex();
          case 'hello':
            return hello(msg);
          case 'submit':
            return submit(msg);
        }
      },
      close: () => {
        this.indexWatchers.delete(send);
        unsubscribe();
      },
    };
  }

  /** Lists every created layout that is not archived, most recently edited first. */
  private buildIndex(): ServerMsg {
    const layouts: LayoutSummary[] = [];
    for (const id of this.store.layoutIds()) {
      const { doc, updatedAt } = this.layoutState(id);
      if (!doc || doc.archived) continue; // deleted layouts leave every list
      const live = [...this.subscribers].some((s) => s.layoutId === id && s.role === 'field');
      layouts.push({
        id,
        name: doc.name,
        kind: doc.kind,
        updatedAt,
        // Count what Dana sees: the drawn walls plus the closing wall back to the start.
        walls: doc.outline.walls.length + (doc.outline.closingWallId ? 1 : 0),
        closed: doc.outline.closingWallId !== null,
        live,
      });
    }
    layouts.sort((a, b) => b.updatedAt - a.updatedAt);
    return { type: 'index', layouts };
  }

  /**
   * Tells everyone on a space how many field and office devices have it open (any number of each).
   * Counted by client id, so one device with two connections still counts once.
   */
  private broadcastPresence(layoutId: string): void {
    const onLayout = [...this.subscribers].filter((s) => s.layoutId === layoutId);
    const msg: ServerMsg = {
      type: 'presence',
      layoutId,
      field: new Set(onLayout.filter((s) => s.role === 'field').map((s) => s.clientId)).size,
      office: new Set(onLayout.filter((s) => s.role === 'office').map((s) => s.clientId)).size,
    };
    for (const s of onLayout) s.send(msg);
  }

  /** Sends the current layout list to every client watching it. */
  private broadcastIndex(): void {
    if (this.indexWatchers.size === 0) return;
    const msg = this.buildIndex();
    for (const send of this.indexWatchers) send(msg);
  }

  /** Returns the current server-side state of a layout, rebuilt from the log on first use. */
  private layoutState(layoutId: string): LayoutState {
    let state = this.layoutStates.get(layoutId);
    if (!state) {
      state = { doc: null, seq: 0, updatedAt: 0 };
      for (const commit of this.store.since(layoutId, 0)) {
        state.doc = applyOp(state.doc, commit.op);
        state.seq = commit.seq;
        state.updatedAt = commit.at;
      }
      this.layoutStates.set(layoutId, state);
    }
    return state;
  }
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Wraps a stored commit in its wire envelope.
 */
function toWire(commit: StoredCommit): Commit {
  return { type: 'commit', ...commit };
}
