import { createDb } from './db/client.js';
import { createApp } from './app.js';
import { seedPlatform } from './db/seed-data.js';
const db=createDb();
await db.migrate();
await seedPlatform(db);
const port=Number(process.env.PORT)||3000;
createApp(db).listen(port,()=>console.log(`Supplier backend on http://localhost:${port}  (health: /health)`));
