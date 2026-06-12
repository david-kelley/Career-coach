import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { books } from '../db/schema.js';
import { searchAllLibraries } from './search.js';
import { searchGoogleBooks } from './googlebooks.js';

// Fuzzy matching of a parsed (title, author) to a real book — used by the
// Obsidian import review flow and by the scheduled re-resolution of books
// that weren't in any catalog yet. Thunder results are preferred (they carry
// the OverDrive id we actually watch); Google Books is metadata-only fallback.

export interface MatchCandidate {
  source: 'thunder' | 'google';
  overdriveTitleId?: string;
  title: string;
  author?: string;
  isbn13?: string;
  coverUrl?: string;
  score: number;
  libraryNames: string[];
  rating?: number;
  ratingCount?: number;
  description?: string;
  publishedYear?: number;
}

export async function matchBook(db: Db, title: string, author?: string): Promise<MatchCandidate[]> {
  let { results } = await searchAllLibraries(db, author ? `${title} ${author}` : title);
  // Author may be misparsed or differ from the catalog's spelling — retry on
  // title alone before falling back to Google Books.
  if (results.length === 0 && author) {
    results = (await searchAllLibraries(db, title)).results;
  }

  let candidates: MatchCandidate[] = results.map((r) => ({
    source: 'thunder',
    overdriveTitleId: r.titleId,
    title: r.title,
    author: r.author,
    isbn13: r.isbn13,
    coverUrl: r.coverUrl,
    libraryNames: r.libraries.map((h) => h.libraryName),
    score: similarity(title, author, r.title, r.author),
  }));

  if (candidates.length === 0) {
    try {
      const fallback = await searchGoogleBooks(author ? `${title} ${author}` : title, 5);
      candidates = fallback.map((g) => ({
        source: 'google',
        ...g,
        libraryNames: [],
        score: similarity(title, author, g.title, g.author),
      }));
    } catch {
      // fallback is best-effort
    }
  } else {
    // Enrich Thunder candidates with ratings/descriptions from Google Books.
    // Results are cached in candidatesJson, so this only runs once per import line.
    const enriched = await Promise.allSettled(
      candidates.map((c) => searchGoogleBooks(`${c.title} ${c.author ?? ''}`.trim(), 1)),
    );
    candidates.forEach((c, i) => {
      const r = enriched[i];
      if (r.status === 'fulfilled' && r.value[0]) {
        const g = r.value[0];
        c.rating = g.rating;
        c.ratingCount = g.ratingCount;
        c.description = g.description;
        c.publishedYear = g.publishedYear;
      }
    });
  }

  return candidates.sort((a, b) => b.score - a.score).slice(0, 5);
}

// Confidence required to auto-attach an OverDrive id to an already-tracked
// book during scheduled re-resolution. Deliberately strict: a wrong id means
// watching the wrong book. (Import confirmations are always human-approved,
// so no threshold applies there.)
const AUTO_RESOLVE_SCORE = 0.85;
const CHECKED_STATUSES = ['to_read', 'watching', 'on_hold'];

/**
 * Try to resolve tracked books that have no OverDrive id yet (e.g. imported
 * books no catalog carried at the time). A few oldest-first per run keeps the
 * request volume polite. Returns the number resolved.
 */
export async function resolveUnmatchedBooks(db: Db, limit = 5): Promise<number> {
  const unmatched = db
    .select()
    .from(books)
    .where(and(isNull(books.overdriveTitleId), inArray(books.status, CHECKED_STATUSES)))
    .orderBy(asc(books.updatedAt))
    .limit(limit)
    .all();

  let resolved = 0;
  for (const book of unmatched) {
    try {
      const candidates = await matchBook(db, book.title, book.author ?? undefined);
      const best = candidates[0];
      if (best?.source === 'thunder' && best.overdriveTitleId && best.score >= AUTO_RESOLVE_SCORE) {
        db.update(books)
          .set({
            overdriveTitleId: best.overdriveTitleId,
            isbn13: book.isbn13 ?? best.isbn13,
            coverUrl: book.coverUrl ?? best.coverUrl,
            updatedAt: Date.now(),
          })
          .where(eq(books.id, book.id))
          .run();
        resolved++;
      } else {
        // Bump updatedAt so other unmatched books get their turn next run.
        db.update(books).set({ updatedAt: Date.now() }).where(eq(books.id, book.id)).run();
      }
    } catch {
      // leave for a future run
    }
  }
  return resolved;
}

/** Weighted normalized-Levenshtein similarity of title (+author when both
 * sides have one). */
export function similarity(
  wantTitle: string,
  wantAuthor: string | undefined,
  gotTitle: string,
  gotAuthor: string | undefined,
): number {
  const titleSim = stringSimilarity(normalize(wantTitle), normalize(gotTitle));
  if (!wantAuthor || !gotAuthor) return titleSim;
  return 0.7 * titleSim + 0.3 * stringSimilarity(normalize(wantAuthor), normalize(gotAuthor));
}

function normalize(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '') // diacritics
    .split(':')[0] // drop subtitle for comparison
    .replace(/^(the|a|an)\s+/, '')
    .replace(/[^a-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stringSimilarity(a: string, b: string): number {
  if (a === b) return 1;
  const max = Math.max(a.length, b.length);
  if (max === 0) return 1;
  return 1 - levenshtein(a, b) / max;
}

function levenshtein(a: string, b: string): number {
  const prev = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = tmp;
    }
  }
  return prev[b.length];
}
