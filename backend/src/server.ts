import { fileURLToPath } from 'node:url';
import { createApp } from './app.ts';
import { parseConfig } from './config.ts';
import { createDatabase, type Database } from './db/client.ts';
import { createEmbeddedDatabase } from './db/embedded.ts';
import { runMigrations } from './db/migrations.ts';
import { describeError } from './errors.ts';

const SHUTDOWN_TIMEOUT_MS = 8000;

async function openDatabase(
  url: string | undefined,
  migrate: boolean,
): Promise<{ db: Database; close: () => Promise<void> }> {
  if (!url) {
    console.warn('DATABASE_URL is not set: bookings are kept in memory and lost on restart');
    return createEmbeddedDatabase();
  }
  const { db, pool } = createDatabase(url);
  if (migrate) await runMigrations(db);
  return { db, close: () => pool.end() };
}

async function start() {
  const config = parseConfig(process.env);
  const isProduction = config.NODE_ENV === 'production';
  const { db, close } = await openDatabase(config.DATABASE_URL, isProduction);

  if (!config.OWNER_PASSWORD) {
    console.warn('OWNER_PASSWORD is not set: nobody can sign in on /events');
  }

  const staticDir = isProduction
    ? fileURLToPath(new URL('../../frontend/dist', import.meta.url))
    : undefined;

  const app = createApp({
    db,
    now: () => new Date(),
    ownerPassword: config.OWNER_PASSWORD,
    staticDir,
  });
  const server = app.listen(config.PORT, (error) => {
    if (error) {
      console.error('Failed to start:', error.message);
      process.exit(1);
    }
    console.log(`Server is listening on port ${config.PORT}`);
  });

  let stopping = false;
  const shutdown = () => {
    if (stopping) return;
    stopping = true;
    setTimeout(() => process.exit(1), SHUTDOWN_TIMEOUT_MS).unref();
    server.close(async () => {
      await close();
      console.log('Server stopped');
      process.exit(0);
    });
  };

  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

start().catch((error: unknown) => {
  console.error('Failed to start:', describeError(error));
  process.exit(1);
});
