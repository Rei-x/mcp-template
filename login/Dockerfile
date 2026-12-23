# Build from the repository root: the pages come from src/kit/ui.
FROM oven/bun:1.5.0-alpine@sha256:7e147893b5d516a55e86dddb9e2613c9ff255533f43d88ae870f5fc86e897645 AS base
WORKDIR /app

FROM base AS deps
COPY login/package.json login/bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

FROM base
ENV NODE_ENV=production
ENV PORT=3000

# Above both folders with code, so that each of them finds the packages.
COPY --from=deps /app/node_modules ./node_modules
COPY tsconfig.json ./
COPY src/kit/ui ./src/kit/ui
COPY login ./login
RUN mkdir /data && chown bun:bun /data

WORKDIR /app/login
USER bun
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1

CMD ["bun", "src/server.ts"]
