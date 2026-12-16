import { createDb } from '../src/db/client.js';
import { seedPlatform } from '../src/db/seed-data.js';
import { bootstrapAdmin } from '../src/db/bootstrap-admin.js';

// First platform operator, from the environment only:
//   ADMIN_EMAIL, ADMIN_NAME, ADMIN_PASSWORD (>= 14 chars)
// Refuses when any operator already exists. Prints no secret values.
const db = createDb();
try {
  await db.migrate();
  await seedPlatform(db);
  const admin = await bootstrapAdmin(db, {
    email: process.env.ADMIN_EMAIL,
    name: process.env.ADMIN_NAME,
    password: process.env.ADMIN_PASSWORD,
  });
  console.log(`First platform operator created: ${admin.email} (role owner).`);
} catch (e: any) {
  console.error(`Bootstrap refused: ${e?.message ?? 'unknown error'}`);
  process.exitCode = 1;
} finally {
  await db.close();
}
