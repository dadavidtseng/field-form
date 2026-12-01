/**
 * ---------------------------------------------------------------------------------------------------
 * ReconnectingSocket.ts
 *
 * A WebSocket that keeps reconnecting while started, and only ever delivers messages that match the
 * server schema. Shared by the layout list and the per-layout sync client.
 *
 * @module app/sync/ReconnectingSocket
 * ---------------------------------------------------------------------------------------------------
 */

import { ServerMsg, type ClientMsg } from '@field-form/shared';
import { onNetworkBack } from './networkWatch';

const MIN_BACKOFF_MS = 500;
const MAX_BACKOFF_MS = 10_000;

/**
 * ---------------------------------------------------------------------------------------------------
 * Where the connection stands: first attempt, connected, or retrying after a failure.
 */
export type SocketStatus = 'connecting' | 'open' | 'offline';

/**
 * ---------------------------------------------------------------------------------------------------
 * Callbacks the socket's owner provides.
 */
export interface SocketHandlers {
  /** Connected (again): send the opening message, e.g. `hello` with the current `lastSeq`. */
  onOpen(): void;

  /** A message from the server that passed schema validation. */
  onMessage(msg: ServerMsg): void;
  onStatus(status: SocketStatus): void;
}

/**
 * ---------------------------------------------------------------------------------------------------
 * Reconnects with capped, jittered exponential backoff, and at once when the network comes back.
 */
export class ReconnectingSocket {
  private socket: WebSocket | null = null;
  private running = false;
  private attempt = 0;
  private retryTimer: ReturnType<typeof setTimeout> | null = null;
  private stopWatchingNetwork: (() => void) | null = null;

  constructor(
    private readonly url: string,
    private readonly handlers: SocketHandlers,
  ) {}

  /** Connects and keeps reconnecting until `stop()`. Idempotent. */
  start(): void {
    if (this.running) return;
    this.running = true;
    this.attempt = 0;
    this.stopWatchingNetwork = onNetworkBack(() => this.retryNow());
    this.open();
  }

  /** Disconnects and stops reconnecting. Idempotent. */
  stop(): void {
    this.running = false;
    this.stopWatchingNetwork?.();
    this.stopWatchingNetwork = null;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = null;
    const socket = this.socket;
    this.socket = null;
    socket?.close();
  }

  /** Drops the current connection and reconnects, e.g. to replay after a sequence gap. */
  reconnect(): void {
    this.socket?.close();
  }

  /** Sends only while connected; callers resend on the next `onOpen`. */
  send(msg: ClientMsg): void {
    if (this.socket?.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify(msg));
  }

  /**
   * The network just came back: skips the remaining backoff and connects now. Does nothing
   * while a connection is open or already being made.
   */
  private retryNow(): void {
    if (!this.running || !this.retryTimer) return;
    clearTimeout(this.retryTimer);
    this.retryTimer = null;
    this.attempt = 0;
    this.open();
  }

  /** Opens a new WebSocket and wires its events to the handlers. */
  private open(): void {
    this.handlers.onStatus(this.attempt === 0 ? 'connecting' : 'offline');
    const socket = new WebSocket(this.url);
    this.socket = socket;
    socket.onopen = () => {
      this.attempt = 0;
      this.handlers.onStatus('open');
      this.handlers.onOpen();
    };
    socket.onmessage = (event) => {
      let json: unknown;
      try {
        json = JSON.parse(String(event.data));
      } catch {
        return;
      }
      const parsed = ServerMsg.safeParse(json);
      if (parsed.success) this.handlers.onMessage(parsed.data);
    };
    socket.onclose = () => {
      if (this.socket !== socket) return; // replaced or stopped
      this.handlers.onStatus('offline');
      if (this.running) this.scheduleReconnect();
    };
  }

  /** Waits out the next backoff, then opens again. */
  private scheduleReconnect(): void {
    // Exponential backoff with jitter (capped) so many devices don't reconnect in lockstep after an outage.
    const backoffMs = Math.min(MAX_BACKOFF_MS, MIN_BACKOFF_MS * 2 ** this.attempt);
    this.attempt += 1;
    this.retryTimer = setTimeout(
      () => {
        // Cleared first: a pending timer is how retryNow() knows a reconnect is still waiting.
        this.retryTimer = null;
        this.open();
      },
      backoffMs / 2 + Math.random() * (backoffMs / 2),
    );
  }
}
