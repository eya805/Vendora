import { createDb } from './client.js';
import { seedPlatform } from './seed-data.js';

// Reference data only. No demo accounts, no default passwords, nothing
// printed that could be used to sign in. Create the first platform operator
// with `npm run db:bootstrap-admin` (see README).
const db=createDb();
await db.migrate();
await seedPlatform(db);
console.log('Platform reference data seeded (industries, plans, settings).');
await db.close();
