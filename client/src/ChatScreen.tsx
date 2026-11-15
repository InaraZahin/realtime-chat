import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { ApiError } from './api.ts';
import type { Message, ReadState, Session } from './types.ts';
import { useChat } from './useChat.ts';

export function ChatScreen({ session, onSignOut }: { session: Session; onSignOut: () => void }) {
  const signOut = useCallback(() => onSignOut(), [onSignOut]);
  const chat = useChat(session, signOut);
  const active = chat.rooms.find((r) => r.id === chat.activeRoomId);
  const joined = chat.rooms.filter((r) => r.joined);
  const others = chat.rooms.filter((r) => !r.joined);

  return (
    <div className="layout">
      <aside className="sidebar">
        <header className="me">
          <span className="avatar" aria-hidden>{session.user.username[0].toUpperCase()}</span>
          <span className="me-name">{session.user.username}</span>
          <span className={chat.connected ? 'dot online' : 'dot'} role="status"
            aria-label={chat.connected ? 'Connected' : 'Reconnecting'} />
          <button type="button" className="link" onClick={signOut}>Sign out</button>
        </header>

        <nav aria-label="Rooms">
          <h2>Your rooms</h2>
          <ul aria-label="Your rooms" className="rooms">
            {joined.map((room) => (
              <li key={room.id}>
                <button type="button" className={room.id === chat.activeRoomId ? 'room active' : 'room'}
                  aria-current={room.id === chat.activeRoomId ? 'true' : undefined}
                  onClick={() => void chat.openRoom(room.id)}>
                  <span># {room.name}</span>
                  {room.unread > 0 && (
                    <span className="badge" aria-label={`${room.unread} unread`}>{room.unread}</span>
                  )}
                </button>
              </li>
            ))}
            {joined.length === 0 && <li className="muted small">Create or join a room to start.</li>}
          </ul>

          {others.length > 0 && (
            <>
              <h2>Other rooms</h2>
              <ul aria-label="Other rooms" className="rooms">
                {others.map((room) => (
                  <li key={room.id} className="room other">
                    <span># {room.name}</span>
                    <button type="button" className="small-btn" aria-label={`Join ${room.name}`}
                      onClick={() => void chat.joinRoom(room.id)}>Join</button>
                  </li>
                ))}
              </ul>
            </>
          )}
          <NewRoomForm onCreate={chat.createRoom} />
        </nav>

        <section aria-labelledby="online-heading">
          <h2 id="online-heading">Online — {chat.online.length}</h2>
          <ul aria-label="Online" className="people">
            {chat.online.map((u) => (
              <li key={u.id}><span className="dot online" aria-hidden />{u.username}</li>
            ))}
          </ul>
        </section>
      </aside>

      <main className="conversation">
        {active ? (
          <>
            <header className="room-header">
              <h2># {active.name}</h2>
              <span className="muted small">{active.memberCount} member{active.memberCount === 1 ? '' : 's'}</span>
            </header>
            <MessageList messages={chat.messages} me={session.user.id} reads={chat.reads} />
            <p className="typing" role="status">{typingText(chat.typingUsers)}</p>
            <Composer key={active.id} roomId={active.id} roomName={active.name} send={chat.send}
              onTyping={chat.notifyTyping} onStopTyping={chat.stopTyping} />
          </>
        ) : (
          <div className="empty">
            <h2>Pick a room</h2>
            <p className="muted">Choose a room on the left, or create a new one.</p>
          </div>
        )}
      </main>
    </div>
  );
}

function typingText(users: string[]): string {
  if (users.length === 0) return '';
  if (users.length === 1) return `${users[0]} is typing…`;
  if (users.length === 2) return `${users[0]} and ${users[1]} are typing…`;
  return 'Several people are typing…';
}

function NewRoomForm({ onCreate }: { onCreate: (name: string) => Promise<void> }) {
  const [name, setName] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    try {
      await onCreate(name.trim());
      setName('');
    } catch (e) {
      const err = e as ApiError;
      setError(Object.values(err.fields ?? {})[0] ?? err.message);
    }
  };

  return (
    <form className="new-room" onSubmit={submit} aria-label="Create a room">
      <input aria-label="New room name" placeholder="new-room-name" value={name}
        onChange={(e) => setName(e.target.value.toLowerCase())} />
      <button type="submit" className="small-btn" disabled={!name.trim()}>Create room</button>
      {error && <p role="alert" className="error small">{error}</p>}
    </form>
  );
}

function MessageList({ messages, me, reads }: { messages: Message[]; me: number; reads: Record<number, ReadState> }) {
  const bottom = useRef<HTMLDivElement>(null);
  useEffect(() => {
    // Block body on purpose: newer browsers return a Promise from scrollIntoView, and a value
    // returned from an effect would be treated by React as its cleanup function.
    bottom.current?.scrollIntoView({ block: 'end' });
  }, [messages.length]);

  const myLast = [...messages].reverse().find((m) => m.author.id === me);
  const seenBy = myLast
    ? Object.values(reads).filter((r) => r.userId !== me && r.lastReadMessageId >= myLast.id).map((r) => r.username)
    : [];

  return (
    <div className="messages">
      <ol aria-label="Messages">
        {messages.map((m) => (
          <li key={m.id} className={m.author.id === me ? 'message mine' : 'message'}>
            <div className="meta">
              <strong>{m.author.username}</strong>
              <time dateTime={m.createdAt}>
                {new Date(m.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </time>
            </div>
            <p className="body">{m.body}</p>
            {m.id === myLast?.id && seenBy.length > 0 && (
              <p className="seen">Seen by {seenBy.sort().join(', ')}</p>
            )}
          </li>
        ))}
      </ol>
      {messages.length === 0 && <p className="muted center">No messages yet. Say hello 👋</p>}
      <div ref={bottom} />
    </div>
  );
}

function Composer(props: {
  roomId: number; roomName: string;
  send: (roomId: number, body: string) => Promise<string | null>;
  onTyping: (roomId: number) => void; onStopTyping: (roomId: number) => void;
}) {
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);

  const submit = async (event?: FormEvent) => {
    event?.preventDefault();
    const body = text;
    if (!body.trim()) return;
    // Clear immediately, so text typed while the send is in flight is never wiped by its result.
    setText('');
    setError(null);
    props.onStopTyping(props.roomId);
    const failure = await props.send(props.roomId, body);
    if (failure) {
      setError(failure);
      setText((current) => current || body); // give the unsent text back unless something new was typed
    }
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void submit();
    }
  };

  return (
    <form className="composer" onSubmit={submit}>
      <textarea aria-label="Message" placeholder={`Message #${props.roomName}`} rows={1} maxLength={1000}
        value={text} onKeyDown={onKeyDown}
        onChange={(e) => {
          setText(e.target.value);
          if (e.target.value) props.onTyping(props.roomId);
        }} />
      <button type="submit" className="primary" disabled={!text.trim()}>Send</button>
      {error && <p role="alert" className="error small">{error}</p>}
    </form>
  );
}
