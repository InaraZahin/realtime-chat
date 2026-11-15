import { existsSync } from 'node:fs';
import { createServer, type Server as HttpServer } from 'node:http';
import { join, resolve } from 'node:path';
import express from 'express';
import { Server } from 'socket.io';
import { Auth } from './auth.ts';
import type { Config } from './config.ts';
import { openDb } from './db.ts';
import { apiRouter, type Notifier } from './http.ts';
import { attachSockets } from './sockets.ts';
import { Store } from './store.ts';

export interface ChatServer {
  http: HttpServer;
  io: Server;
  app: express.Express;
  close(): Promise<void>;
}

/** Builds the whole server (HTTP API, sockets and, when built, the React client) without listening. */
export function createChatServer(config: Config): ChatServer {
  const db = openDb(config.dbPath);
  const store = new Store(db);
  const auth = new Auth(config.jwtSecret, config.tokenTtlSeconds);

  const app = express();
  const http = createServer(app);
  const io = new Server(http, { serveClient: false });

  // The router needs the notifier and the notifier needs the io server: wire them via a forwarder.
  let notifier: Notifier | undefined;
  const notify: Notifier = {
    roomCreated: (id) => notifier?.roomCreated(id),
    roomJoined: (userId, roomId) => notifier?.roomJoined(userId, roomId),
  };

  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.get('/health', (_req, res) => void res.json({ status: 'ok' }));
  app.use('/api', apiRouter(store, auth, notify));
  app.use('/api', (_req, res) => void res.status(404).json({ error: 'Not found' }));

  const dist = resolve(config.clientDist ?? join(import.meta.dirname, '../../client/dist'));
  if (existsSync(join(dist, 'index.html'))) {
    app.use(express.static(dist));
    app.get('/{*path}', (_req, res) => res.sendFile(join(dist, 'index.html')));
  }

  notifier = attachSockets(io, store, auth);

  return {
    http,
    io,
    app,
    close: async () => {
      await io.close();
      db.close();
    },
  };
}
