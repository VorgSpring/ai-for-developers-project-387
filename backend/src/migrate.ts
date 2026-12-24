import { parseMigrationConfig } from './config.ts';
import { createDatabase } from './db/client.ts';
import { runMigrations } from './db/migrations.ts';
import { describeError } from './errors.ts';

try {
  const { db, pool } = createDatabase(parseMigrationConfig(process.env).DATABASE_URL);
  try {
    await runMigrations(db);
    console.log('Migrations applied');
  } finally {
    await pool.end();
  }
} catch (error) {
  console.error('Migration failed:', describeError(error));
  process.exitCode = 1;
}
