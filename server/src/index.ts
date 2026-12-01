/**
 * ---------------------------------------------------------------------------------------------------
 * index.ts
 *
 * Entry point: opens the commit store, serves the hub over WebSocket and answers `/health`.
 *
 * @module server/index
 * ---------------------------------------------------------------------------------------------------
 */

import { createServer } from 'node:http';
import { networkInterfaces } from 'node:os';
import { resolve } from 'node:path';
import { SYNC_PORT } from '@field-form/shared';
import { WebSocketServer } from 'ws';
import { Hub } from './hub';
import { openSqliteStore } from './store';

const port = Number(process.env.PORT ?? SYNC_PORT);
const dbPath = resolve(process.env.DB_PATH ?? 'data/field-form.db');
const log = (line: string) => console.log(`[sync] ${line}`);

const hub = new Hub(openSqliteStore(dbPath), log);

const httpServer = createServer((req, res) => {
  if (req.url === '/health') {
    res.writeHead(200, { 'content-type': 'text/plain' }).end('ok');
    return;
  }
  res.writeHead(404).end();
});

const socketServer = new WebSocketServer({ server: httpServer });
socketServer.on('connection', (ws) => {
  const session = hub.connect((msg) => ws.send(JSON.stringify(msg)));
  ws.on('message', (data) => session.receive(data.toString()));
  ws.on('close', () => session.close());
});

httpServer.listen(port, '0.0.0.0', () => {
  log(`listening on ws://0.0.0.0:${port}  (db: ${dbPath})`);
  if (process.env.IN_CONTAINER) {
    // Interface addresses inside a container are not reachable from phones; the host's are.
    log(`  in a container: devices connect to this computer's LAN IP on port ${port}`);
    return;
  }
  const lanAddresses = Object.values(networkInterfaces())
    .flat()
    .filter((nic) => nic && nic.family === 'IPv4' && !nic.internal)
    .map((nic) => nic!.address);
  for (const ip of lanAddresses) log(`  physical devices on this network: ws://${ip}:${port}`);
  log(`  Android emulator: ws://10.0.2.2:${port}`);
});

// As PID 1 in a container, Node ignores SIGTERM unless handled; close cleanly so `docker stop`
// does not wait 10 s and then kill the process mid-write.
for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    log(`${signal}: shutting down`);
    socketServer.close();
    httpServer.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  });
}
