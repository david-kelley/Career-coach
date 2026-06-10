export class ApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
  }
}

export async function api<T = unknown>(path: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(path, {
    ...rest,
    headers: json !== undefined ? { 'Content-Type': 'application/json', ...rest.headers } : rest.headers,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const data = await res.json();
      if (data?.error) message = data.error;
    } catch {
      // non-JSON error body
    }
    throw new ApiError(message, res.status);
  }
  return res.json() as Promise<T>;
}

// ---- shared API types ----

export interface Library {
  id: number;
  libbyKey: string;
  name: string;
  isActive: boolean;
}

export interface BookState {
  libraryId: number;
  inCatalog: boolean;
  isAvailable: boolean;
  isHoldable: boolean;
  holdsCount: number | null;
  estimatedWaitDays: number | null;
  ownedCopies: number | null;
  checkedAt: number | null;
}

export interface BookWithStates {
  id: number;
  title: string;
  author: string | null;
  status: string;
  coverUrl: string | null;
  overdriveTitleId: string | null;
  links: { share: string | null; perLibrary: Record<number, string> };
  states: BookState[];
}

export interface BooksResponse {
  lastCheckAt: number | null;
  libraries: Library[];
  books: BookWithStates[];
}

export interface LibraryHit {
  libraryId: number;
  libbyKey: string;
  libraryName: string;
  isAvailable: boolean;
  isHoldable: boolean;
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
  fallback: { title: string; author?: string; isbn13?: string; coverUrl?: string }[];
  errors: { libbyKey: string; message: string }[];
}

export interface CheckSummary {
  booksChecked: number;
  librariesChecked: number;
  availableNow: number;
  newlyAvailable: number;
  errors: { libbyKey: string; message: string }[];
}
