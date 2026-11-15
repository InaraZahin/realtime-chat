import { useState, type FormEvent } from 'react';
import { api, ApiError } from './api.ts';
import type { Session } from './types.ts';

export function AuthScreen({ onSignedIn }: { onSignedIn: (session: Session) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isLogin = mode === 'login';

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onSignedIn(isLogin ? await api.login(username, password) : await api.register(username, password));
    } catch (e) {
      const err = e as ApiError;
      setError(Object.values(err.fields ?? {})[0] ?? err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="auth">
      <form className="auth-card" aria-label={isLogin ? 'Sign in' : 'Create account'} onSubmit={submit}>
        <h1>💬 Chat</h1>
        <p className="muted">{isLogin ? 'Welcome back.' : 'Create an account to start chatting.'}</p>
        <label>
          Username
          <input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="username" required />
        </label>
        <label>
          Password
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)}
            autoComplete={isLogin ? 'current-password' : 'new-password'} required />
        </label>
        {error && <p role="alert" className="error">{error}</p>}
        <button type="submit" className="primary" disabled={busy}>{isLogin ? 'Sign in' : 'Create account'}</button>
        <button type="button" className="link" onClick={() => { setMode(isLogin ? 'register' : 'login'); setError(null); }}>
          {isLogin ? 'New here? Create an account' : 'Already have an account? Sign in'}
        </button>
      </form>
    </main>
  );
}
