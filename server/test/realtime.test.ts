import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  connectAs, createRoom, emitWithAck, joinRoom, nextEvent, noEvent, register, startServer, stopServer,
  type TestServer,
} from './helpers.ts';

let t: TestServer;
beforeAll(async () => { t = await startServer(); });
afterAll(async () => { await stopServer(t); });

interface Message { id: number; roomId: number; body: string; author: { username: string } }
type Ack = { ok: true; message: Message } | { ok: false; error: string };

async function twoMembersInARoom() {
  const alice = await register(t);
  const bob = await register(t);
  const roomId = await createRoom(t, alice);
  await joinRoom(t, bob, roomId);
  return { alice, bob, roomId, a: await connectAs(t, alice), b: await connectAs(t, bob) };
}

describe('messages', () => {
  it('are delivered to every member instantly and stored in the history', async () => {
    const { alice, bob, roomId, a, b } = await twoMembersInARoom();
    const received = nextEvent<Message>(b, 'message:new');

    const ack = await emitWithAck<Ack>(a, 'message:send', { roomId, body: '  hello bob  ' });

    expect(ack.ok).toBe(true);
    const message = await received;
    expect(message).toMatchObject({ roomId, body: 'hello bob', author: { username: alice.username } });
    const history = await t.api.get(`/api/rooms/${roomId}/messages`).set('Authorization', `Bearer ${bob.token}`);
    expect(history.body.messages.map((m: Message) => m.body)).toEqual(['hello bob']);
  });

  it('are not delivered to people outside the room', async () => {
    const { roomId, a } = await twoMembersInARoom();
    const outsider = await connectAs(t, await register(t));

    const silence = noEvent(outsider, 'message:new');
    await emitWithAck<Ack>(a, 'message:send', { roomId, body: 'members only' });
    await silence;
  });

  it.each([
    ['empty', '   ', 'Message is empty'],
    ['too long', 'x'.repeat(1001), 'Message is too long'],
  ])('rejects an %s message', async (_case, body, error) => {
    const { roomId, a } = await twoMembersInARoom();
    expect(await emitWithAck<Ack>(a, 'message:send', { roomId, body })).toEqual({ ok: false, error });
  });

  it('cannot be sent to a room you have not joined', async () => {
    const { roomId } = await twoMembersInARoom();
    const outsider = await connectAs(t, await register(t));
    expect(await emitWithAck<Ack>(outsider, 'message:send', { roomId, body: 'hi' }))
      .toEqual({ ok: false, error: 'Not a member of this room' });
  });

  it('pages backwards through history', async () => {
    const { bob, roomId, a } = await twoMembersInARoom();
    for (const n of [1, 2, 3, 4, 5]) await emitWithAck(a, 'message:send', { roomId, body: `m${n}` });
    const auth = { Authorization: `Bearer ${bob.token}` };

    const latest = (await t.api.get(`/api/rooms/${roomId}/messages?limit=2`).set(auth)).body.messages;
    const older = (await t.api.get(`/api/rooms/${roomId}/messages?limit=2&before=${latest[0].id}`).set(auth))
      .body.messages;

    expect(latest.map((m: Message) => m.body)).toEqual(['m4', 'm5']);
    expect(older.map((m: Message) => m.body)).toEqual(['m2', 'm3']);
  });
});

describe('typing, presence, unread and read receipts', () => {
  it('broadcasts typing to the other members only', async () => {
    const { alice, roomId, a, b } = await twoMembersInARoom();
    const seenByBob = nextEvent(b, 'typing');
    const echoToAlice = noEvent(a, 'typing');

    a.emit('typing', { roomId, isTyping: true });

    expect(await seenByBob).toEqual({ roomId, username: alice.username, isTyping: true });
    await echoToAlice;
  });

  it('tracks who is online and drops users when their last tab closes', async () => {
    const watcher = await connectAs(t, await register(t));
    const carol = await register(t);

    const online = nextEvent<{ username: string }[]>(watcher, 'presence',
      (list) => list.some((u) => u.username === carol.username));
    const tab1 = await connectAs(t, carol);
    const tab2 = await connectAs(t, carol);
    await online;

    // Closing one tab broadcasts presence again, but carol must still be listed: a tab is open.
    const afterFirstTab = nextEvent<{ username: string }[]>(watcher, 'presence');
    tab1.disconnect();
    expect((await afterFirstTab).map((u) => u.username)).toContain(carol.username);
    const offline = nextEvent<{ username: string }[]>(watcher, 'presence',
      (list) => !list.some((u) => u.username === carol.username));
    tab2.disconnect();
    await offline;
  });

  it('counts unread messages and clears them when read', async () => {
    const { bob, roomId, a, b } = await twoMembersInARoom();
    const auth = { Authorization: `Bearer ${bob.token}` };
    await emitWithAck(a, 'message:send', { roomId, body: 'one' });
    const ack = await emitWithAck<Ack>(a, 'message:send', { roomId, body: 'two' });

    const unread = async () => (await t.api.get('/api/rooms').set(auth)).body
      .find((r: { id: number }) => r.id === roomId).unread;
    expect(await unread()).toBe(2);

    const receipt = nextEvent<{ username: string; lastReadMessageId: number }>(a, 'room:read',
      (r) => r.username === bob.username);
    b.emit('room:read', { roomId, messageId: ack.ok ? ack.message.id : 0 });

    expect((await receipt).lastReadMessageId).toBe(ack.ok ? ack.message.id : -1);
    expect(await unread()).toBe(0);
  });

  it('never moves a read marker backwards', async () => {
    const { roomId, a, b, bob } = await twoMembersInARoom();
    const first = await emitWithAck<Ack>(a, 'message:send', { roomId, body: 'one' });
    const second = await emitWithAck<Ack>(a, 'message:send', { roomId, body: 'two' });
    const id = (ack: Ack) => (ack.ok ? ack.message.id : 0);

    b.emit('room:read', { roomId, messageId: id(second) });
    const stale = nextEvent<{ username: string; lastReadMessageId: number }>(a, 'room:read',
      (r) => r.username === bob.username);
    b.emit('room:read', { roomId, messageId: id(first) });

    expect((await stale).lastReadMessageId).toBe(id(second));
  });

  it('subscribes a member to a room they join while connected', async () => {
    const alice = await register(t);
    const bob = await register(t);
    const roomId = await createRoom(t, alice);
    const a = await connectAs(t, alice);
    const b = await connectAs(t, bob);

    await joinRoom(t, bob, roomId); // joined over HTTP after the socket connected
    const received = nextEvent<Message>(b, 'message:new');
    await emitWithAck(a, 'message:send', { roomId, body: 'welcome' });

    expect((await received).body).toBe('welcome');
  });
});
