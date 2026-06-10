import { z } from 'zod';
import type { BookMetadata } from './googlebooks.js';

// Open Library is the second metadata fallback for ISBN lookups (keyless,
// community-run — be gentle and treat every miss as non-fatal).

const OPENLIBRARY_BASE = process.env.OPENLIBRARY_API_BASE ?? 'https://openlibrary.org';

const editionSchema = z
  .object({
    title: z.string(),
    authors: z.array(z.object({ key: z.string() })).optional(),
    covers: z.array(z.number()).optional(),
  })
  .passthrough();

export async function lookupIsbnOpenLibrary(isbn: string): Promise<BookMetadata | null> {
  const res = await fetch(`${OPENLIBRARY_BASE}/isbn/${isbn}.json`, { signal: AbortSignal.timeout(15_000) });
  if (!res.ok) return null;
  const parsed = editionSchema.safeParse(await res.json());
  if (!parsed.success) return null;

  let author: string | undefined;
  const authorKey = parsed.data.authors?.[0]?.key;
  if (authorKey) {
    try {
      const authorRes = await fetch(`${OPENLIBRARY_BASE}${authorKey}.json`, { signal: AbortSignal.timeout(15_000) });
      if (authorRes.ok) {
        const authorParsed = z.object({ name: z.string() }).passthrough().safeParse(await authorRes.json());
        if (authorParsed.success) author = authorParsed.data.name;
      }
    } catch {
      // author name is nice-to-have
    }
  }

  return {
    title: parsed.data.title,
    author,
    isbn13: isbn.length === 13 ? isbn : undefined,
    coverUrl: parsed.data.covers?.[0] ? `https://covers.openlibrary.org/b/id/${parsed.data.covers[0]}-M.jpg` : undefined,
  };
}
