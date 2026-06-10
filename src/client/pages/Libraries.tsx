import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type Library } from '../api';

export function LibrariesPage() {
  const queryClient = useQueryClient();
  const [key, setKey] = useState('');
  const [error, setError] = useState<string | null>(null);

  const libs = useQuery({ queryKey: ['libraries'], queryFn: () => api<Library[]>('/api/libraries') });

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['libraries'] });
    queryClient.invalidateQueries({ queryKey: ['books'] });
  };

  const add = useMutation({
    mutationFn: (libbyKey: string) => api<Library>('/api/libraries', { method: 'POST', json: { libbyKey } }),
    onSuccess: () => {
      setKey('');
      setError(null);
      invalidate();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to add library'),
  });

  const toggle = useMutation({
    mutationFn: (lib: Library) => api(`/api/libraries/${lib.id}`, { method: 'PATCH', json: { isActive: !lib.isActive } }),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: number) => api(`/api/libraries/${id}`, { method: 'DELETE' }),
    onSuccess: invalidate,
  });

  return (
    <div>
      <form
        className="card"
        onSubmit={(e) => {
          e.preventDefault();
          if (key.trim()) add.mutate(key.trim().toLowerCase());
        }}
      >
        <h3>Add a library</h3>
        <p className="muted">
          Enter your library's key — the slug in your Libby URL: libbyapp.com/library/<b>key</b>
        </p>
        <div className="row">
          <input placeholder="e.g. ebccls" value={key} onChange={(e) => setKey(e.target.value)} />
          <button type="submit" disabled={add.isPending}>
            {add.isPending ? 'Validating…' : 'Add'}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </form>

      {libs.data?.map((lib) => (
        <div className="card row library-row" key={lib.id}>
          <div className="book-main">
            <div className="book-title">{lib.name}</div>
            <div className="muted">{lib.libbyKey}</div>
          </div>
          <label className="row">
            <input type="checkbox" checked={lib.isActive} onChange={() => toggle.mutate(lib)} /> active
          </label>
          <button
            className="danger ghost"
            onClick={() => {
              if (confirm(`Remove ${lib.name}? Its availability data will be deleted.`)) remove.mutate(lib.id);
            }}
          >
            Remove
          </button>
        </div>
      ))}
      {libs.data?.length === 0 && (
        <div className="card empty">
          <p>No libraries yet — add the one(s) you have cards for.</p>
        </div>
      )}
    </div>
  );
}
