import type { Db } from './db.ts';

export interface User {
  id: number;
  username: string;
}

export interface Room {
  id: number;
  name: string;
  createdBy: string;
  memberCount: number;
  joined: boolean;
  unread: number;
  /** Id of the newest message when this snapshot was taken; lets clients merge live updates safely. */
  lastMessageId: number;
}

export interface Message {
  id: number;
  roomId: number;
  author: User;
  body: string;
  createdAt: string;
}

export interface ReadState {
  userId: number;
  username: string;
  lastReadMessageId: number;
}

/** All SQL lives here, so routes and socket handlers deal only in plain objects. */
export class Store {
  private readonly db: Db;

  constructor(db: Db) {
    this.db = db;
  }

  createUser(username: string, passwordHash: string): User {
    const row = this.db
      .prepare('INSERT INTO users (username, password_hash) VALUES (?, ?) RETURNING id, username')
      .get(username, passwordHash) as unknown as User;
    return { id: row.id, username: row.username };
  }

  findUserByName(username: string): (User & { passwordHash: string }) | undefined {
    const row = this.db
      .prepare('SELECT id, username, password_hash AS passwordHash FROM users WHERE username = ?')
      .get(username) as (User & { passwordHash: string }) | undefined;
    return row ? { ...row } : undefined;
  }

  findUser(id: number): User | undefined {
    const row = this.db.prepare('SELECT id, username FROM users WHERE id = ?').get(id) as User | undefined;
    return row ? { ...row } : undefined;
  }

  roomNameTaken(name: string): boolean {
    return this.db.prepare('SELECT 1 FROM rooms WHERE name = ?').get(name) !== undefined;
  }

  createRoom(name: string, creatorId: number): number {
    const { id } = this.db
      .prepare('INSERT INTO rooms (name, created_by) VALUES (?, ?) RETURNING id')
      .get(name, creatorId) as { id: number };
    this.join(creatorId, id);
    return id;
  }

  roomExists(roomId: number): boolean {
    return this.db.prepare('SELECT 1 FROM rooms WHERE id = ?').get(roomId) !== undefined;
  }

  join(userId: number, roomId: number): void {
    // New members start with the existing history marked as read.
    this.db
      .prepare(`INSERT OR IGNORE INTO memberships (user_id, room_id, last_read_message_id)
                VALUES (?, ?, COALESCE((SELECT MAX(id) FROM messages WHERE room_id = ?), 0))`)
      .run(userId, roomId, roomId);
  }

  isMember(userId: number, roomId: number): boolean {
    return this.db.prepare('SELECT 1 FROM memberships WHERE user_id = ? AND room_id = ?')
      .get(userId, roomId) !== undefined;
  }

  memberRoomIds(userId: number): number[] {
    return (this.db.prepare('SELECT room_id AS id FROM memberships WHERE user_id = ?').all(userId) as { id: number }[])
      .map((r) => r.id);
  }

  /** Every room, with whether the user joined it and how many unread messages they have there. */
  roomsFor(userId: number): Room[] {
    const rows = this.db.prepare(`
      SELECT r.id, r.name, u.username AS createdBy,
             (SELECT COUNT(*) FROM memberships m2 WHERE m2.room_id = r.id) AS memberCount,
             m.user_id IS NOT NULL AS joined,
             CASE WHEN m.user_id IS NULL THEN 0 ELSE
               (SELECT COUNT(*) FROM messages msg
                WHERE msg.room_id = r.id AND msg.id > m.last_read_message_id AND msg.user_id != ?)
             END AS unread,
             COALESCE((SELECT MAX(id) FROM messages msg WHERE msg.room_id = r.id), 0) AS lastMessageId
      FROM rooms r
      JOIN users u ON u.id = r.created_by
      LEFT JOIN memberships m ON m.room_id = r.id AND m.user_id = ?
      ORDER BY r.name COLLATE NOCASE`).all(userId, userId) as unknown as Room[];
    return rows.map((r) => ({ ...r, joined: Boolean(r.joined) }));
  }

  room(roomId: number, userId: number): Room | undefined {
    return this.roomsFor(userId).find((r) => r.id === roomId);
  }

  addMessage(roomId: number, userId: number, body: string): Message {
    const row = this.db
      .prepare('INSERT INTO messages (room_id, user_id, body) VALUES (?, ?, ?) RETURNING id, created_at AS createdAt')
      .get(roomId, userId, body) as { id: number; createdAt: string };
    // Your own message counts as read by you.
    this.markRead(userId, roomId, row.id);
    return { id: row.id, roomId, author: this.findUser(userId)!, body, createdAt: row.createdAt };
  }

  /** Newest-last page of history; pass `before` (a message id) to page backwards. */
  messages(roomId: number, limit: number, before?: number): Message[] {
    const rows = this.db.prepare(`
      SELECT m.id, m.room_id AS roomId, m.body, m.created_at AS createdAt, u.id AS userId, u.username
      FROM messages m JOIN users u ON u.id = m.user_id
      WHERE m.room_id = ? AND m.id < ?
      ORDER BY m.id DESC LIMIT ?`).all(roomId, before ?? Number.MAX_SAFE_INTEGER, limit) as {
      id: number; roomId: number; body: string; createdAt: string; userId: number; username: string;
    }[];
    return rows.reverse().map((r) => ({
      id: r.id, roomId: r.roomId, body: r.body, createdAt: r.createdAt,
      author: { id: r.userId, username: r.username },
    }));
  }

  /** Moves the read marker forward only, never back. Returns the marker now stored. */
  markRead(userId: number, roomId: number, messageId: number): number {
    this.db.prepare(`UPDATE memberships SET last_read_message_id = MAX(last_read_message_id, ?)
                     WHERE user_id = ? AND room_id = ?`).run(messageId, userId, roomId);
    const row = this.db.prepare('SELECT last_read_message_id AS id FROM memberships WHERE user_id = ? AND room_id = ?')
      .get(userId, roomId) as { id: number } | undefined;
    return row?.id ?? 0;
  }

  readStates(roomId: number): ReadState[] {
    return (this.db.prepare(`
      SELECT u.id AS userId, u.username, m.last_read_message_id AS lastReadMessageId
      FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.room_id = ?`).all(roomId) as unknown as ReadState[])
      .map((r) => ({ ...r }));
  }
}
