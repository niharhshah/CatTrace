import { createClient, type Client } from '@libsql/client/web';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

const SCHEMA_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS pets (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    name text NOT NULL,
    species text DEFAULT 'Felis catus' NOT NULL,
    breed text DEFAULT 'Indie' NOT NULL,
    dob text NOT NULL,
    vaccinated integer DEFAULT false NOT NULL,
    neutered integer DEFAULT false NOT NULL,
    deceased integer DEFAULT false NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS health_logs (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    pet_id integer NOT NULL,
    timestamp integer DEFAULT (unixepoch() * 1000) NOT NULL,
    log_type text NOT NULL,
    numeric_value real,
    notes text,
    FOREIGN KEY (pet_id) REFERENCES pets(id) ON UPDATE no action ON DELETE cascade
  )`,
  `CREATE INDEX IF NOT EXISTS health_logs_pet_type_ts_idx ON health_logs (pet_id, log_type, timestamp)`,
  `CREATE TABLE IF NOT EXISTS lab_reports (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    pet_id integer NOT NULL,
    date text,
    bun_level real,
    crea_level real,
    alt_level real,
    FOREIGN KEY (pet_id) REFERENCES pets(id) ON UPDATE no action ON DELETE cascade
  )`,
  `CREATE INDEX IF NOT EXISTS lab_reports_pet_date_idx ON lab_reports (pet_id, date)`,
];

let cachedClient: Client | null = null;
let cachedDb: LibSQLDatabase<typeof schema> | null = null;
let schemaReadyPromise: Promise<void> | null = null;

function normalizeEnvValue(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  const trimmed = raw.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim() || undefined;
  }
  return trimmed || undefined;
}

export function isDbConfigured(): boolean {
  return Boolean(normalizeEnvValue(process.env.TURSO_DATABASE_URL));
}

export function getDb(): LibSQLDatabase<typeof schema> | null {
  if (cachedDb) return cachedDb;

  const url = normalizeEnvValue(process.env.TURSO_DATABASE_URL);
  if (!url) return null;

  const authToken = normalizeEnvValue(process.env.TURSO_AUTH_TOKEN);
  cachedClient = createClient({
    url,
    authToken,
  });

  cachedDb = drizzle(cachedClient, { schema });
  return cachedDb;
}

/**
 * Returns a Drizzle client with all schema tables ensured on first cold-start
 * query so fresh Turso deployments work even before running `npm run db:push`.
 */
export async function getReadyDb(): Promise<LibSQLDatabase<typeof schema> | null> {
  const db = getDb();
  if (!db || !cachedClient) return null;

  if (!schemaReadyPromise) {
    schemaReadyPromise = cachedClient
      .batch(SCHEMA_STATEMENTS, 'write')
      .then(() => undefined)
      .catch((err) => {
        schemaReadyPromise = null;
        throw err;
      });
  }

  await schemaReadyPromise;
  return db;
}

export function formatDbError(fallback: string, error: unknown): string {
  const errObj =
    typeof error === 'object' && error !== null
      ? (error as { code?: unknown; message?: unknown })
      : null;
  const code = typeof errObj?.code === 'string' ? errObj.code : '';
  const message =
    error instanceof Error
      ? error.message
      : typeof errObj?.message === 'string'
        ? errObj.message
        : '';
  const combined = `${code} ${message}`.toLowerCase();

  if (
    combined.includes('401') ||
    combined.includes('403') ||
    combined.includes('unauthorized') ||
    combined.includes('jwt') ||
    combined.includes('auth')
  ) {
    return `${fallback} Database authentication failed — verify TURSO_AUTH_TOKEN and TURSO_DATABASE_URL.`;
  }

  if (
    code === 'URL_INVALID' ||
    code === 'URL_SCHEME_NOT_SUPPORTED' ||
    combined.includes('url_scheme_not_supported') ||
    combined.includes('url_invalid')
  ) {
    return `${fallback} Invalid TURSO_DATABASE_URL format (expected libsql:// or https://).`;
  }

  if (
    combined.includes('no such table') ||
    combined.includes('no such column')
  ) {
    return `${fallback} Database schema mismatch — run "npm run db:push" against your Turso database.`;
  }

  const detail = [code, message.split('\n')[0]?.trim()]
    .filter(Boolean)
    .join(': ')
    .slice(0, 140);

  return detail ? `${fallback} (${detail})` : fallback;
}
