import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, type BooksResponse, type CheckSummary } from '../api';
import { AvailabilityChip } from '../components/AvailabilityChip';

const STATUSES = ['to_read', 'watching', 'on_hold', 'borrowed', 'finished', 'archived'];
const STATUS_LABELS: Record<string, string> = {
  to_read: 'To read',
  watching: 'Watching',
  on_hold: 'On hold',
  borrowed: 'Borrowed',
  finished: 'Finished',
  archived: 'Archived',
};

export function BooksPage() {
  const queryClient = useQueryClient();
  const [filter, setFilter] = useState<string>('all');
  const booksQuery = useQuery({
    queryKey: ['books'],
    queryFn: () => api<BooksResponse>('/api/books'),
  });

  const check = useMutation({
    mutationFn: () => api<CheckSummary>('/api/check', { method: 'POST' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['books'] }),
  });

  const setStatus = useMutation({
    mutationFn: ({ id, status }: { id: number; status: string }) =>
      api(`/api/books/${id}`, { method: 'PATCH', json: { status } }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['books'] }),
  });

  const remove = useMutation({
    mutationFn: (id: number) => api(`/api/books/${id}`, { method: 'DELETE' }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['books'] }),
  });

  if (booksQuery.isLoading) return <p>Loading…</p>;
  if (booksQuery.isError) return <p className="error">Couldn't load books.</p>;

  const { books, libraries, lastCheckAt } = booksQuery.data!;
  const activeLibraries = libraries.filter((l) => l.isActive);
  const visibleBooks = filter === 'all' ? books.filter((b) => b.status !== 'archived') : books.filter((b) => b.status === filter);

  return (
    <div>
      <div className="filter-row">
        {['all', ...STATUSES].map((s) => (
          <button
            key={s}
            className={`filter-chip ${filter === s ? 'active' : ''}`}
            onClick={() => setFilter(s)}
          >
            {s === 'all' ? 'All' : STATUS_LABELS[s]}
            {s !== 'all' && books.some((b) => b.status === s) && ` (${books.filter((b) => b.status === s).length})`}
          </button>
        ))}
      </div>
      <div className="check-row">
        <button onClick={() => check.mutate()} disabled={check.isPending}>
          {check.isPending ? 'Checking…' : '🔄 Check availability now'}
        </button>
        <span className="muted">
          {lastCheckAt ? `Last checked ${new Date(lastCheckAt).toLocaleString()}` : 'Never checked'}
        </span>
      </div>
      {check.data && check.data.errors.length > 0 && (
        <p className="error">Some libraries failed: {check.data.errors.map((e) => e.libbyKey).join(', ')}</p>
      )}
      {check.data && check.data.errors.length === 0 && (
        <p className="muted">
          Checked {check.data.booksChecked} book(s) across {check.data.librariesChecked} library(ies) —{' '}
          {check.data.availableNow} available now.
        </p>
      )}

      {visibleBooks.length === 0 && (
        <div className="card empty">
          <p>{books.length === 0 ? 'No books yet. Add your first one from the ＋ Add tab.' : 'No books with this status.'}</p>
        </div>
      )}

      {visibleBooks.map((book) => (
        <div className="card book-card" key={book.id}>
          {book.coverUrl ? <img className="cover" src={book.coverUrl} alt="" /> : <div className="cover cover-blank" />}
          <div className="book-main">
            <div className="book-title">{book.title}</div>
            {book.author && <div className="book-author">{book.author}</div>}
            <div className="chips">
              {activeLibraries.map((lib) => (
                <AvailabilityChip
                  key={lib.id}
                  libraryName={lib.name}
                  href={book.links.perLibrary[lib.id]}
                  state={book.states.find((s) => s.libraryId === lib.id)}
                />
              ))}
              {!book.overdriveTitleId && <span className="chip chip-missing">not matched to Libby yet</span>}
            </div>
            <div className="book-actions">
              <select
                value={book.status}
                onChange={(e) => setStatus.mutate({ id: book.id, status: e.target.value })}
              >
                {STATUSES.map((s) => (
                  <option key={s} value={s}>
                    {STATUS_LABELS[s]}
                  </option>
                ))}
              </select>
              <button
                className="danger ghost"
                onClick={() => {
                  if (confirm(`Remove "${book.title}" from your list?`)) remove.mutate(book.id);
                }}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
