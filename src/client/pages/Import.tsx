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
  const reviewed = all.length - all.filter((i) => i.status === 'pending').length;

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
      <p className="muted">
        Reviewing {reviewed + 1} of {all.length} — from your list: <b>{current.rawLine}</b>
      </p>
      <ReviewItem key={current.id} item={current} onReviewed={refresh} />
      <button className="ghost" onClick={onDone}>
        Pause — finish later
      </button>
    </div>
  );
}

function ReviewItem({ item, onReviewed }: { item: ImportItem; onReviewed: () => void }) {
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ candidates: Candidate[] }>(`/api/import/items/${item.id}/match`, { method: 'POST' })
      .then((r) => setCandidates(r.candidates))
      .catch(() => setError('Match lookup failed — you can still track as-is or skip.'));
  }, [item.id]);

  const act = useMutation({
    mutationFn: ({ path, json }: { path: string; json?: unknown }) =>
      api(`/api/import/items/${item.id}/${path}`, { method: 'POST', json: json ?? {} }),
    onSuccess: onReviewed,
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Action failed'),
  });

  return (
    <div>
      {error && <p className="error">{error}</p>}
      {candidates === null && !error && <p className="muted">Searching your libraries…</p>}

      {candidates?.map((c, i) => (
        <div className="card book-card" key={i}>
          {c.coverUrl ? <img className="cover" src={c.coverUrl} alt="" /> : <div className="cover cover-blank" />}
          <div className="book-main">
            <div className="book-title">{c.title}</div>
            {c.author && <div className="book-author">{c.author}</div>}
            <p className="muted">
              {c.source === 'thunder'
                ? `In: ${c.libraryNames.join(', ')}`
                : 'Google Books match — not in your catalogs'}
              {' · '}match {Math.round(c.score * 100)}%
            </p>
            <button onClick={() => act.mutate({ path: 'confirm', json: { candidateIndex: i } })} disabled={act.isPending}>
              ✓ This one
            </button>
          </div>
        </div>
      ))}
      {candidates?.length === 0 && <p className="muted">No matches found anywhere for this line.</p>}

      <div className="row" style={{ marginTop: 8 }}>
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
