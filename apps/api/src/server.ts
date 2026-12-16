import { createDb } from './db/client.js';
import { createApp } from './app.js';
import { seedPlatform } from './db/seed-data.js';
import { jwtSecret } from './shared/core.js';

// Fail fast, before opening a port: no fallback secret, no fallback database.
jwtSecret();
const db = createDb();
if (process.env.MIGRATE_ON_START !== 'false') {
  // Convenient for a long-running server. On serverless/multiple instances
  // set MIGRATE_ON_START=false and run `npm run db:migrate` once per deploy.
  await db.migrate();
  await seedPlatform(db);
}
const port = Number(process.env.PORT) || 3000;
createApp(db).listen(port, () => console.log(`Vendora backend on port ${port} (health: /health)`));
