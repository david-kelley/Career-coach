import type { Db } from '../db/index.js';
import { searchAllLibraries } from './search.js';
import { searchGoogleBooks, type BookMetadata } from './googlebooks.js';
import { lookupIsbnOpenLibrary } from './openlibrary.js';
import { matchBook, type MatchCandidate } from './book-match.js';

// Barcode-scan resolution (job 1c): ISBN → trackable book.
// 1. Search the user's catalogs with the raw ISBN (Thunder indexes
//    identifiers) — a hit carries the OverDrive id directly.
// 2. Otherwise resolve metadata (Google Books, then Open Library) and fuzzy-
//    match that title/author back into the catalogs.

export interface IsbnLookupResult {
  isbn: string;
  metadata: BookMetadata | null;
  candidates: MatchCandidate[];
}

export async function lookupIsbn(db: Db, isbn: string): Promise<IsbnLookupResult> {
  const direct = await searchAllLibraries(db, isbn);
  if (direct.results.length > 0) {
    return {
      isbn,
      metadata: null,
      candidates: direct.results.map((r) => ({
        source: 'thunder',
        overdriveTitleId: r.titleId,
        title: r.title,
        author: r.author,
        isbn13: r.isbn13,
        coverUrl: r.coverUrl,
        libraryNames: r.libraries.map((h) => h.libraryName),
        // The scanned edition's ISBN matching exactly is a certainty; other
        // results from the identifier search are near-certain (other editions).
        score: r.isbn13 === isbn ? 1 : 0.9,
      })),
    };
  }

  let metadata: BookMetadata | null = null;
  try {
    metadata = (await searchGoogleBooks(`isbn:${isbn}`, 1))[0] ?? null;
  } catch {
    // fall through to Open Library
  }
  if (!metadata) {
    try {
      metadata = await lookupIsbnOpenLibrary(isbn);
    } catch {
      // both metadata sources are best-effort
    }
  }
  if (!metadata) return { isbn, metadata: null, candidates: [] };

  const candidates = await matchBook(db, metadata.title, metadata.author);
  return { isbn, metadata, candidates };
}
