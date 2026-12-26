# Shop image: storefront and Seller Centre (#55, docs/deploy.md).
# Build from the repo root: docker build -f petals/apps/storefront/Dockerfile .
FROM mirror.gcr.io/library/node:22-trixie-slim AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS build
COPY petals/package.json petals/package-lock.json petals/.npmrc ./
COPY petals/apps/backend/package.json apps/backend/
COPY petals/apps/storefront/package.json apps/storefront/
RUN --mount=type=cache,target=/root/.npm npm ci -w @dtc/storefront --no-audit --no-fund
COPY petals/apps/storefront apps/storefront
# Public values, fixed in the build. Secrets are given only when the container starts.
ARG NEXT_PUBLIC_MEDUSA_PUBLISHABLE_KEY
ARG NEXT_PUBLIC_MEDUSA_BACKEND_URL
ARG NEXT_PUBLIC_DEFAULT_REGION
ARG NEXT_PUBLIC_BASE_URL
ARG NEXT_PUBLIC_TURNSTILE_SITE_KEY
ARG NEXT_PUBLIC_MEDIA_HOSTNAME
ARG SEARCH_INDEXING
RUN BUILD_STANDALONE=true npm run build -w @dtc/storefront

FROM base
ENV NODE_ENV=production PORT=8000 HOSTNAME=0.0.0.0
# Next writes refreshed pages and resized photos into .next while it runs.
COPY --from=build --chown=node:node /app/apps/storefront/.next/standalone ./
COPY --from=build --chown=node:node /app/apps/storefront/.next/static apps/storefront/.next/static
COPY --from=build --chown=node:node /app/apps/storefront/public apps/storefront/public
USER node
EXPOSE 8000
CMD ["node", "apps/storefront/server.js"]
