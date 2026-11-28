# Multi-stage lean image tuned for Google Cloud Always Free e2-micro (1GB RAM)
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.json tsconfig.server.json ./
COPY shared ./shared
COPY server ./server
COPY client ./client

RUN npm ci
RUN NODE_OPTIONS="--max-old-space-size=768" npm run build

FROM node:22-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=4000
ENV BIND_HOST=0.0.0.0
ENV DATABASE_PATH=/app/data/consignment.db

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
RUN mkdir -p /app/data && chown -R node:node /app/data

USER node
EXPOSE 4000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:4000/api/health || exit 1

CMD ["node", "--max-old-space-size=512", "dist/server/server/src/index.js"]
