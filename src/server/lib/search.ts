import { eq } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { libraries } from '../db/schema.js';
import { searchLibrary, coverUrl, isbn13, type ThunderMediaItem } from './thunder.js';
import { searchGoogleBooks, type BookMetadata } from './googlebooks.js';

export interface LibraryHit {
  libraryId: number;
  libbyKey: string;
  libraryName: string;
  isAvailable: boolean;
  isHoldable: boolean;
  ownedCopies?: number;
  availableCopies?: number;
  holdsCount?: number;
  estimatedWaitDays?: number;
}

export interface SearchResult {
  titleId: string;
  title: string;
  author?: string;
  isbn13?: string;
  coverUrl?: string;
  libraries: LibraryHit[];
}

export interface SearchResponse {
  results: SearchResult[];
  fallback: BookMetadata[];
  errors: { libbyKey: string; message: string }[];
}

/**
 * Search all active libraries in parallel and merge results by OverDrive
 * title id (ids are global across libraries). Thunder is the primary source —
 * it returns the exact id we'll watch; Google Books fills in when no catalog
 * has the book.
 */
export async function searchAllLibraries(db: Db, query: string): Promise<SearchResponse> {
  const activeLibraries = db.select().from(libraries).where(eq(libraries.isActive, true)).all();

  const settled = await Promise.allSettled(
    activeLibraries.map((lib) => searchLibrary(lib.libbyKey, query)),
  );

  const merged = new Map<string, SearchResult>();
  const errors: SearchResponse['errors'] = [];

  settled.forEach((outcome, i) => {
    const lib = activeLibraries[i];
    if (outcome.status === 'rejected') {
      errors.push({ libbyKey: lib.libbyKey, message: String(outcome.reason?.message ?? outcome.reason) });
      return;
    }
    for (const item of outcome.value) {
      const existing = merged.get(item.id) ?? {
        titleId: item.id,
        title: item.title,
        author: item.firstCreatorName,
        isbn13: isbn13(item),
        coverUrl: coverUrl(item),
        libraries: [],
      };
      existing.libraries.push(toLibraryHit(lib.id, lib.libbyKey, lib.name, item));
      merged.set(item.id, existing);
    }
  });

  // Books carried by more of the user's libraries (and available now) first.
  const results = [...merged.values()].sort((a, b) => {
    const availA = a.libraries.some((l) => l.isAvailable) ? 1 : 0;
    const availB = b.libraries.some((l) => l.isAvailable) ? 1 : 0;
    if (availA !== availB) return availB - availA;
    return b.libraries.length - a.libraries.length;
  });

  let fallback: BookMetadata[] = [];
  if (results.length === 0) {
    try {
      fallback = await searchGoogleBooks(query);
    } catch {
      // fallback is best-effort
    }
  }

  return { results, fallback, errors };
}

function toLibraryHit(libraryId: number, libbyKey: string, libraryName: string, item: ThunderMediaItem): LibraryHit {
  return {
    libraryId,
    libbyKey,
    libraryName,
    isAvailable: item.isAvailable ?? false,
    isHoldable: item.isHoldable ?? false,
    ownedCopies: item.ownedCopies,
    availableCopies: item.availableCopies,
    holdsCount: item.holdsCount,
    estimatedWaitDays: item.estimatedWaitDays,
  };
}
