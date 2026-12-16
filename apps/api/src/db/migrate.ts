import { createDb } from './client.js';
import { seedPlatform } from './seed-data.js';
const db=createDb();
await db.migrate();
await seedPlatform(db);
console.log('Migrations + platform seed done.');
await db.close();
