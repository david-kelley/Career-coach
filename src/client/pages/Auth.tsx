import { useState } from 'react';
import { api, ApiError } from '../api';

export function AuthGate({ needsSetup, onAuthed }: { needsSetup: boolean; onAuthed: () => void }) {
  const [passcode, setPasscode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await api(needsSetup ? '/api/auth/setup' : '/api/auth/login', {
        method: 'POST',
        json: { passcode },
      });
      onAuthed();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="center-screen">
      <form className="card auth-card" onSubmit={submit}>
        <h1>📚 Library2Libby</h1>
        <p>{needsSetup ? 'Choose a passcode to protect your list (min 4 characters).' : 'Enter your passcode.'}</p>
        <input
          type="password"
          inputMode="numeric"
          autoFocus
          value={passcode}
          minLength={4}
          required
          placeholder="Passcode"
          onChange={(e) => setPasscode(e.target.value)}
        />
        {error && <p className="error">{error}</p>}
        <button type="submit" disabled={busy}>
          {needsSetup ? 'Set passcode' : 'Unlock'}
        </button>
      </form>
    </div>
  );
}
