# Build from the repository root: the pages come from src/kit/ui.
FROM oven/bun:1-alpine
WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000

COPY tsconfig.json ./
COPY src/kit/ui ./src/kit/ui
COPY login/package.json login/bun.lock login/bunfig.toml login/tsconfig.json ./login/
RUN cd login && bun install --frozen-lockfile --production --ignore-scripts \
  && ln -s /app/login/node_modules /app/node_modules \
  && mkdir /data && chown bun:bun /data

COPY login/src ./login/src

WORKDIR /app/login
USER bun
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget -q -O /dev/null "http://127.0.0.1:${PORT}/health" || exit 1

CMD ["bun", "src/server.ts"]
