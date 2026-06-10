import { eq, inArray, and } from 'drizzle-orm';
import type { Db } from '../db/index.js';
import { books, bookLibraryState, libraries, settings } from '../db/schema.js';
import { getAvailability } from '../lib/thunder.js';
import { notifyAvailability, type AvailabilityTransition } from '../lib/notify.js';
import { resolveUnmatchedBooks } from '../lib/book-match.js';

// Statuses we keep checking availability for. (Scheduled checks in M2 will
// reuse this; `borrowed`/`finished`/`archived` books are not checked.)
const CHECKED_STATUSES = ['to_read', 'watching', 'on_hold'];

const BATCH_SIZE = 50;

export interface CheckSummary {
  booksChecked: number;
  librariesChecked: number;
  availableNow: number;
  newlyAvailable: number;
  errors: { libbyKey: string; message: string }[];
}

/**
 * Check availability of tracked books across all active libraries — one
 * batched request per library per 50 books. Upserts the current snapshot in
 * book_library_state, and notifies (email + push) on unavailable→available
 * transitions. A book's first-ever observation does not notify — only a
 * watched flip from unavailable to available does, so notifications can't
 * refire until availability drops and comes back.
 */
export async function runAvailabilityCheck(db: Db, onlyBookIds?: number[]): Promise<CheckSummary> {
  // Books imported without a catalog match get another resolution attempt
  // each run; once an id attaches they join this very check.
  if (!onlyBookIds) {
    try {
      await resolveUnmatchedBooks(db);
    } catch {
      // resolution is best-effort
    }
  }

  const activeLibraries = db.select().from(libraries).where(eq(libraries.isActive, true)).all();

  let candidates = db
    .select()
    .from(books)
    .where(inArray(books.status, CHECKED_STATUSES))
    .all()
    .filter((b) => b.overdriveTitleId);
  if (onlyBookIds) candidates = candidates.filter((b) => onlyBookIds.includes(b.id));

  const summary: CheckSummary = {
    booksChecked: candidates.length,
    librariesChecked: activeLibraries.length,
    availableNow: 0,
    newlyAvailable: 0,
    errors: [],
  };
  if (candidates.length === 0 || activeLibraries.length === 0) return summary;

  const byTitleId = new Map(candidates.map((b) => [b.overdriveTitleId!, b]));
  const titleIds = [...byTitleId.keys()];
  const now = Date.now();
  const transitions: AvailabilityTransition[] = [];

  for (const lib of activeLibraries) {
    for (let i = 0; i < titleIds.length; i += BATCH_SIZE) {
      const chunk = titleIds.slice(i, i + BATCH_SIZE);
      try {
        const availabilities = await getAvailability(lib.libbyKey, chunk);
        for (const avail of availabilities) {
          const book = byTitleId.get(avail.titleId);
          if (!book) continue;

          const prev = db
            .select()
            .from(bookLibraryState)
            .where(and(eq(bookLibraryState.bookId, book.id), eq(bookLibraryState.libraryId, lib.id)))
            .get();

          const becameAvailableAt =
            avail.isAvailable && !prev?.isAvailable ? now : avail.isAvailable ? prev?.becameAvailableAt : null;
          if (avail.isAvailable) summary.availableNow++;
          // Notify only on an observed flip — a previous snapshot must exist
          // and have been unavailable. First observations stay silent.
          if (avail.isAvailable && prev && !prev.isAvailable) {
            summary.newlyAvailable++;
            transitions.push({
              bookId: book.id,
              bookTitle: book.title,
              titleId: avail.titleId,
              libraryId: lib.id,
              libraryName: lib.name,
              libbyKey: lib.libbyKey,
            });
          }

          const values = {
            inCatalog: avail.inCatalog,
            isAvailable: avail.isAvailable,
            isHoldable: avail.isHoldable,
            ownedCopies: avail.ownedCopies ?? null,
            availableCopies: avail.availableCopies ?? null,
            holdsCount: avail.holdsCount ?? null,
            estimatedWaitDays: avail.estimatedWaitDays ?? null,
            checkedAt: now,
            becameAvailableAt: becameAvailableAt ?? null,
          };
          if (prev) {
            db.update(bookLibraryState).set(values).where(eq(bookLibraryState.id, prev.id)).run();
          } else {
            db.insert(bookLibraryState).values({ bookId: book.id, libraryId: lib.id, ...values }).run();
          }
        }
      } catch (err) {
        summary.errors.push({ libbyKey: lib.libbyKey, message: String((err as Error).message ?? err) });
      }
    }
  }

  db.update(settings).set({ lastCheckAt: now }).where(eq(settings.id, 1)).run();

  try {
    await notifyAvailability(db, transitions);
  } catch (err) {
    summary.errors.push({ libbyKey: '(notifications)', message: String((err as Error).message ?? err) });
  }

  return summary;
}
