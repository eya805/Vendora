// The single Vercel function for the whole API. vercel.json builds the
// backend first (apps/api/dist), rewrites /api/* and /health here, and
// includes apps/api/dist/** in the function bundle; the handler itself is
// apps/api/src/serverless.ts. This file stays a one-line re-export so there
// is no second copy of the server to drift.
import handler from '../apps/api/dist/src/serverless.js';

export default handler;
