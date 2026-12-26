# Backend image: server, worker, migrations, backups and smoke tests (#55, docs/deploy.md).
# Build from the repo root: docker build -f petals/apps/backend/Dockerfile .
# mirror.gcr.io is Google's public copy of Docker Hub's official images; Docker Hub limits anonymous pulls.
FROM mirror.gcr.io/library/node:22-trixie-slim AS base
WORKDIR /app
ENV MEDUSA_DISABLE_TELEMETRY=true

FROM base AS manifests
COPY petals/package.json petals/package-lock.json petals/.npmrc ./
COPY petals/apps/backend/package.json apps/backend/
COPY petals/apps/storefront/package.json apps/storefront/

FROM manifests AS build
RUN --mount=type=cache,target=/root/.npm npm ci -w @dtc/backend --include-workspace-root --no-audit --no-fund
COPY petals/apps/backend apps/backend
RUN npm run build -w @dtc/backend

# Medusa's own guide installs inside .medusa/server, where there is no lockfile. Installing here keeps
# every version as locked; the built server finds the packages in the folders above it.
FROM manifests AS packages
RUN --mount=type=cache,target=/root/.npm npm ci -w @dtc/backend --omit=dev --no-audit --no-fund && mkdir -p apps/backend/node_modules

FROM base
# pg_dump and pg_restore for the backups: Debian 13 has version 17, the same as the server.
RUN apt-get update && apt-get install -y --no-install-recommends postgresql-client && rm -rf /var/lib/apt/lists/*
COPY --from=packages /app/node_modules node_modules
COPY --from=packages /app/apps/backend/node_modules apps/backend/node_modules
COPY --from=build /app/apps/backend/.medusa/server apps/backend/.medusa/server
COPY docs/api/openapi.json openapi.json
COPY petals/apps/backend/scripts apps/backend/scripts
ENV NODE_ENV=production API_DOCS_SPEC_PATH=/app/openapi.json PATH=/app/node_modules/.bin:$PATH
WORKDIR /app/apps/backend/.medusa/server
USER node
EXPOSE 9000
CMD ["medusa", "start"]
