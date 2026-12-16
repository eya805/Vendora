import fs from 'node:fs';
import operations from '../src/contracts/operations.json' with { type: 'json' };

// Honest status, not a marketing count. Every operation has a real handler
// wired to Postgres, but these are not finished subsystems:
const NOTES: Record<string, string> = {
  getSalesInvoicesIdPdf: 'stubbed boundary (printable HTML, not PDF)',
  getPurchaseInvoicesIdPdf: 'stubbed boundary (printable HTML, not PDF)',
  getPublicDemo: 'static fixture by design',
  postAuthForgotPassword: 'records a hashed token; no email/SMS delivery wired',
  postAdminAuthRecovery: 'records a hashed token; no email/SMS delivery wired',
  postInvitations: 'records a hashed token; no email/SMS delivery wired',
  postAdminTeamInvitations: 'records a hashed token; no email/SMS delivery wired',
  postImportsIdCommit: 'runs synchronously in-request; CSV/JSON only, no worker',
  postExports: 'runs synchronously in-request; profit export is a pointer note',
  postAdminJobsIdRetry: 'marks queued only; no worker picks it up',
  getAdminAnalytics: 'real totals; byIndustry still empty',
  getAdminHealth: 'API/DB/queue only; backup state unknown',
  postAdminFeaturesIdPublish: 'flag stored and exposed; no rollout percentage enforcement',
};
const status = (o: any) => NOTES[o.operationId] || 'implemented (DB-backed)';
const total = (operations as any[]).length;

let out = `# API Routes (generated from src/contracts/operations.json, derived from docs/openapi.yaml)\n\n`
  + 'Base: `/api/v1` — envelope `{data, meta:{requestId}}` / `{error:{code,message,requestId,details}}`\n\n'
  + `${total} contract operations, each with a handler. "Implemented" means a real `
  + 'Postgres-backed route; it does not mean every operation has an integration '
  + 'test or a finished external subsystem. See docs/COVERAGE.md and README.\n\n';
for (const phase of ['P0', 'P1', 'P2']) {
  const ops = (operations as any[]).filter(o => o.phase === phase);
  out += `## ${phase} (${ops.length})\n\n| Method | Path | operationId | Scope | Permission | Idempotency | Status |\n|---|---|---|---|---|---|---|\n`;
  for (const o of ops) out += `| ${o.method} | \`${o.path}\` | ${o.operationId} | ${o.scope} | ${o.permission || '-'} | ${o.idempotency ? 'required' : '-'} | ${status(o)} |\n`;
  out += '\n';
}
out += 'Plus `GET /health` and signed file transfer (bytes in Postgres): `PUT /api/v1/files/uploads/{id}/content?token=` '
  + `and \`GET /api/v1/files/{id}/content?token=\` (outside the ${total} contract operations).\n`;
fs.writeFileSync('docs/ROUTES.md', out);
console.log('docs/ROUTES.md written — total', total);

let cov = `# Coverage report\n\n${total} contract operations (P0 4, P1 128, P2 50), ${total} handlers, `
  + 'plus health and two signed file-transfer routes.\n\n'
  + 'Real tables: users, sessions, tenants, memberships, products, inventory_balances, '
  + 'stock_movements, invoices, invoice_lines, idempotency_keys, audit_log, operators, '
  + 'operator_sessions, rate_limits, file_contents (file bytes as bytea, no local disk). The long tail (subscriptions, billing requests, plans, '
  + 'parties, payments, cash, tickets, files, jobs, settings, leads, feedback, feature flags, '
  + 'invitations, resets, notifications...) is tenant/platform-scoped JSONB documents in '
  + '`entities`, accessed through scope-checking helpers with an optimistic version lock. '
  + 'Drizzle defines the schema shapes; runtime queries are parameterized SQL through `pg` '
  + '(PGlite in tests), not the Drizzle query builder. Migrations are idempotent bootstrap/'
  + 'upgrade SQL, not a versioned migration history.\n\n'
  + 'Integration tests exercise the P0 money path, isolation, permissions, refresh rotation, '
  + 'invoices/returns/parties/payments, files/import/export, manual billing approval, '
  + 'bootstrap/admin accounts/must-change/deactivation/subscription adjustment, CORS and '
  + 'validation, the serverless cold-start entry and database file round-trips. Most admin long-tail operations have no dedicated test yet.\n\n';
for (const phase of ['P0', 'P1', 'P2']) {
  const ops = (operations as any[]).filter(o => o.phase === phase);
  const plain = ops.filter(o => !NOTES[o.operationId]).length;
  cov += `## ${phase}: ${plain}/${ops.length} plain DB-backed, ${ops.length - plain} with a noted boundary\n\n`;
  cov += '| operationId | Method | Path | Status |\n|---|---|---|---|\n';
  for (const o of ops) cov += `| ${o.operationId} | ${o.method} | \`${o.path}\` | ${status(o)} |\n`;
  cov += '\n';
}
fs.writeFileSync('docs/COVERAGE.md', cov);
console.log('docs/COVERAGE.md written');
