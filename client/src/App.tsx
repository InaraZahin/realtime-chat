import { useState } from 'react';
import { AuthScreen } from './AuthScreen.tsx';
import { ChatScreen } from './ChatScreen.tsx';
import type { Session } from './types.ts';

const STORAGE_KEY = 'chat.session';

function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Session) : null;
  } catch {
    return null;
  }
}

export function App() {
  const [session, setSession] = useState<Session | null>(loadSession);

  const signIn = (next: Session) => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
    setSession(next);
  };
  const signOut = () => {
    localStorage.removeItem(STORAGE_KEY);
    setSession(null);
  };

  return session ? <ChatScreen session={session} onSignOut={signOut} /> : <AuthScreen onSignedIn={signIn} />;
}
