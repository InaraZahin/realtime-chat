import { useCallback, useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { api } from './api.ts';
import type { Message, ReadState, Room, Session, User } from './types.ts';

type Ack = { ok: true; message: Message } | { ok: false; error: string };

const TYPING_IDLE_MS = 2000;
const TYPING_EXPIRY_MS = 4000;

/** Combines two message lists without duplicates, in server order (ids are sequential). */
function mergeMessages(current: Message[] | undefined, incoming: Message[]): Message[] {
  const byId = new Map<number, Message>();
  for (const m of current ?? []) byId.set(m.id, m);
  for (const m of incoming) byId.set(m.id, m);
  return [...byId.values()].sort((a, b) => a.id - b.id);
}

/** All chat state and the socket connection, for the signed-in user. */
export function useChat(session: Session, onUnauthorized: () => void) {
  const { token, user } = session;
  const socketRef = useRef<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [rooms, setRooms] = useState<Room[]>([]);
  const [activeRoomId, setActiveRoomId] = useState<number | null>(null);
  const [messages, setMessages] = useState<Record<number, Message[]>>({});
  const [reads, setReads] = useState<Record<number, Record<number, ReadState>>>({});
  const [online, setOnline] = useState<User[]>([]);
  const [typing, setTyping] = useState<Record<number, Record<string, number>>>({});

  const activeRef = useRef<number | null>(null);
  activeRef.current = activeRoomId;

  /**
   * Ids of messages from others that arrived live and are not yet read, per room. A room-list
   * snapshot from the server may be older than these, so they are re-applied on top of it
   * instead of being lost when the snapshot replaces local state.
   */
  const unseen = useRef<Map<number, Set<number>>>(new Map());

  const refreshRooms = useCallback(async () => {
    try {
      const snapshot = await api.rooms(token);
      setRooms(snapshot.map((room) => {
        const live = unseen.current.get(room.id);
        if (!live) return room;
        for (const id of live) if (id <= room.lastMessageId) live.delete(id); // already counted by the server
        return { ...room, unread: room.unread + live.size };
      }));
    } catch (e) {
      if ((e as { status?: number }).status === 401) onUnauthorized();
    }
  }, [token, onUnauthorized]);

  const markRead = useCallback((roomId: number, messageId: number) => {
    if (document.visibilityState !== 'visible') return;
    socketRef.current?.emit('room:read', { roomId, messageId });
    unseen.current.delete(roomId);
    setRooms((all) => all.map((r) => (r.id === roomId ? { ...r, unread: 0 } : r)));
  }, []);

  // Socket lifecycle.
  useEffect(() => {
    // WebSocket only: no long-polling fallback, so no sticky sessions are needed behind a load balancer.
    const socket = io({ auth: { token }, transports: ['websocket'] });
    socketRef.current = socket;

    socket.on('connect', () => setConnected(true));
    socket.on('disconnect', () => setConnected(false));
    socket.on('connect_error', (err) => {
      if (err.message === 'unauthorized') onUnauthorized();
    });
    socket.on('presence', (list: User[]) => setOnline(list));
    socket.on('room:created', () => void refreshRooms());
    socket.on('room:members', () => void refreshRooms());

    socket.on('message:new', (message: Message) => {
      setMessages((all) => ({ ...all, [message.roomId]: mergeMessages(all[message.roomId], [message]) }));
      setTyping((all) => {
        const room = { ...(all[message.roomId] ?? {}) };
        delete room[message.author.username];
        return { ...all, [message.roomId]: room };
      });
      if (message.author.id === user.id) return;
      if (activeRef.current === message.roomId) {
        markRead(message.roomId, message.id);
      } else {
        const live = unseen.current.get(message.roomId) ?? new Set<number>();
        live.add(message.id);
        unseen.current.set(message.roomId, live);
        setRooms((all) => all.map((r) => (r.id === message.roomId && message.id > r.lastMessageId
          ? { ...r, unread: r.unread + 1, lastMessageId: message.id } : r)));
      }
    });

    socket.on('room:read', (state: ReadState & { roomId: number }) => {
      setReads((all) => ({
        ...all,
        [state.roomId]: { ...(all[state.roomId] ?? {}), [state.userId]: state },
      }));
    });

    socket.on('typing', ({ roomId, username, isTyping }: { roomId: number; username: string; isTyping: boolean }) => {
      setTyping((all) => {
        const room = { ...(all[roomId] ?? {}) };
        if (isTyping) room[username] = Date.now() + TYPING_EXPIRY_MS;
        else delete room[username];
        return { ...all, [roomId]: room };
      });
    });

    void refreshRooms();
    return () => {
      socket.disconnect();
      socketRef.current = null;
    };
  }, [token, user.id, refreshRooms, markRead, onUnauthorized]);

  // Expire typing indicators whose "stopped typing" event never arrived (e.g. the tab closed).
  useEffect(() => {
    const timer = setInterval(() => {
      const now = Date.now();
      setTyping((all) => {
        let changed = false;
        const next: typeof all = {};
        for (const [roomId, users] of Object.entries(all)) {
          next[Number(roomId)] = Object.fromEntries(Object.entries(users).filter(([, until]) => {
            const keep = until > now;
            changed ||= !keep;
            return keep;
          }));
        }
        return changed ? next : all;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const openRoom = useCallback(async (roomId: number) => {
    setActiveRoomId(roomId);
    const { messages: history, reads: states } = await api.messages(token, roomId);
    // Merge rather than replace: messages may have arrived (or been sent) while history loaded.
    setMessages((all) => ({ ...all, [roomId]: mergeMessages(all[roomId], history) }));
    setReads((all) => ({ ...all, [roomId]: Object.fromEntries(states.map((s) => [s.userId, s])) }));
    const last = history.at(-1);
    if (last) markRead(roomId, last.id);
    else setRooms((all) => all.map((r) => (r.id === roomId ? { ...r, unread: 0 } : r)));
  }, [token, markRead]);

  const createRoom = useCallback(async (name: string) => {
    const room = await api.createRoom(token, name);
    await refreshRooms();
    await openRoom(room.id);
  }, [token, refreshRooms, openRoom]);

  const joinRoom = useCallback(async (roomId: number) => {
    await api.joinRoom(token, roomId);
    await refreshRooms();
    await openRoom(roomId);
  }, [token, refreshRooms, openRoom]);

  const send = useCallback(async (roomId: number, body: string): Promise<string | null> => {
    const ack = (await socketRef.current?.timeout(5000).emitWithAck('message:send', { roomId, body })
      .catch(() => ({ ok: false, error: 'Not connected. Try again.' }))) as Ack | undefined;
    if (!ack?.ok) return ack?.error ?? 'Not connected. Try again.';
    setMessages((all) => ({ ...all, [roomId]: mergeMessages(all[roomId], [ack.message]) }));
    return null;
  }, []);

  // Typing: announce once when typing starts, and "stopped" after a pause or on send.
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isTypingRef = useRef(false);
  const stopTyping = useCallback((roomId: number) => {
    if (typingTimer.current) clearTimeout(typingTimer.current);
    if (isTypingRef.current) socketRef.current?.emit('typing', { roomId, isTyping: false });
    isTypingRef.current = false;
  }, []);
  const notifyTyping = useCallback((roomId: number) => {
    if (!isTypingRef.current) socketRef.current?.emit('typing', { roomId, isTyping: true });
    isTypingRef.current = true;
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => stopTyping(roomId), TYPING_IDLE_MS);
  }, [stopTyping]);

  return {
    user, connected, rooms, activeRoomId, online,
    messages: activeRoomId ? messages[activeRoomId] ?? [] : [],
    reads: activeRoomId ? reads[activeRoomId] ?? {} : {},
    typingUsers: activeRoomId ? Object.keys(typing[activeRoomId] ?? {}) : [],
    openRoom, createRoom, joinRoom, send, notifyTyping, stopTyping,
  };
}
