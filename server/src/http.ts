import express, { type Request, type Response } from 'express';
import { z } from 'zod';
import type { Auth } from './auth.ts';
import type { Store, User } from './store.ts';

export const USERNAME = z.string().trim().regex(/^[a-zA-Z0-9_.-]{3,20}$/,
  'Use 3-20 letters, digits, dots, dashes or underscores');
export const PASSWORD = z.string().min(8, 'Use at least 8 characters').max(72);
export const ROOM_NAME = z.string().trim().regex(/^[a-z0-9-]{2,30}$/,
  'Use 2-30 lowercase letters, digits or dashes');

const credentials = z.object({ username: USERNAME, password: PASSWORD });
const loginBody = z.object({ username: z.string().trim().min(1), password: z.string().min(1) });

/** Hooks the HTTP layer calls so connected clients hear about changes made over REST. */
export interface Notifier {
  roomCreated(roomId: number): void;
  roomJoined(userId: number, roomId: number): void;
}

function invalid(res: Response, error: z.ZodError): void {
  const fields: Record<string, string> = {};
  for (const issue of error.issues) {
    fields[issue.path.join('.') || 'body'] ??= issue.message;
  }
  res.status(400).json({ error: 'Validation failed', fields });
}

function roomIdParam(req: Request): number {
  const id = Number(req.params.roomId);
  return Number.isInteger(id) && id > 0 ? id : -1;
}

export function apiRouter(store: Store, auth: Auth, notify: Notifier): express.Router {
  const api = express.Router();
  const me = (res: Response): User => res.locals.user as User;

  api.post('/auth/register', async (req, res) => {
    const parsed = credentials.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    const { username, password } = parsed.data;
    if (store.findUserByName(username)) {
      return void res.status(409).json({ error: 'That username is taken' });
    }
    const user = store.createUser(username, await auth.hash(password));
    res.status(201).json({ token: auth.issue(user), user });
  });

  api.post('/auth/login', async (req, res) => {
    const parsed = loginBody.safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    const found = store.findUserByName(parsed.data.username);
    // Same answer for unknown users and wrong passwords: no user enumeration.
    if (!found || !(await auth.verifyPassword(parsed.data.password, found.passwordHash))) {
      return void res.status(401).json({ error: 'Invalid username or password' });
    }
    const user = { id: found.id, username: found.username };
    res.json({ token: auth.issue(user), user });
  });

  api.get('/me', auth.required, (_req, res) => {
    res.json(me(res));
  });

  api.get('/rooms', auth.required, (_req, res) => {
    res.json(store.roomsFor(me(res).id));
  });

  api.post('/rooms', auth.required, (req, res) => {
    const parsed = z.object({ name: ROOM_NAME }).safeParse(req.body);
    if (!parsed.success) return invalid(res, parsed.error);
    if (store.roomNameTaken(parsed.data.name)) {
      return void res.status(409).json({ error: 'A room with that name already exists' });
    }
    const id = store.createRoom(parsed.data.name, me(res).id);
    notify.roomCreated(id);
    notify.roomJoined(me(res).id, id);
    res.status(201).json(store.room(id, me(res).id));
  });

  api.post('/rooms/:roomId/join', auth.required, (req, res) => {
    const roomId = roomIdParam(req);
    if (!store.roomExists(roomId)) return void res.status(404).json({ error: 'Room not found' });
    store.join(me(res).id, roomId);
    notify.roomJoined(me(res).id, roomId);
    res.json(store.room(roomId, me(res).id));
  });

  api.get('/rooms/:roomId/messages', auth.required, (req, res) => {
    const roomId = roomIdParam(req);
    if (!store.roomExists(roomId)) return void res.status(404).json({ error: 'Room not found' });
    if (!store.isMember(me(res).id, roomId)) {
      return void res.status(403).json({ error: 'Join the room to read its messages' });
    }
    const query = z.object({
      limit: z.coerce.number().int().min(1).max(100).default(50),
      before: z.coerce.number().int().positive().optional(),
    }).safeParse(req.query);
    if (!query.success) return invalid(res, query.error);
    res.json({
      messages: store.messages(roomId, query.data.limit, query.data.before),
      reads: store.readStates(roomId),
    });
  });

  return api;
}
