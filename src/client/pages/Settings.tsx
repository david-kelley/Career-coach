import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { enablePush, pushSupported } from '../push';

interface SettingsData {
  checkIntervalHours: number;
  notifyEmail: string | null;
  lastCheckAt: number | null;
  emailConfigured: boolean;
  pushDevices: number;
}

interface NotificationRow {
  id: number;
  type: string;
  channel: string;
  sentAt: number;
  bookTitle: string | null;
  libraryName: string | null;
}

const INTERVALS = [1, 2, 4, 6, 12, 24];

export function SettingsPage() {
  const queryClient = useQueryClient();
  const [email, setEmail] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  const settings = useQuery({ queryKey: ['settings'], queryFn: () => api<SettingsData>('/api/settings') });
  const history = useQuery({
    queryKey: ['notifications'],
    queryFn: () => api<NotificationRow[]>('/api/notifications'),
  });

  const save = useMutation({
    mutationFn: (json: Record<string, unknown>) => api('/api/settings', { method: 'PATCH', json }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['settings'] }),
  });

  const subscribe = useMutation({
    mutationFn: enablePush,
    onSuccess: () => {
      setMessage('Push enabled on this device.');
      queryClient.invalidateQueries({ queryKey: ['settings'] });
    },
    onError: (err) => setMessage(`Push setup failed: ${(err as Error).message}`),
  });

  const test = useMutation({
    mutationFn: () => api<{ email: boolean; pushDevices: number }>('/api/notifications/test', { method: 'POST' }),
    onSuccess: (r) =>
      setMessage(
        `Test sent — email: ${r.email ? 'yes' : 'no (not configured)'}, push devices reached: ${r.pushDevices}.`,
      ),
  });

  const logout = useMutation({
    mutationFn: () => api('/api/auth/logout', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['auth'] }),
  });

  if (settings.isLoading) return <p>Loading…</p>;
  if (settings.isError) return <p className="error">Couldn't load settings.</p>;
  const s = settings.data!;

  return (
    <div>
      <div className="card">
        <h3>Scheduled checks</h3>
        <p className="muted">How often to check your libraries for availability.</p>
        <select
          value={s.checkIntervalHours}
          onChange={(e) => save.mutate({ checkIntervalHours: Number(e.target.value) })}
        >
          {INTERVALS.map((h) => (
            <option key={h} value={h}>
              Every {h === 1 ? 'hour' : `${h} hours`}
            </option>
          ))}
        </select>
        <p className="muted">
          {s.lastCheckAt ? `Last check: ${new Date(s.lastCheckAt).toLocaleString()}` : 'No check has run yet.'}
        </p>
      </div>

      <div className="card">
        <h3>Email notifications</h3>
        {!s.emailConfigured && (
          <p className="error">Email sending is not configured on the server (set RESEND_API_KEY).</p>
        )}
        <div className="row">
          <input
            type="email"
            placeholder="you@example.com"
            value={email ?? s.notifyEmail ?? ''}
            onChange={(e) => setEmail(e.target.value)}
          />
          <button onClick={() => save.mutate({ notifyEmail: email ?? s.notifyEmail ?? '' })} disabled={save.isPending}>
            Save
          </button>
        </div>
      </div>

      <div className="card">
        <h3>Push notifications</h3>
        <p className="muted">
          {s.pushDevices} device(s) registered.
          {!pushSupported() && ' (Not supported in this browser — on iPhone, install the app to your home screen first.)'}
        </p>
        <div className="row">
          <button onClick={() => subscribe.mutate()} disabled={!pushSupported() || subscribe.isPending}>
            Enable on this device
          </button>
          <button className="ghost" onClick={() => test.mutate()} disabled={test.isPending}>
            Send test notification
          </button>
        </div>
        {message && <p className="muted">{message}</p>}
      </div>

      <div className="card">
        <h3>Notification history</h3>
        {history.data?.length === 0 && <p className="muted">Nothing sent yet.</p>}
        {history.data?.map((n) => (
          <p key={n.id} className="muted">
            {new Date(n.sentAt).toLocaleString()} — {n.channel === 'email' ? '✉️' : '🔔'}{' '}
            {n.bookTitle ?? 'a book'} became available at {n.libraryName ?? 'a library'}
          </p>
        ))}
      </div>

      <div className="card">
        <button className="ghost danger" onClick={() => logout.mutate()}>
          Log out
        </button>
      </div>
    </div>
  );
}
