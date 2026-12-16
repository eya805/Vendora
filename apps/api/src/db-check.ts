import { drizzle } from 'drizzle-orm/node-postgres'
import { sql } from 'drizzle-orm'
import { Pool } from 'pg'

if (!process.env.DATABASE_URL) throw new Error('Set DATABASE_URL in apps/api/.env')
const pool = new Pool({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 })
try {
  const db = drizzle(pool)
  const result = await db.execute(sql.raw('select 1 as connected'))
  if (result.rows[0]?.connected !== 1) throw new Error('Database check failed')
  console.log('PostgreSQL connected')
} finally {
  await pool.end()
}
