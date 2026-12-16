import type { Db } from './client.js';
import { uuid, hashPassword, normalizeIdentifier } from '../shared/core.js';

export interface BootstrapAdminInput { email?: string; name?: string; password?: string }

/**
 * Create the very first platform operator (role `owner`).
 *
 * Deliberately narrow:
 * - values come from the caller (the CLI reads them from the environment);
 *   there are no defaults anywhere in the codebase;
 * - the password must be at least 14 characters;
 * - if ANY operator already exists it refuses and changes nothing, so it can
 *   never reset an existing admin's password or quietly add another one.
 *   Additional operators go through the admin team flow instead.
 */
export async function bootstrapAdmin(db: Db, input: BootstrapAdminInput) {
  const email = normalizeIdentifier(input.email);
  const name = String(input.name ?? '').trim();
  const password = input.password ?? '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 240)
    throw new Error('ADMIN_EMAIL must be a valid email address.');
  if (!name || name.length > 240) throw new Error('ADMIN_NAME is required (max 240 characters).');
  if (password.length < 14 || password.length > 128)
    throw new Error('ADMIN_PASSWORD must be between 14 and 128 characters.');
  return db.tx(async (tx) => {
    await tx.query(`SELECT pg_advisory_xact_lock(727272)`);
    const existing = await tx.query(`SELECT id FROM operators LIMIT 1`);
    if (existing[0])
      throw new Error('Operators already exist; refusing to create or modify an admin. Use the admin team flow for additional operators.');
    const id = uuid();
    await tx.query(
      `INSERT INTO operators(id,email,name,password_hash,role,state) VALUES($1,$2,$3,$4,'owner','active')`,
      [id, email, name, hashPassword(password)]);
    await tx.query(
      `INSERT INTO audit_log(id,tenant_id,actor,action,reference,result,data) VALUES($1,NULL,'system','admin.bootstrap',$2,'ok','{}'::jsonb)`,
      [uuid(), id]);
    return { id, email, name, role: 'owner' as const };
  });
}
