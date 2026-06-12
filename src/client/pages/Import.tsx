import { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api';

interface ImportItem {
  id: number;
  batchId: string;
  rawLine: string;
  parsedTitle: string | null;
  parsedAuthor: string | null;
  status: 'pending' | 'confirmed' | 'skipped';
}

interface Candidate {
  source: 'thunder' | 'google';
  overdriveTitleId?: string;
  title: string;
  author?: string;
  coverUrl?: string;
  score: number;
  libraryNames: string[];
  rating?: number;
  ratingCount?: number;
  description?: string;
  publishedYear?: number;
}

interface Batch {
  batchId: string;
  createdAt: number;
  total: number;
  pending: number;
  confirmed: number;
  skipped: number;
}

export function ImportPage() {
  const [batchId, setBatchId] = useState<string | null>(null);
  if (batchId) return <ReviewBatch batchId={batchId} onDone={() => setBatchId(null)} />;
  return <StartImport onBatch={setBatchId} />;
}

function StartImport({ onBatch }: { onBatch: (id: string) => void }) {
  const [markdown, setMarkdown] = useState('');
  const [error, setError] = useState<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const batches = useQuery({ queryKey: ['import-batches'], queryFn: () => api<Batch[]>('/api/import/batches') });
  const resumable = batches.data?.find((b) => b.pending > 0);

  const start = useMutation({
    mutationFn: () => api<{ batchId: string }>('/api/import', { method: 'POST', json: { markdown } }),
    onSuccess: (r) => onBatch(r.batchId),
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Import failed'),
  });

  async function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (file) setMarkdown(await file.text());
  }

  return (
    <div>
      {resumable && (
        <div className="card">
          <p>
            You have an unfinished import: {resumable.pending} of {resumable.total} lines left to review.
          </p>
          <button onClick={() => onBatch(resumable.batchId)}>Continue reviewing</button>
        </div>
      )}
      <div className="card">
        <h3>Import your to-read list</h3>
        <p className="muted">
          Paste your Obsidian note (or any list — bullets, checkboxes, "Title - Author", "Title by Author"), or
          upload the .md file. You'll confirm every match — nothing is added automatically.
        </p>
        <textarea
          rows={10}
          placeholder={'- [ ] Project Hail Mary - Andy Weir\n- The Martian by Andy Weir\n- [[Artemis]]'}
          value={markdown}
          onChange={(e) => setMarkdown(e.target.value)}
        />
        <div className="row" style={{ marginTop: 8 }}>
          <button className="ghost" type="button" onClick={() => fileInput.current?.click()}>
            Upload .md file
          </button>
          <input ref={fileInput} type="file" accept=".md,.txt,text/*" hidden onChange={onFile} />
          <button onClick={() => start.mutate()} disabled={!markdown.trim() || start.isPending}>
            Start import
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </div>
    </div>
  );
}

function ReviewBatch({ batchId, onDone }: { batchId: string; onDone: () => void }) {
  const queryClient = useQueryClient();
  const items = useQuery({
    queryKey: ['import-items', batchId],
    queryFn: () => api<ImportItem[]>(`/api/import/items?batchId=${batchId}`),
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['import-items', batchId] });
    queryClient.invalidateQueries({ queryKey: ['import-batches'] });
    queryClient.invalidateQueries({ queryKey: ['books'] });
  };

  if (items.isLoading) return <p>Loading…</p>;
  if (items.isError) return <p className="error">Couldn't load the import batch.</p>;

  const all = items.data!;
  const current = all.find((i) => i.status === 'pending');
  const reviewed = all.filter((i) => i.status !== 'pending').length;

  if (!current) {
    const confirmed = all.filter((i) => i.status === 'confirmed').length;
    return (
      <div className="card empty">
        <h3>Import finished 🎉</h3>
        <p>
          {confirmed} book(s) added to your list, {all.filter((i) => i.status === 'skipped').length} skipped.
        </p>
        <button onClick={onDone}>Done</button>
      </div>
    );
  }

  return (
    <div>
      <div className="import-progress">
        <div className="progress-bar" style={{ width: `${(reviewed / all.length) * 100}%` }} />
      </div>
      <p className="muted" style={{ marginBottom: 4 }}>
        Book {reviewed + 1} of {all.length}
      </p>
      <ReviewItem key={current.id} item={current} onReviewed={refresh} />
      <button className="ghost" onClick={onDone} style={{ marginTop: 4 }}>
        Pause — finish later
      </button>
    </div>
  );
}

function ReviewItem({ item, onReviewed }: { item: ImportItem; onReviewed: () => void }) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showOthers, setShowOthers] = useState(false);

  useEffect(() => {
    api<{ candidates: Candidate[] }>(`/api/import/items/${item.id}/match`, { method: 'POST' })
      .then((r) => {
        setCandidates(r.candidates);
        // Auto-expand alternatives when the best match is weak
        if (r.candidates[0] && r.candidates[0].score < 0.85) setShowOthers(true);
      })
      .catch(() => setError('Match lookup failed — you can still track as-is or skip.'));
  }, [item.id]);

  const act = useMutation({
    mutationFn: ({ path, json }: { path: string; json?: unknown }) =>
      api(`/api/import/items/${item.id}/${path}`, { method: 'POST', json: json ?? {} }),
    onSuccess: onReviewed,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Action failed'),
  });

  const best = candidates?.[0];
  const others = candidates?.slice(1) ?? [];

  return (
    <div>
      {error && <p className="error">{error}</p>}

      <div className="raw-line-pill">{item.rawLine}</div>

      {candidates === null && !error && <p className="muted">Searching your libraries…</p>}
      {candidates?.length === 0 && <p className="muted">No matches found anywhere for this line.</p>}

      {best && (
        <div className="hero-card">
          {best.coverUrl ? (
            <img className="cover-hero" src={best.coverUrl} alt="" />
          ) : (
            <div className="cover-hero cover-blank" style={{ background: 'var(--gray-bg)', borderRadius: 8 }} />
          )}
          <div className="hero-card-body">
            <div className="book-title">{best.title}</div>
            {best.author && <div className="book-author">{best.author}</div>}
            <div className="hero-meta">
              {best.publishedYear && <span className="muted">{best.publishedYear}</span>}
              <StarRating rating={best.rating} count={best.ratingCount} />
              <span className="match-badge">{Math.round(best.score * 100)}% match</span>
            </div>
            {best.description && <p className="description-snippet">{best.description}</p>}
            {best.libraryNames.length > 0 && (
              <div className="chips">
                {best.libraryNames.map((name) => (
                  <span key={name} className="chip chip-library chip-available">{name}</span>
                ))}
              </div>
            )}
            {best.source === 'google' && (
              <p className="muted" style={{ fontSize: '0.78rem', marginTop: 6 }}>
                Google Books match — not in your catalogs
              </p>
            )}
            <button
              style={{ width: '100%', marginTop: 12 }}
              onClick={() => act.mutate({ path: 'confirm', json: { candidateIndex: 0 } })}
              disabled={act.isPending}
            >
              ✓ Add this book
            </button>
          </div>
        </div>
      )}

      {others.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <button className="ghost" onClick={() => setShowOthers((v) => !v)} style={{ fontSize: '0.85rem' }}>
            {showOthers ? 'Hide' : 'Show'} {others.length} other match{others.length !== 1 ? 'es' : ''}
          </button>
          {showOthers && (
            <div className="candidate-scroll">
              {others.map((c, i) => (
                <CandidateCard
                  key={i}
                  candidate={c}
                  index={i + 1}
                  onConfirm={(idx) => act.mutate({ path: 'confirm', json: { candidateIndex: idx } })}
                  isPending={act.isPending}
                />
              ))}
            </div>
          )}
        </div>
      )}

      <div className="import-footer">
        <button
          className="ghost"
          onClick={() => act.mutate({ path: 'confirm', json: { trackUnmatched: true } })}
          disabled={act.isPending}
        >
          Track as-is (match later)
        </button>
        <button className="ghost danger" onClick={() => act.mutate({ path: 'skip' })} disabled={act.isPending}>
          Skip
        </button>
      </div>
    </div>
  );
}

function StarRating({ rating, count }: { rating?: number; count?: number }) {
  if (!rating) return <span className="muted no-rating">No rating</span>;
  return (
    <span className="star-rating">
      ★ {rating.toFixed(1)}{count ? ` · ${count.toLocaleString()} ratings` : ''}
    </span>
  );
}

function CandidateCard({
  candidate: c,
  index,
  onConfirm,
  isPending,
}: {
  candidate: Candidate;
  index: number;
  onConfirm: (index: number) => void;
  isPending: boolean;
}) {
  return (
    <div className="candidate-card">
      {c.coverUrl ? (
        <img className="cover cover-sm" src={c.coverUrl} alt="" />
      ) : (
        <div className="cover cover-sm cover-blank" />
      )}
      <div className="book-title" style={{ fontSize: '0.82rem' }}>{c.title}</div>
      {c.author && <div className="book-author" style={{ fontSize: '0.78rem' }}>{c.author}</div>}
      {c.publishedYear && <div className="muted" style={{ fontSize: '0.75rem' }}>{c.publishedYear}</div>}
      <StarRating rating={c.rating} count={c.ratingCount} />
      <div style={{ marginTop: 4 }}>
        <span className="match-badge">{Math.round(c.score * 100)}%</span>
      </div>
      <button
        style={{ width: '100%', marginTop: 8, fontSize: '0.8rem', padding: '7px 10px' }}
        onClick={() => onConfirm(index)}
        disabled={isPending}
      >
        ✓ This one
      </button>
    </div>
  );
}
