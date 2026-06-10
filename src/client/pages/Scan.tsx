import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api, ApiError } from '../api';

interface Candidate {
  source: 'thunder' | 'google';
  overdriveTitleId?: string;
  title: string;
  author?: string;
  isbn13?: string;
  coverUrl?: string;
  score: number;
  libraryNames: string[];
}

interface LookupResult {
  isbn: string;
  metadata: { title: string; author?: string; isbn13?: string; coverUrl?: string } | null;
  candidates: Candidate[];
}

const ISBN_RE = /^97[89]\d{10}$/;

/** Camera ISBN scanner: native BarcodeDetector where the browser has it,
 * zxing-wasm (lazy-loaded) everywhere else. */
export function ScanPage({ onAdded }: { onAdded: () => void }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [isbn, setIsbn] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);

  useEffect(() => {
    if (isbn) return; // camera off while reviewing a hit
    let stream: MediaStream | undefined;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout>;

    async function detectLoop(detect: () => Promise<string | null>) {
      if (cancelled) return;
      try {
        const found = await detect();
        if (found && ISBN_RE.test(found)) {
          setIsbn(found);
          return;
        }
      } catch {
        // a frame failing to decode is normal; keep scanning
      }
      timer = setTimeout(() => detectLoop(detect), 250);
    }

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'environment' },
          audio: false,
        });
        if (cancelled || !videoRef.current) return;
        videoRef.current.srcObject = stream;
        await videoRef.current.play();

        let detect: () => Promise<string | null>;
        if ('BarcodeDetector' in window) {
          const detector = new (window as any).BarcodeDetector({ formats: ['ean_13'] });
          detect = async () => {
            const codes = await detector.detect(videoRef.current!);
            return codes[0]?.rawValue ?? null;
          };
        } else {
          const { readBarcodes, prepareZXingModule } = await import('zxing-wasm/reader');
          // Serve the wasm from our own origin instead of zxing's default CDN.
          const wasmUrl = (await import('zxing-wasm/reader/zxing_reader.wasm?url')).default;
          prepareZXingModule({
            overrides: { locateFile: (path: string, prefix: string) => (path.endsWith('.wasm') ? wasmUrl : prefix + path) },
          });
          const canvas = document.createElement('canvas');
          detect = async () => {
            const video = videoRef.current!;
            if (!video.videoWidth) return null;
            canvas.width = video.videoWidth;
            canvas.height = video.videoHeight;
            const ctx = canvas.getContext('2d')!;
            ctx.drawImage(video, 0, 0);
            const results = await readBarcodes(ctx.getImageData(0, 0, canvas.width, canvas.height), {
              formats: ['EAN-13'],
            });
            return results[0]?.text ?? null;
          };
        }
        void detectLoop(detect);
      } catch (err) {
        setCameraError(
          err instanceof Error && err.name === 'NotAllowedError'
            ? 'Camera permission denied — allow camera access and try again.'
            : `Camera unavailable: ${(err as Error).message}`,
        );
      }
    })();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [isbn]);

  if (isbn) return <ScanResult isbn={isbn} onAdded={onAdded} onRescan={() => setIsbn(null)} />;

  return (
    <div>
      <div className="card">
        <h3>Scan a book's barcode</h3>
        <p className="muted">Point the camera at the ISBN barcode on the back cover.</p>
        {cameraError ? <p className="error">{cameraError}</p> : <video ref={videoRef} className="scan-video" muted playsInline />}
      </div>
    </div>
  );
}

function ScanResult({ isbn, onAdded, onRescan }: { isbn: string; onAdded: () => void; onRescan: () => void }) {
  const queryClient = useQueryClient();
  const [result, setResult] = useState<LookupResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<LookupResult>(`/api/isbn/${isbn}`)
      .then(setResult)
      .catch((err) => setError(err instanceof ApiError ? err.message : 'Lookup failed'));
  }, [isbn]);

  const add = useMutation({
    mutationFn: (json: Record<string, unknown>) =>
      api('/api/books', { method: 'POST', json: { ...json, source: 'scan' } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['books'] });
      onAdded();
    },
    onError: (err) => setError(err instanceof ApiError ? err.message : 'Failed to add book'),
  });

  return (
    <div>
      <p className="muted">
        Scanned ISBN <b>{isbn}</b> · <button className="ghost" onClick={onRescan}>Scan another</button>
      </p>
      {error && <p className="error">{error}</p>}
      {!result && !error && <p className="muted">Looking it up…</p>}

      {result?.candidates.map((c, i) => (
        <div className="card book-card" key={i}>
          {c.coverUrl ? <img className="cover" src={c.coverUrl} alt="" /> : <div className="cover cover-blank" />}
          <div className="book-main">
            <div className="book-title">{c.title}</div>
            {c.author && <div className="book-author">{c.author}</div>}
            <p className="muted">
              {c.source === 'thunder' ? `In: ${c.libraryNames.join(', ')}` : 'Not in your catalogs (Google Books)'}
            </p>
            <button
              onClick={() =>
                add.mutate({
                  title: c.title,
                  author: c.author,
                  isbn13: c.isbn13 ?? isbn,
                  overdriveTitleId: c.overdriveTitleId,
                  coverUrl: c.coverUrl,
                })
              }
              disabled={add.isPending}
            >
              ＋ Track this book
            </button>
          </div>
        </div>
      ))}

      {result && result.candidates.length === 0 && result.metadata && (
        <div className="card">
          <p>
            Found <b>{result.metadata.title}</b>
            {result.metadata.author ? ` by ${result.metadata.author}` : ''} — not in any of your libraries' catalogs.
          </p>
          <button
            onClick={() => add.mutate({ ...result.metadata, isbn13: isbn })}
            disabled={add.isPending}
          >
            ＋ Track anyway (match later)
          </button>
        </div>
      )}
      {result && result.candidates.length === 0 && !result.metadata && (
        <p className="muted">Couldn't identify this ISBN anywhere. Try the Search tab instead.</p>
      )}
    </div>
  );
}
