import type { Server, Socket } from 'socket.io';
import { z } from 'zod';
import type { Auth } from './auth.ts';
import type { Notifier } from './http.ts';
import type { Store, User } from './store.ts';

export const MAX_MESSAGE_LENGTH = 1000;

const sendMessage = z.object({
  roomId: z.number().int().positive(),
  body: z.string().trim().min(1, 'Message is empty').max(MAX_MESSAGE_LENGTH, 'Message is too long'),
});
const typing = z.object({ roomId: z.number().int().positive(), isTyping: z.boolean() });
const read = z.object({ roomId: z.number().int().positive(), messageId: z.number().int().positive() });

type Ack = (response: { ok: true; [key: string]: unknown } | { ok: false; error: string }) => void;

const channel = (roomId: number) => `room:${roomId}`;
const userChannel = (userId: number) => `user:${userId}`;

/**
 * Real-time layer. Every connection must present a valid JWT. Sockets join one channel per
 * room the user belongs to, plus a private channel for their own events.
 */
export function attachSockets(io: Server, store: Store, auth: Auth): Notifier {
  const connections = new Map<number, { username: string; sockets: number }>();

  const broadcastPresence = () => {
    io.emit('presence', [...connections.entries()].map(([id, c]) => ({ id, username: c.username })));
  };

  io.use((socket, next) => {
    const user = auth.verify(socket.handshake.auth?.token as string | undefined);
    if (!user) return next(new Error('unauthorized'));
    socket.data.user = user;
    next();
  });

  io.on('connection', (socket: Socket) => {
    const user = socket.data.user as User;
    socket.join(userChannel(user.id));
    for (const roomId of store.memberRoomIds(user.id)) socket.join(channel(roomId));

    const entry = connections.get(user.id) ?? { username: user.username, sockets: 0 };
    entry.sockets += 1;
    connections.set(user.id, entry);
    broadcastPresence();

    socket.on('message:send', (payload: unknown, ack?: Ack) => {
      const parsed = sendMessage.safeParse(payload);
      if (!parsed.success) return ack?.({ ok: false, error: parsed.error.issues[0].message });
      const { roomId, body } = parsed.data;
      if (!store.isMember(user.id, roomId)) return ack?.({ ok: false, error: 'Not a member of this room' });
      const message = store.addMessage(roomId, user.id, body);
      io.to(channel(roomId)).emit('message:new', message);
      io.to(channel(roomId)).emit('room:read', { roomId, userId: user.id, username: user.username,
        lastReadMessageId: message.id });
      ack?.({ ok: true, message });
    });

    socket.on('typing', (payload: unknown) => {
      const parsed = typing.safeParse(payload);
      if (!parsed.success || !store.isMember(user.id, parsed.data.roomId)) return;
      socket.to(channel(parsed.data.roomId)).emit('typing', {
        roomId: parsed.data.roomId, username: user.username, isTyping: parsed.data.isTyping,
      });
    });

    socket.on('room:read', (payload: unknown) => {
      const parsed = read.safeParse(payload);
      if (!parsed.success || !store.isMember(user.id, parsed.data.roomId)) return;
      const lastReadMessageId = store.markRead(user.id, parsed.data.roomId, parsed.data.messageId);
      io.to(channel(parsed.data.roomId)).emit('room:read', {
        roomId: parsed.data.roomId, userId: user.id, username: user.username, lastReadMessageId,
      });
    });

    socket.on('disconnect', () => {
      const current = connections.get(user.id);
      if (!current) return;
      current.sockets -= 1;
      if (current.sockets <= 0) connections.delete(user.id);
      broadcastPresence();
    });
  });

  return {
    roomCreated(roomId) {
      io.emit('room:created', { roomId });
    },
    roomJoined(userId, roomId) {
      // Subscribe all of the user's open tabs to the room's channel.
      io.in(userChannel(userId)).socketsJoin(channel(roomId));
      io.to(channel(roomId)).emit('room:members', { roomId });
    },
  };
}
