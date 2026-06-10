import { z } from 'zod';

// Unofficial OverDrive "Thunder" API client — the same API the Libby web app
// uses. Undocumented: every response is parsed tolerantly (passthrough +
// optional fields) and raw payloads are logged on parse failure so breakage
// is diagnosable. All OverDrive HTTP lives in this module.

const BASE = process.env.THUNDER_API_BASE ?? 'https://thunder.api.overdrive.com/v2';
const CLIENT_ID = 'dewey';
const USER_AGENT = 'Library2Libby/0.1 (personal availability tracker; +https://github.com/david-kelley/Library2Libby)';

// Ebook formats only (audiobooks are out of scope).
export const EBOOK_FORMATS =
  'ebook-overdrive,ebook-kindle,ebook-epub-adobe,ebook-epub-open,ebook-pdf-adobe,ebook-pdf-open,ebook-kobo';

export class ThunderError extends Error {
  constructor(
    message: string,
    public status?: number,
  ) {
    super(message);
    this.name = 'ThunderError';
  }
}

async function fetchJson(url: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'User-Agent': USER_AGENT,
      Accept: 'application/json',
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new ThunderError(`Thunder request failed: ${res.status} ${url}`, res.status);
  }
  return res.json();
}

function withClientId(url: string): string {
  return url + (url.includes('?') ? '&' : '?') + 'x-client-id=' + CLIENT_ID;
}

const librarySchema = z
  .object({
    name: z.string(),
    websiteId: z.number().optional(),
    status: z.string().optional(),
  })
  .passthrough();

export interface LibraryInfo {
  name: string;
  websiteId?: number;
}

/** Validate a libby key (advantage key) and return the library's name. */
export async function getLibrary(libbyKey: string): Promise<LibraryInfo> {
  const data = await fetchJson(withClientId(`${BASE}/libraries/${encodeURIComponent(libbyKey)}`));
  const parsed = librarySchema.safeParse(data);
  if (!parsed.success) {
    console.error('Thunder library response did not match expected shape:', JSON.stringify(data).slice(0, 2000));
    throw new ThunderError(`Unexpected response for library "${libbyKey}"`);
  }
  return { name: parsed.data.name, websiteId: parsed.data.websiteId };
}

const identifierSchema = z.object({ type: z.string(), value: z.string() }).passthrough();
const mediaItemSchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform(String),
    title: z.string(),
    firstCreatorName: z.string().optional(),
    isAvailable: z.boolean().optional(),
    isHoldable: z.boolean().optional(),
    ownedCopies: z.number().optional(),
    availableCopies: z.number().optional(),
    holdsCount: z.number().optional(),
    estimatedWaitDays: z.number().optional(),
    covers: z
      .object({
        cover150Wide: z.object({ href: z.string() }).passthrough().optional(),
        cover300Wide: z.object({ href: z.string() }).passthrough().optional(),
        cover510Wide: z.object({ href: z.string() }).passthrough().optional(),
      })
      .passthrough()
      .optional(),
    formats: z.array(z.object({ identifiers: z.array(identifierSchema).optional() }).passthrough()).optional(),
  })
  .passthrough();

export type ThunderMediaItem = z.infer<typeof mediaItemSchema>;

export function coverUrl(item: ThunderMediaItem): string | undefined {
  return item.covers?.cover300Wide?.href ?? item.covers?.cover150Wide?.href ?? item.covers?.cover510Wide?.href;
}

export function isbn13(item: ThunderMediaItem): string | undefined {
  for (const format of item.formats ?? []) {
    for (const ident of format.identifiers ?? []) {
      if (ident.type.toUpperCase() === 'ISBN' && ident.value.length === 13) return ident.value;
    }
  }
  return undefined;
}

/** Search a library's e-book catalog by free-text query. */
export async function searchLibrary(
  libbyKey: string,
  query: string,
  perPage = 20,
): Promise<ThunderMediaItem[]> {
  const params = new URLSearchParams({
    query,
    format: EBOOK_FORMATS,
    perPage: String(perPage),
    page: '1',
  });
  const data = await fetchJson(
    withClientId(`${BASE}/libraries/${encodeURIComponent(libbyKey)}/media?${params}`),
  );
  return parseItems(data, `search "${query}" at ${libbyKey}`);
}

export interface TitleAvailability {
  titleId: string;
  inCatalog: boolean;
  isAvailable: boolean;
  isHoldable: boolean;
  ownedCopies?: number;
  availableCopies?: number;
  holdsCount?: number;
  estimatedWaitDays?: number;
}

/**
 * Batch availability for a set of OverDrive title ids at one library —
 * one HTTP request per library regardless of list size. Title ids that the
 * library doesn't carry come back as inCatalog: false.
 */
export async function getAvailability(libbyKey: string, titleIds: string[]): Promise<TitleAvailability[]> {
  if (titleIds.length === 0) return [];
  const url = withClientId(`${BASE}/libraries/${encodeURIComponent(libbyKey)}/media/availability`);
  let data: unknown;
  try {
    data = await fetchJson(url, { method: 'POST', body: JSON.stringify({ ids: titleIds }) });
  } catch (err) {
    // Some deployments may not accept the POST batch endpoint; fall back to
    // fetching the media records (which embed availability) via GET ?ids=.
    if (err instanceof ThunderError && err.status && [404, 405, 400].includes(err.status)) {
      data = await fetchJson(
        withClientId(`${BASE}/libraries/${encodeURIComponent(libbyKey)}/media?ids=${titleIds.join(',')}`),
      );
    } else {
      throw err;
    }
  }
  const found = new Map(normalizeAvailability(data).map((a) => [a.titleId, a]));
  return titleIds.map(
    (id) =>
      found.get(id) ?? { titleId: id, inCatalog: false, isAvailable: false, isHoldable: false },
  );
}

const availabilityEntrySchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform(String).optional(),
    titleId: z.union([z.string(), z.number()]).transform(String).optional(),
    isAvailable: z.boolean().optional(),
    isHoldable: z.boolean().optional(),
    ownedCopies: z.number().optional(),
    availableCopies: z.number().optional(),
    holdsCount: z.number().optional(),
    estimatedWaitDays: z.number().optional(),
  })
  .passthrough();

/** The batch endpoint's exact envelope is undocumented; accept an array,
 * an { items: [...] } wrapper, or a { [titleId]: {...} } map. */
function normalizeAvailability(data: unknown): TitleAvailability[] {
  let entries: { key?: string; value: unknown }[] = [];
  if (Array.isArray(data)) {
    entries = data.map((value) => ({ value }));
  } else if (data && typeof data === 'object') {
    const obj = data as Record<string, unknown>;
    if (Array.isArray(obj.items)) {
      entries = obj.items.map((value) => ({ value }));
    } else {
      entries = Object.entries(obj).map(([key, value]) => ({ key, value }));
    }
  }
  const out: TitleAvailability[] = [];
  for (const { key, value } of entries) {
    const parsed = availabilityEntrySchema.safeParse(value);
    if (!parsed.success) continue;
    const titleId = parsed.data.id ?? parsed.data.titleId ?? key;
    if (!titleId) continue;
    out.push({
      titleId,
      inCatalog: (parsed.data.ownedCopies ?? 0) > 0 || parsed.data.isAvailable === true,
      isAvailable: parsed.data.isAvailable ?? false,
      isHoldable: parsed.data.isHoldable ?? false,
      ownedCopies: parsed.data.ownedCopies,
      availableCopies: parsed.data.availableCopies,
      holdsCount: parsed.data.holdsCount,
      estimatedWaitDays: parsed.data.estimatedWaitDays,
    });
  }
  if (out.length === 0 && entries.length > 0) {
    console.error('Thunder availability response did not match any known shape:', JSON.stringify(data).slice(0, 2000));
  }
  return out;
}

function parseItems(data: unknown, context: string): ThunderMediaItem[] {
  const envelope = z.object({ items: z.array(z.unknown()) }).passthrough().safeParse(data);
  const rawItems = envelope.success ? envelope.data.items : Array.isArray(data) ? data : null;
  if (!rawItems) {
    console.error(`Thunder response for ${context} had no items array:`, JSON.stringify(data).slice(0, 2000));
    throw new ThunderError(`Unexpected response shape for ${context}`);
  }
  const items: ThunderMediaItem[] = [];
  for (const raw of rawItems) {
    const parsed = mediaItemSchema.safeParse(raw);
    if (parsed.success) items.push(parsed.data);
    else console.error(`Skipping unparseable media item in ${context}:`, JSON.stringify(raw).slice(0, 500));
  }
  return items;
}

// ---- Libby deep links (job 5: handoff) ----

/** Title detail page (Borrow/Hold buttons) at a specific library. */
export function libbyTitleUrl(libbyKey: string, titleId: string): string {
  return `https://libbyapp.com/library/${libbyKey}/everything/page-1/${titleId}`;
}

/** Library-agnostic share page for a title. */
export function libbyShareUrl(titleId: string): string {
  return `https://share.libbyapp.com/title/${titleId}`;
}

/** Search results within a library, for books we couldn't resolve to an id. */
export function libbySearchUrl(libbyKey: string, query: string): string {
  return `https://libbyapp.com/search/${libbyKey}/search/query-${encodeURIComponent(query)}/page-1`;
}
