import { createClient, type Client } from '@libsql/client/web';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

const BASE_TABLE_STATEMENTS = [
  `CREATE TABLE IF NOT EXISTS pets (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    device_id text,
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
  `CREATE TABLE IF NOT EXISTS lab_reports (
    id integer PRIMARY KEY AUTOINCREMENT NOT NULL,
    pet_id integer NOT NULL,
    file_name text DEFAULT 'lab-report.pdf' NOT NULL,
    uploaded_at text DEFAULT '' NOT NULL,
    date text,
    report_type text,
    summary text DEFAULT '' NOT NULL,
    abnormal_values_json text DEFAULT '[]' NOT NULL,
    parameters_json text DEFAULT '[]' NOT NULL,
    findings_json text DEFAULT '[]' NOT NULL,
    impression text,
    created_at integer DEFAULT (unixepoch() * 1000) NOT NULL,
    bun_level real,
    crea_level real,
    alt_level real,
    FOREIGN KEY (pet_id) REFERENCES pets(id) ON UPDATE no action ON DELETE cascade
  )`,
];

const PETS_COLUMN_MIGRATIONS: ReadonlyArray<{
  column: string;
  sql: string;
}> = [
  { column: 'device_id', sql: 'ALTER TABLE pets ADD COLUMN device_id text' },
];

const LAB_REPORTS_COLUMN_MIGRATIONS: ReadonlyArray<{
  column: string;
  sql: string;
}> = [
  {
    column: 'file_name',
    sql: "ALTER TABLE lab_reports ADD COLUMN file_name text DEFAULT 'lab-report.pdf' NOT NULL",
  },
  {
    column: 'uploaded_at',
    sql: "ALTER TABLE lab_reports ADD COLUMN uploaded_at text DEFAULT '' NOT NULL",
  },
  {
    column: 'report_type',
    sql: 'ALTER TABLE lab_reports ADD COLUMN report_type text',
  },
  {
    column: 'summary',
    sql: "ALTER TABLE lab_reports ADD COLUMN summary text DEFAULT '' NOT NULL",
  },
  {
    column: 'abnormal_values_json',
    sql: "ALTER TABLE lab_reports ADD COLUMN abnormal_values_json text DEFAULT '[]' NOT NULL",
  },
  {
    column: 'parameters_json',
    sql: "ALTER TABLE lab_reports ADD COLUMN parameters_json text DEFAULT '[]' NOT NULL",
  },
  {
    column: 'findings_json',
    sql: "ALTER TABLE lab_reports ADD COLUMN findings_json text DEFAULT '[]' NOT NULL",
  },
  {
    column: 'impression',
    sql: 'ALTER TABLE lab_reports ADD COLUMN impression text',
  },
  {
    column: 'created_at',
    // SQLite ALTER TABLE requires a constant default (non-expression).
    sql: 'ALTER TABLE lab_reports ADD COLUMN created_at integer DEFAULT 0 NOT NULL',
  },
];

const INDEX_STATEMENTS = [
  `CREATE INDEX IF NOT EXISTS pets_device_id_idx ON pets (device_id)`,
  `CREATE INDEX IF NOT EXISTS health_logs_pet_type_ts_idx ON health_logs (pet_id, log_type, timestamp)`,
  `CREATE INDEX IF NOT EXISTS lab_reports_pet_date_idx ON lab_reports (pet_id, date)`,
  `CREATE INDEX IF NOT EXISTS lab_reports_pet_created_idx ON lab_reports (pet_id, created_at, id)`,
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

function extractColumnNames(
  rows: ReadonlyArray<Record<string, unknown> & ArrayLike<unknown>>
): Set<string> {
  const names = new Set<string>();
  for (const row of rows) {
    const rawName = row.name ?? row[1];
    if (typeof rawName === 'string' && rawName.length > 0) {
      names.add(rawName.toLowerCase());
    }
  }
  return names;
}

async function ensureSchema(client: Client): Promise<void> {
  await client.batch(BASE_TABLE_STATEMENTS, 'write');

  const [petsInfo, labReportsInfo] = await client.batch(
    ['PRAGMA table_info(pets)', 'PRAGMA table_info(lab_reports)'],
    'read'
  );

  const petsColumns = extractColumnNames(petsInfo.rows);
  const labReportColumns = extractColumnNames(labReportsInfo.rows);

  const alterAndIndexStatements: string[] = [];

  for (const migration of PETS_COLUMN_MIGRATIONS) {
    if (!petsColumns.has(migration.column)) {
      alterAndIndexStatements.push(migration.sql);
    }
  }

  for (const migration of LAB_REPORTS_COLUMN_MIGRATIONS) {
    if (!labReportColumns.has(migration.column)) {
      alterAndIndexStatements.push(migration.sql);
    }
  }

  alterAndIndexStatements.push(...INDEX_STATEMENTS);
  await client.batch(alterAndIndexStatements, 'write');
}

/**
 * Returns a Drizzle client with all schema tables and columns ensured on
 * first cold-start query so live Turso deployments stay aligned without manual DDL.
 */
export async function getReadyDb(): Promise<LibSQLDatabase<typeof schema> | null> {
  const db = getDb();
  if (!db || !cachedClient) return null;

  if (!schemaReadyPromise) {
    schemaReadyPromise = ensureSchema(cachedClient).catch((err) => {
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
