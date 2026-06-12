import { sqliteTable, text, integer, real, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const settings = sqliteTable('settings', {
  id: integer('id').primaryKey(),
  passcodeHash: text('passcode_hash'),
  checkIntervalHours: integer('check_interval_hours').notNull().default(6),
  notifyEmail: text('notify_email'),
  vapidPublicKey: text('vapid_public_key'),
  vapidPrivateKey: text('vapid_private_key'),
  lastCheckAt: integer('last_check_at'),
});

export const sessions = sqliteTable('sessions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  tokenHash: text('token_hash').notNull().unique(),
  createdAt: integer('created_at').notNull(),
  expiresAt: integer('expires_at').notNull(),
});

export const libraries = sqliteTable('libraries', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  libbyKey: text('libby_key').notNull().unique(),
  name: text('name').notNull(),
  websiteId: integer('website_id'),
  displayOrder: integer('display_order').notNull().default(0),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  createdAt: integer('created_at').notNull(),
});

export const books = sqliteTable('books', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  title: text('title').notNull(),
  author: text('author'),
  isbn13: text('isbn13'),
  overdriveTitleId: text('overdrive_title_id'),
  coverUrl: text('cover_url'),
  status: text('status').notNull().default('watching'),
  source: text('source').notNull().default('manual'),
  notes: text('notes'),
  rating: real('rating'),
  ratingCount: integer('rating_count'),
  description: text('description'),
  publishedYear: integer('published_year'),
  createdAt: integer('created_at').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export const bookLibraryState = sqliteTable(
  'book_library_state',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    bookId: integer('book_id')
      .notNull()
      .references(() => books.id, { onDelete: 'cascade' }),
    libraryId: integer('library_id')
      .notNull()
      .references(() => libraries.id, { onDelete: 'cascade' }),
    inCatalog: integer('in_catalog', { mode: 'boolean' }).notNull().default(false),
    isAvailable: integer('is_available', { mode: 'boolean' }).notNull().default(false),
    isHoldable: integer('is_holdable', { mode: 'boolean' }).notNull().default(false),
    ownedCopies: integer('owned_copies'),
    availableCopies: integer('available_copies'),
    holdsCount: integer('holds_count'),
    estimatedWaitDays: integer('estimated_wait_days'),
    checkedAt: integer('checked_at'),
    becameAvailableAt: integer('became_available_at'),
  },
  (t) => [uniqueIndex('book_library_unique').on(t.bookId, t.libraryId)],
);

// M2/M3 tables included up front so the schema doesn't need a migration later.
export const notifications = sqliteTable('notifications', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  bookId: integer('book_id').references(() => books.id, { onDelete: 'set null' }),
  libraryId: integer('library_id').references(() => libraries.id, { onDelete: 'set null' }),
  type: text('type').notNull(),
  channel: text('channel').notNull(),
  dedupeKey: text('dedupe_key').notNull(),
  sentAt: integer('sent_at').notNull(),
});

export const pushSubscriptions = sqliteTable('push_subscriptions', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  endpoint: text('endpoint').notNull().unique(),
  p256dh: text('p256dh').notNull(),
  auth: text('auth').notNull(),
  createdAt: integer('created_at').notNull(),
});

export const importItems = sqliteTable('import_items', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  batchId: text('batch_id').notNull(),
  rawLine: text('raw_line').notNull(),
  parsedTitle: text('parsed_title'),
  parsedAuthor: text('parsed_author'),
  candidatesJson: text('candidates_json'),
  status: text('status').notNull().default('pending'),
  bookId: integer('book_id').references(() => books.id, { onDelete: 'set null' }),
  createdAt: integer('created_at').notNull(),
});

export type Library = typeof libraries.$inferSelect;
export type Book = typeof books.$inferSelect;
export type BookLibraryState = typeof bookLibraryState.$inferSelect;
