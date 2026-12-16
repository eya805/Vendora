// Idempotent bootstrap/upgrade SQL. This is not a versioned migration
// history: run it explicitly (db:migrate) before deploying new code.
export const MIGRATION_SQL = `
CREATE TABLE IF NOT EXISTS users(id uuid PRIMARY KEY, identifier text NOT NULL UNIQUE, name text NOT NULL, password_hash text NOT NULL, active boolean NOT NULL DEFAULT true, must_change_password boolean NOT NULL DEFAULT false, last_login_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS sessions(id uuid PRIMARY KEY, user_id uuid NOT NULL REFERENCES users(id), tenant_id uuid, refresh_hash text NOT NULL, csrf text NOT NULL, device text, expires_at timestamptz NOT NULL, revoked_at timestamptz, last_seen_at timestamptz NOT NULL DEFAULT now(), created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS tenants(id uuid PRIMARY KEY, name text NOT NULL, industry_slug text NOT NULL, currency text NOT NULL DEFAULT 'EGP', time_zone text NOT NULL DEFAULT 'Africa/Cairo', status text NOT NULL DEFAULT 'active', version int NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS memberships(id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), user_id uuid NOT NULL REFERENCES users(id), role text NOT NULL, active boolean NOT NULL DEFAULT true, version int NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,user_id));
CREATE TABLE IF NOT EXISTS products(id uuid PRIMARY KEY, tenant_id uuid NOT NULL REFERENCES tenants(id), name text NOT NULL, normalized_name text NOT NULL, unit text NOT NULL, sku text, barcode text, reorder_level_milli bigint, category_id uuid, fields jsonb NOT NULL DEFAULT '[]', archived boolean NOT NULL DEFAULT false, version int NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(tenant_id,normalized_name,unit));
CREATE INDEX IF NOT EXISTS products_tenant ON products(tenant_id);
CREATE TABLE IF NOT EXISTS inventory_balances(tenant_id uuid NOT NULL, product_id uuid NOT NULL REFERENCES products(id), warehouse_id uuid NOT NULL, qty_milli bigint NOT NULL DEFAULT 0 CHECK(qty_milli>=0), value_piasters bigint NOT NULL DEFAULT 0, version int NOT NULL DEFAULT 1, PRIMARY KEY(tenant_id,product_id,warehouse_id));
CREATE TABLE IF NOT EXISTS stock_movements(id uuid PRIMARY KEY, tenant_id uuid NOT NULL, product_id uuid NOT NULL REFERENCES products(id), warehouse_id uuid NOT NULL, document_id uuid, type text NOT NULL, qty_delta_milli bigint NOT NULL, value_delta_piasters bigint NOT NULL DEFAULT 0, balance_after_milli bigint NOT NULL, occurred_on date, reason text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS movements_tenant_product ON stock_movements(tenant_id,product_id,created_at);
CREATE TABLE IF NOT EXISTS invoices(id uuid PRIMARY KEY, tenant_id uuid NOT NULL, kind text NOT NULL, code text NOT NULL, party_id uuid, status text NOT NULL DEFAULT 'draft', total_piasters bigint NOT NULL DEFAULT 0, due_piasters bigint NOT NULL DEFAULT 0, data jsonb NOT NULL DEFAULT '{}', version int NOT NULL DEFAULT 1, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS invoices_tenant_kind ON invoices(tenant_id,kind,created_at);
CREATE TABLE IF NOT EXISTS invoice_lines(id uuid PRIMARY KEY, tenant_id uuid NOT NULL, invoice_id uuid NOT NULL REFERENCES invoices(id), product_id uuid NOT NULL, data jsonb NOT NULL DEFAULT '{}', returned_milli bigint NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS entities(id uuid PRIMARY KEY, tenant_id uuid, kind text NOT NULL, status text, version int NOT NULL DEFAULT 1, data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS entities_tenant_kind ON entities(tenant_id,kind,created_at);
-- File bytes live in the database, not on a local disk: a serverless
-- instance has no durable filesystem, and receipts must survive redeploys.
-- The file entity (kind='file') keeps purpose/mime/state/tokens; this row is
-- the content only, tenant-stamped so reads can re-check scope. Small free
-- databases fill up with these rows first; object storage is the later move.
CREATE TABLE IF NOT EXISTS file_contents(file_id uuid PRIMARY KEY REFERENCES entities(id) ON DELETE CASCADE, tenant_id uuid, content bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS idempotency_keys(scope text NOT NULL, actor_id text NOT NULL, tenant_id text NOT NULL DEFAULT '', operation_id text NOT NULL, path text NOT NULL, key text NOT NULL, request_hash text NOT NULL, state text NOT NULL DEFAULT 'in_progress', status int, response jsonb, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(scope,actor_id,tenant_id,operation_id,path,key));
CREATE TABLE IF NOT EXISTS audit_log(id uuid PRIMARY KEY, tenant_id uuid, actor text NOT NULL, action text NOT NULL, reference text NOT NULL, result text NOT NULL, reason text, data jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS operators(id uuid PRIMARY KEY, email text NOT NULL UNIQUE, name text NOT NULL, password_hash text NOT NULL, role text NOT NULL, state text NOT NULL DEFAULT 'active', version int NOT NULL DEFAULT 1, last_access_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS operator_sessions(id uuid PRIMARY KEY, operator_id uuid NOT NULL REFERENCES operators(id), refresh_hash text NOT NULL, csrf text NOT NULL, expires_at timestamptz NOT NULL, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
-- Safe upgrade for databases created before must_change_password existed.
ALTER TABLE users ADD COLUMN IF NOT EXISTS must_change_password boolean NOT NULL DEFAULT false;
CREATE TABLE IF NOT EXISTS rate_limits(key text NOT NULL, window_minute bigint NOT NULL, count int NOT NULL DEFAULT 0, PRIMARY KEY(key,window_minute));
CREATE INDEX IF NOT EXISTS sessions_refresh ON sessions(refresh_hash);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id,revoked_at);
CREATE INDEX IF NOT EXISTS operator_sessions_refresh ON operator_sessions(refresh_hash);
CREATE INDEX IF NOT EXISTS audit_tenant_created ON audit_log(tenant_id,created_at);
`;
