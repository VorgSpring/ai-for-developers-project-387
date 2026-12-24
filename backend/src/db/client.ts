import { drizzle } from 'drizzle-orm/node-postgres';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import { Pool } from 'pg';

export type Database = PgDatabase<PgQueryResultHKT>;

export function createDatabase(connectionString: string) {
  const pool = new Pool({ connectionString, connectionTimeoutMillis: 3000 });

  // Without a listener, losing an idle connection would crash the process.
  pool.on('error', (error) => {
    console.error('Idle database connection failed:', error.message);
  });

  return { db: drizzle(pool), pool };
}
