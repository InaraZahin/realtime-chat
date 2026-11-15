import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { io as connect } from 'socket.io-client';
import { register, startServer, stopServer, uniqueName, type TestServer } from './helpers.ts';

let t: TestServer;
beforeAll(async () => { t = await startServer(); });
afterAll(async () => { await stopServer(t); });

describe('registration', () => {
  it('creates an account and returns a token', async () => {
    const username = uniqueName();
    const res = await t.api.post('/api/auth/register').send({ username, password: 'long-enough-1' }).expect(201);

    expect(res.body.user).toEqual({ id: expect.any(Number), username });
    expect(res.body.token).toMatch(/^[\w-]+\.[\w-]+\.[\w-]+$/);
  });

  it('rejects a username that is already taken, ignoring case', async () => {
    const user = await register(t);
    const res = await t.api.post('/api/auth/register')
      .send({ username: user.username.toUpperCase(), password: 'long-enough-1' }).expect(409);
    expect(res.body.error).toBe('That username is taken');
  });

  it.each([
    ['too short a username', { username: 'ab', password: 'long-enough-1' }, 'username'],
    ['spaces in the username', { username: 'has space', password: 'long-enough-1' }, 'username'],
    ['too short a password', { username: uniqueName(), password: 'short' }, 'password'],
  ])('rejects %s', async (_case, body, field) => {
    const res = await t.api.post('/api/auth/register').send(body).expect(400);
    expect(res.body.fields).toHaveProperty(field);
  });
});

describe('login', () => {
  it('returns a token for the right password', async () => {
    const user = await register(t);
    const res = await t.api.post('/api/auth/login')
      .send({ username: user.username, password: 'correct-horse-1' }).expect(200);

    const me = await t.api.get('/api/me').set('Authorization', `Bearer ${res.body.token}`).expect(200);
    expect(me.body.username).toBe(user.username);
  });

  it('gives the same 401 for a wrong password and an unknown user', async () => {
    const user = await register(t);
    const wrong = await t.api.post('/api/auth/login').send({ username: user.username, password: 'nope-nope' });
    const unknown = await t.api.post('/api/auth/login').send({ username: uniqueName(), password: 'nope-nope' });

    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(wrong.body).toEqual(unknown.body);
  });
});

describe('protected routes', () => {
  it.each(['', 'Bearer not-a-token', 'Bearer a.b.c'])('reject the Authorization header %j', async (header) => {
    const req = t.api.get('/api/rooms');
    if (header) req.set('Authorization', header);
    await req.expect(401);
  });

  it('rejects a socket connection without a valid token', async () => {
    const socket = connect(t.url, { auth: { token: 'forged' }, transports: ['websocket'], forceNew: true });
    const error = await new Promise<Error>((resolve) => socket.once('connect_error', resolve));
    socket.disconnect();
    expect(error.message).toBe('unauthorized');
  });
});
