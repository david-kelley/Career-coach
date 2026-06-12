import { z } from 'zod';

// Google Books is the fallback metadata source for books not found in any of
// the user's library catalogs (they get tracked without an OverDrive id).

const volumeSchema = z
  .object({
    volumeInfo: z
      .object({
        title: z.string(),
        authors: z.array(z.string()).optional(),
        industryIdentifiers: z.array(z.object({ type: z.string(), identifier: z.string() })).optional(),
        imageLinks: z.object({ thumbnail: z.string().optional() }).passthrough().optional(),
        averageRating: z.number().optional(),
        ratingsCount: z.number().optional(),
        description: z.string().optional(),
        publishedDate: z.string().optional(),
      })
      .passthrough(),
  })
  .passthrough();

export interface BookMetadata {
  title: string;
  author?: string;
  isbn13?: string;
  coverUrl?: string;
  rating?: number;
  ratingCount?: number;
  description?: string;
  publishedYear?: number;
}

const GOOGLE_BOOKS_BASE = process.env.GOOGLE_BOOKS_API_BASE ?? 'https://www.googleapis.com/books/v1';

export async function searchGoogleBooks(query: string, maxResults = 8): Promise<BookMetadata[]> {
  const params = new URLSearchParams({
    q: query,
    maxResults: String(maxResults),
    printType: 'books',
  });
  const res = await fetch(`${GOOGLE_BOOKS_BASE}/volumes?${params}`, {
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as { items?: unknown[] };
  const out: BookMetadata[] = [];
  for (const raw of data.items ?? []) {
    const parsed = volumeSchema.safeParse(raw);
    if (!parsed.success) continue;
    const info = parsed.data.volumeInfo;
    out.push({
      title: info.title,
      author: info.authors?.join(', '),
      isbn13: info.industryIdentifiers?.find((i) => i.type === 'ISBN_13')?.identifier,
      // Google returns http:// thumbnails; upgrade for mixed-content safety.
      coverUrl: info.imageLinks?.thumbnail?.replace(/^http:/, 'https:'),
      rating: info.averageRating,
      ratingCount: info.ratingsCount,
      description: info.description,
      publishedYear: info.publishedDate ? parseInt(info.publishedDate) : undefined,
    });
  }
  return out;
}
