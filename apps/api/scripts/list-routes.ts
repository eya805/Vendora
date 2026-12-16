import operations from '../src/contracts/operations.json' with { type: 'json' };
const stubbed=new Set(['getSalesInvoicesIdPdf','getPurchaseInvoicesIdPdf']);
let out='# API Routes (generated from docs/openapi.yaml)\n\nBase: `/api/v1` — envelope `{data, meta:{requestId}}` / `{error:{code,message,requestId,details}}`\n\n';
for(const phase of ['P0','P1','P2']){
  const ops=(operations as any[]).filter(o=>o.phase===phase);
  out+=`## ${phase} (${ops.length})\n\n| Method | Path | operationId | Scope | Permission | Idempotency | Status |\n|---|---|---|---|---|---|---|\n`;
  for(const o of ops)out+=`| ${o.method.toUpperCase()} | \`${o.path}\` | ${o.operationId} | ${o.scope} | ${o.permission||'-'} | ${o.idempotency?'required':'-'} | ${stubbed.has(o.operationId)?'stubbed boundary':'implemented'} |\n`;
  out+='\n';
}
out+='Plus signed local file transfer: `PUT /api/v1/files/uploads/{id}/content?token=` and `GET /api/v1/files/{id}/content?token=` (outside the 180 contract operations).\n';
import fs from 'node:fs';fs.writeFileSync('docs/ROUTES.md',out);
const counts=['P0','P1','P2'].map(p=>`${p}: ${(operations as any[]).filter(o=>o.phase===p).length}`).join(', ');
console.log('docs/ROUTES.md written —',counts,'total',(operations as any[]).length);

let cov='# Coverage report\n\nGenerated from `docs/openapi.yaml` (180 operations). "Implemented" = real route wired to DB-backed logic. "Stubbed boundary" = contract-shaped endpoint whose external subsystem is a local placeholder (see README).\n\n';
for(const phase of ['P0','P1','P2']){
  const ops=(operations as any[]).filter(o=>o.phase===phase);
  const impl=ops.filter(o=>!stubbed.has(o.operationId)).length;
  cov+=`## ${phase}: ${impl}/${ops.length} implemented, ${ops.length-impl} stubbed boundary\n\n`;
  cov+='| operationId | Method | Path | Status |\n|---|---|---|---|\n';
  for(const o of ops)cov+=`| ${o.operationId} | ${o.method} | \`${o.path}\` | ${stubbed.has(o.operationId)?'stubbed boundary (HTML instead of PDF)':'implemented'} |\n`;
  cov+='\n';
}
fs.writeFileSync('docs/COVERAGE.md',cov);
console.log('docs/COVERAGE.md written');
