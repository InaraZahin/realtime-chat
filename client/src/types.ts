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

export interface Session {
  token: string;
  user: User;
}
