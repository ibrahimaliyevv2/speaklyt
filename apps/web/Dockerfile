# syntax=docker/dockerfile:1.7
# Build context: repository root (see docker-compose.yml).

FROM node:24-alpine AS base
RUN corepack enable && apk add --no-cache libc6-compat
WORKDIR /repo

# ── Dependencies ──────────────────────────────────────────────────────────────
FROM base AS deps
COPY pnpm-workspace.yaml package.json pnpm-lock.yaml ./
COPY apps/web/package.json apps/web/
COPY packages/shared/package.json packages/shared/
RUN --mount=type=cache,id=pnpm,target=/root/.local/share/pnpm/store \
    pnpm install --frozen-lockfile

# ── Build ─────────────────────────────────────────────────────────────────────
FROM deps AS builder
COPY packages/shared packages/shared
COPY apps/web apps/web
ENV NEXT_TELEMETRY_DISABLED=1
RUN pnpm --filter web exec prisma generate && pnpm --filter web build

# ── Migrations (one-shot service) ─────────────────────────────────────────────
# Based on the builder so the optional seed script (tsx prisma/seed.ts) has the
# generated client and sources; shares cached layers with the web build.
FROM builder AS migrator
WORKDIR /repo/apps/web
CMD ["pnpm", "exec", "prisma", "migrate", "deploy"]

# ── Runtime ───────────────────────────────────────────────────────────────────
FROM node:24-alpine AS runner
RUN apk add --no-cache libc6-compat && addgroup -S app && adduser -S app -G app
WORKDIR /app
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
COPY --from=builder --chown=app:app /repo/apps/web/.next/standalone ./
COPY --from=builder --chown=app:app /repo/apps/web/.next/static ./apps/web/.next/static
COPY --from=builder --chown=app:app /repo/apps/web/public ./apps/web/public
COPY --from=builder --chown=app:app /repo/apps/web/assets ./apps/web/assets
RUN mkdir -p /data/audio && chown app:app /data/audio
USER app
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
