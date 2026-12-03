import { createClient } from '@libsql/client/web';
import { drizzle, type LibSQLDatabase } from 'drizzle-orm/libsql';
import * as schema from './schema';

let cachedDb: LibSQLDatabase<typeof schema> | null = null;

export function getDb(): LibSQLDatabase<typeof schema> | null {
  if (cachedDb) return cachedDb;

  const url = process.env.TURSO_DATABASE_URL;
  if (!url) return null;

  const client = createClient({
    url,
    authToken: process.env.TURSO_AUTH_TOKEN,
  });

  cachedDb = drizzle(client, { schema });
  return cachedDb;
}
