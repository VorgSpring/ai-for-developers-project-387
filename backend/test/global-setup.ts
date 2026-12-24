import { createDatabase } from '../src/db/client.ts';
import { runMigrations } from '../src/db/migrations.ts';
import { getTestDatabaseUrl } from './database-url.ts';

export default async function setup() {
  const { db, pool } = createDatabase(getTestDatabaseUrl());
  try {
    await runMigrations(db);
  } catch (cause) {
    throw new Error('Test database is not available. Run "npm run db:up" first.', { cause });
  } finally {
    await pool.end();
  }
}
