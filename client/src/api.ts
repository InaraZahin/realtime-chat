import type { Message, ReadState, Room, Session } from './types.ts';

export class ApiError extends Error {
  readonly status: number;
  readonly fields: Record<string, string>;

  constructor(status: number, message: string, fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

async function call<T>(path: string, init: RequestInit = {}, token?: string): Promise<T> {
  const res = await fetch(`/api${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(res.status, body.error ?? 'Something went wrong', body.fields);
  return body as T;
}

export const api = {
  register: (username: string, password: string) =>
    call<Session>('/auth/register', { method: 'POST', body: JSON.stringify({ username, password }) }),
  login: (username: string, password: string) =>
    call<Session>('/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) }),
  rooms: (token: string) => call<Room[]>('/rooms', {}, token),
  createRoom: (token: string, name: string) =>
    call<Room>('/rooms', { method: 'POST', body: JSON.stringify({ name }) }, token),
  joinRoom: (token: string, roomId: number) => call<Room>(`/rooms/${roomId}/join`, { method: 'POST' }, token),
  messages: (token: string, roomId: number) =>
    call<{ messages: Message[]; reads: ReadState[] }>(`/rooms/${roomId}/messages?limit=100`, {}, token),
};
