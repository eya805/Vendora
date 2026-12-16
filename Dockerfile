# Vendora API — long-running Express server (the alternative to Vercel;
# the same-origin serverless entry is api/index.mjs + apps/api/src/serverless.ts).
# Build from the repository root so the npm workspace lockfile is in context:
#   docker build -t vendora-api .
# Run with DATABASE_URL and JWT_SECRET supplied by the host's secret store.
# See DEPLOY.md. The server refuses to start without them.

FROM node:24-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
RUN npm ci
COPY apps/api apps/api
RUN npm run build -w @supplier/api

FROM node:24-alpine AS runtime
ENV NODE_ENV=production \
    PORT=3000
WORKDIR /app
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/
COPY apps/web/package.json apps/web/
COPY packages/contracts/package.json packages/contracts/
# Production dependencies for the API workspace only (no tsx/vitest/Vite).
RUN npm ci --omit=dev --workspace=@supplier/api && npm cache clean --force
COPY --from=build /app/apps/api/dist apps/api/dist
# No volume: file bytes live in Postgres (file_contents), so the container
# is stateless and a redeploy loses no receipts.
USER node
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "apps/api/dist/src/server.js"]
