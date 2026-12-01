/**
 * ---------------------------------------------------------------------------------------------------
 * sync-client.ts
 *
 * A minimal sync client for the MCP server: one short-lived WebSocket per request, in the office role.
 *
 * @module mcp/sync-client
 * ---------------------------------------------------------------------------------------------------
 */

import { randomUUID } from 'node:crypto';
import {
  ServerMsg,
  applyOp,
  type ClientMsg,
  type LayoutDoc,
  type LayoutSummary,
  type Op,
  type RejectCode,
} from '@field-form/shared';

const ANSWER_TIMEOUT_MS = 5_000;

/**
 * ---------------------------------------------------------------------------------------------------
 * The server's verdict on one submitted op.
 */
export type SubmitResult = { ok: true } | { ok: false; code: RejectCode; message: string };

type MessageMatch = (msg: ServerMsg) => boolean;

/**
 * ---------------------------------------------------------------------------------------------------
 * A caller waiting for the next message that matches.
 */
interface Waiter {
  match: MessageMatch;
  resolve: (msg: ServerMsg) => void;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * An open socket that buffers validated server messages and lets callers await one.
 */
interface Connection {
  send(msg: ClientMsg): void;

  /** Returns every message received so far that matches, removing them from the buffer. */
  drain(match: MessageMatch): ServerMsg[];

  /** Resolves with the next matching message, buffered or yet to come; rejects after a timeout. */
  next(match: MessageMatch): Promise<ServerMsg>;
  close(): void;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Claude's view of Field Form: an ordinary sync client in the **office** role, so the server's
 * rules apply unchanged. It can read everything and comment, and can never change geometry or
 * measurements, whatever it is asked to do.
 */
export class FieldFormClient {
  private readonly clientId = `claude-${randomUUID()}`;

  constructor(private readonly url: string) {}

  /** Returns every space on the server, most recently edited first. */
  async listSpaces(): Promise<LayoutSummary[]> {
    const connection = await openConnection(this.url);
    try {
      connection.send({ type: 'watchIndex', clientId: this.clientId, role: 'office' });
      const msg = await connection.next((m) => m.type === 'index');
      return msg.type === 'index' ? msg.layouts : [];
    } finally {
      connection.close();
    }
  }

  /** Returns the space as it is now: every commit replayed through the same reducer the apps use. */
  async loadSpace(layoutId: string): Promise<LayoutDoc> {
    const connection = await this.openLayout(layoutId);
    try {
      let doc: LayoutDoc = null;
      for (const msg of connection.drain((m) => m.type === 'commit')) {
        if (msg.type === 'commit') doc = applyOp(doc, msg.op);
      }
      return doc;
    } finally {
      connection.close();
    }
  }

  /** Sends one edit and waits for the server's verdict: committed, or rejected with a reason. */
  async submit(layoutId: string, op: Op): Promise<SubmitResult> {
    const connection = await this.openLayout(layoutId);
    try {
      const opId = randomUUID();
      connection.send({ type: 'submit', opId, op });
      const verdict = await connection.next((m) => (m.type === 'commit' || m.type === 'reject') && m.opId === opId);
      return verdict.type === 'reject' ? { ok: false, code: verdict.code, message: verdict.message } : { ok: true };
    } finally {
      connection.close();
    }
  }

  /**
   * Opens a connection, says hello to one layout from the start, and waits until the replay is
   * complete. Every commit is then in the buffer.
   */
  private async openLayout(layoutId: string): Promise<Connection> {
    const connection = await openConnection(this.url);
    try {
      connection.send({ type: 'hello', layoutId, clientId: this.clientId, role: 'office', lastSeq: 0 });
      await connection.next((m) => m.type === 'ready');
      return connection;
    } catch (error) {
      connection.close();
      throw error;
    }
  }
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Opens one WebSocket to the sync server and resolves once it is connected.
 */
async function openConnection(url: string): Promise<Connection> {
  const socket = new WebSocket(url);
  const inbox: ServerMsg[] = [];
  const waiters: Waiter[] = [];

  socket.addEventListener('message', (event) => {
    let json: unknown;
    try {
      json = JSON.parse(String(event.data));
    } catch {
      return;
    }
    const parsed = ServerMsg.safeParse(json);
    if (!parsed.success) return;
    const waiterIndex = waiters.findIndex((w) => w.match(parsed.data));
    if (waiterIndex >= 0) waiters.splice(waiterIndex, 1)[0]!.resolve(parsed.data);
    else inbox.push(parsed.data);
  });

  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => resolve(), { once: true });
    socket.addEventListener('error', () => reject(new Error(`Cannot reach the Field Form sync server at ${url}`)), {
      once: true,
    });
  });

  return {
    send: (msg) => socket.send(JSON.stringify(msg)),
    drain: (match) => {
      const matched = inbox.filter(match);
      for (const msg of matched) inbox.splice(inbox.indexOf(msg), 1);
      return matched;
    },
    next: (match) =>
      new Promise<ServerMsg>((resolve, reject) => {
        const buffered = inbox.findIndex(match);
        if (buffered >= 0) return resolve(inbox.splice(buffered, 1)[0]!);
        const timer = setTimeout(() => reject(new Error('The sync server did not answer in time')), ANSWER_TIMEOUT_MS);
        waiters.push({
          match,
          resolve: (msg) => {
            clearTimeout(timer);
            resolve(msg);
          },
        });
      }),
    close: () => socket.close(),
  };
}
