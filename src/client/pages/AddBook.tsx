import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError, type SearchResponse, type SearchResult } from '../api';
import { ImportPage } from './Import';
import { ScanPage } from './Scan';

export function AddBookPage({ onAdded }: { onAdded: () => void }) {
  const [mode, setMode] = useState<'search' | 'import' | 'scan'>('search');
  return (
    <div>
      <div className="filter-row" style={{ marginTop: 12 }}>
        <button className={`filter-chip ${mode === 'search' ? 'active' : ''}`} onClick={() => setMode('search')}>
          🔍 Search
        </button>
        <button className={`filter-chip ${mode === 'scan' ? 'active' : ''}`} onClick={() => setMode('scan')}>
          📷 Scan
        </button>
        <button className={`filter-chip ${mode === 'import' ? 'active' : ''}`} onClick={() => setMode('import')}>
          📄 Import list
        </button>
      </div>
      {mode === 'search' && <SearchAdd onAdded={onAdded} />}
      {mode === 'scan' && <ScanPage onAdded={onAdded} />}
      {mode === 'import' && <ImportPage />}
    </div>
  );
}

function SearchAdd({ onAdded }: { onAdded: () => void }) {
  const queryClient = useQueryClient();
  const [input, setInput] = useState('');
  const [query, setQuery] = useState('');
  const [message, setMessage] = useState<string | null>(null);

  // Debounced search-as-you-type.
  useEffect(() => {
    const t = setTimeout(() => setQuery(input.trim()), 400);
    return () => clearTimeout(t);
  }, [input]);

  const search = useQuery({
    queryKey: ['search', query],
    queryFn: () => api<SearchResponse>(`/api/search?q=${encodeURIComponent(query)}`),
    enabled: query.length >= 2,
  });

  const add = useMutation({
    mutationFn: (body: Record<string, unknown>) => api('/api/books', { method: 'POST', json: body }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['books'] });
      onAdded();
    },
    onError: (err) => setMessage(err instanceof ApiError ? err.message : 'Failed to add book'),
  });

  function addFromResult(r: SearchResult) {
    add.mutate({
      title: r.title,
      author: r.author,
      isbn13: r.isbn13,
      overdriveTitleId: r.titleId,
      coverUrl: r.coverUrl,
    });
  }

  return (
    <div>
      <input
        className="search-input"
        autoFocus
        placeholder="Search by title or author…"
        value={input}
        onChange={(e) => setInput(e.target.value)}
      />
      {message && <p className="error">{message}</p>}
      {search.isFetching && <p className="muted">Searching your libraries…</p>}
      {search.isError && <p className="error">Search failed. Try again.</p>}

      {search.data?.errors.map((e) => (
        <p className="error" key={e.libbyKey}>
          Couldn't search {e.libbyKey}: {e.message}
        </p>
      ))}

      {search.data?.results.map((r) => (
        <div className="card book-card" key={r.titleId}>
          {r.coverUrl ? <img className="cover" src={r.coverUrl} alt="" /> : <div className="cover cover-blank" />}
          <div className="book-main">
            <div className="book-title">{r.title}</div>
            {r.author && <div className="book-author">{r.author}</div>}
            <div className="chips">
              {r.libraries.map((hit) => (
                <span key={hit.libraryId} className={`chip ${hit.isAvailable ? 'chip-available' : 'chip-wait'}`}>
                  <span className="chip-library">{hit.libraryName}</span>{' '}
                  {hit.isAvailable
                    ? 'available now'
                    : hit.estimatedWaitDays != null
                      ? `~${hit.estimatedWaitDays}d wait`
                      : hit.isHoldable
                        ? `${hit.holdsCount ?? '?'} holds`
                        : 'unavailable'}
                </span>
              ))}
            </div>
            <button onClick={() => addFromResult(r)} disabled={add.isPending}>
              ＋ Track this book
            </button>
          </div>
        </div>
      ))}

      {search.data && search.data.results.length === 0 && query.length >= 2 && !search.isFetching && (
        <>
          <p className="muted">Nothing in your libraries' Libby catalogs for “{query}”.</p>
          {search.data.fallback.length > 0 && <h3>From Google Books (track anyway):</h3>}
          {search.data.fallback.map((f, i) => (
            <div className="card book-card" key={i}>
              {f.coverUrl ? <img className="cover" src={f.coverUrl} alt="" /> : <div className="cover cover-blank" />}
              <div className="book-main">
                <div className="book-title">{f.title}</div>
                {f.author && <div className="book-author">{f.author}</div>}
                <p className="muted">Not in any of your catalogs — will be tracked without availability.</p>
                <button
                  onClick={() => add.mutate({ title: f.title, author: f.author, isbn13: f.isbn13, coverUrl: f.coverUrl })}
                  disabled={add.isPending}
                >
                  ＋ Track anyway
                </button>
              </div>
            </div>
          ))}
        </>
      )}
    </div>
  );
}
