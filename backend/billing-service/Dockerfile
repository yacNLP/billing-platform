# ---------- dependencies and build ----------
FROM node:24-alpine AS builder

WORKDIR /app

COPY package*.json ./
RUN npm ci

COPY . .
RUN npx prisma generate && npm run build

# ---------- production dependencies ----------
FROM node:24-alpine AS dependencies

WORKDIR /app
ENV NODE_ENV=production

COPY package*.json ./
RUN npm ci --omit=dev

COPY prisma ./prisma
RUN npx prisma generate

# ---------- runtime ----------
FROM node:24-alpine

WORKDIR /app
ENV NODE_ENV=production

# Owned by root and read-only for the process, which runs without privileges.
COPY --from=dependencies /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY package.json ./
COPY prisma ./prisma

USER node

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=30s --retries=3 \
  CMD wget --quiet --spider "http://127.0.0.1:${PORT:-3000}/healthz" || exit 1

# The migrations are a separate step of the deploy: npx prisma migrate deploy
CMD ["node", "dist/src/main.js"]
