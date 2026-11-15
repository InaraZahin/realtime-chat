import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createRoom, joinRoom, register, startServer, stopServer, uniqueName, type TestServer } from './helpers.ts';

let t: TestServer;
beforeAll(async () => { t = await startServer(); });
afterAll(async () => { await stopServer(t); });

const as = (token: string) => ({ Authorization: `Bearer ${token}` });

describe('rooms', () => {
  it('lists a new room for everyone, joined only for its creator', async () => {
    const owner = await register(t);
    const other = await register(t);
    const name = uniqueName('room');
    const id = await createRoom(t, owner, name);

    const forOwner = (await t.api.get('/api/rooms').set(as(owner.token))).body;
    const forOther = (await t.api.get('/api/rooms').set(as(other.token))).body;
    expect(forOwner).toContainEqual(expect.objectContaining({ id, name, joined: true, memberCount: 1 }));
    expect(forOther).toContainEqual(expect.objectContaining({ id, name, joined: false, unread: 0 }));
  });

  it('rejects duplicate and badly formatted names', async () => {
    const owner = await register(t);
    const name = uniqueName('room');
    await createRoom(t, owner, name);

    await t.api.post('/api/rooms').set(as(owner.token)).send({ name: name.toUpperCase() })
      .expect(400); // upper case is invalid before it is a duplicate
    await t.api.post('/api/rooms').set(as(owner.token)).send({ name }).expect(409);
    await t.api.post('/api/rooms').set(as(owner.token)).send({ name: 'Has Spaces' }).expect(400);
  });

  it('only members can read the history', async () => {
    const owner = await register(t);
    const outsider = await register(t);
    const id = await createRoom(t, owner);

    await t.api.get(`/api/rooms/${id}/messages`).set(as(outsider.token)).expect(403);
    await joinRoom(t, outsider, id);
    const res = await t.api.get(`/api/rooms/${id}/messages`).set(as(outsider.token)).expect(200);
    expect(res.body.messages).toEqual([]);
  });

  it('returns 404 for rooms that do not exist', async () => {
    const user = await register(t);
    await t.api.post('/api/rooms/999999/join').set(as(user.token)).expect(404);
    await t.api.get('/api/rooms/999999/messages').set(as(user.token)).expect(404);
    await t.api.get('/api/rooms/not-a-number/messages').set(as(user.token)).expect(404);
  });
});
