import type { AddressInfo } from 'node:net';
import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { io as connect, type Socket } from 'socket.io-client';
import { createChatServer, type ChatServer } from '../src/app.ts';

export interface TestServer {
  server: ChatServer;
  url: string;
  api: ReturnType<typeof request>;
  sockets: Socket[];
}

/** A fresh server on a random port with its own in-memory database. */
export async function startServer(): Promise<TestServer> {
  const server = createChatServer({
    port: 0, jwtSecret: 'test-secret-that-is-long-enough-123', dbPath: ':memory:', tokenTtlSeconds: 3600,
    clientDist: '/nonexistent',
  });
  await new Promise<void>((resolve) => server.http.listen(0, resolve));
  const { port } = server.http.address() as AddressInfo;
  return { server, url: `http://localhost:${port}`, api: request(server.http), sockets: [] };
}

export async function stopServer(t: TestServer): Promise<void> {
  t.sockets.forEach((s) => s.disconnect());
  await t.server.close();
}

export const uniqueName = (prefix = 'user') => `${prefix}-${randomUUID().slice(0, 8)}`;

export interface TestUser {
  id: number;
  username: string;
  token: string;
}

export async function register(t: TestServer, username = uniqueName()): Promise<TestUser> {
  const res = await t.api.post('/api/auth/register').send({ username, password: 'correct-horse-1' }).expect(201);
  return { id: res.body.user.id, username, token: res.body.token };
}

export async function createRoom(t: TestServer, owner: TestUser, name = uniqueName('room')): Promise<number> {
  const res = await t.api.post('/api/rooms').set('Authorization', `Bearer ${owner.token}`).send({ name }).expect(201);
  return res.body.id;
}

export async function joinRoom(t: TestServer, user: TestUser, roomId: number): Promise<void> {
  await t.api.post(`/api/rooms/${roomId}/join`).set('Authorization', `Bearer ${user.token}`).expect(200);
}

/** Opens an authenticated socket and waits until it is connected. */
export async function connectAs(t: TestServer, user: TestUser): Promise<Socket> {
  const socket = connect(t.url, { auth: { token: user.token }, transports: ['websocket'], forceNew: true });
  t.sockets.push(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once('connect', resolve);
    socket.once('connect_error', reject);
  });
  return socket;
}

/** Resolves with the next event payload matching `predicate`, or fails after a timeout. */
export function nextEvent<T>(socket: Socket, event: string, predicate: (payload: T) => boolean = () => true,
  timeoutMs = 2000): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for "${event}"`));
    }, timeoutMs);
    const handler = (payload: T) => {
      if (!predicate(payload)) return;
      clearTimeout(timer);
      socket.off(event, handler);
      resolve(payload);
    };
    socket.on(event, handler);
  });
}

/** Asserts that no matching event arrives within `windowMs`. */
export async function noEvent(socket: Socket, event: string, windowMs = 300): Promise<void> {
  await expectRejects(nextEvent(socket, event, () => true, windowMs));
}

async function expectRejects(promise: Promise<unknown>): Promise<void> {
  try {
    await promise;
  } catch {
    return;
  }
  throw new Error('An event arrived that should not have');
}

export function emitWithAck<T>(socket: Socket, event: string, payload: unknown): Promise<T> {
  return socket.timeout(2000).emitWithAck(event, payload) as Promise<T>;
}
