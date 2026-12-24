import { loadEnv } from './config/env.js';
import { createDatabaseClient } from './db/database.js';
import { runMigrationsAndSeed } from './db/migrations.js';
import { createApp } from './app.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv();
  const db = createDatabaseClient(env.DATABASE_URL);
  await runMigrationsAndSeed(db, env);

  const app = createApp(db, env);
  const server = app.listen(env.PORT, () => {
    console.log(
      `[Kubo Backend] Listening on http://localhost:${env.PORT} (DB: ${db.dialect} | Admin: ${env.ADMIN_EMAIL})`
    );
  });

  const shutdown = async () => {
    console.log('\n[Kubo Backend] Shutting down gracefully...');
    server.close();
    await db.close();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

bootstrap().catch((err) => {
  console.error('[Kubo Backend] Failed to start:', err);
  process.exit(1);
});
