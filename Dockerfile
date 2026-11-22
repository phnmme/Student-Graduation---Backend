# ---------- Builder ----------
FROM oven/bun:1.4.2 AS builder
WORKDIR /app

RUN apt-get update -y && apt-get install -y openssl

COPY package.json bun.lock ./
COPY prisma ./prisma
COPY prisma.config.ts ./

RUN bun install --frozen-lockfile

COPY . .

# Prisma generate needs a syntactically valid URL but does not connect to the DB.
# The real DATABASE_URL is supplied only when the container runs.
RUN DATABASE_URL="postgresql://build:build@127.0.0.1:5432/build" bunx prisma generate

# ---------- Production ----------
FROM oven/bun:1.4.2 AS production
WORKDIR /app

RUN apt-get update -y && apt-get install -y openssl

COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/package.json ./
COPY --from=builder /app/src ./src
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/prisma.config.ts ./

ENV NODE_ENV=production
ENV PORT=4000
ENV HOST=0.0.0.0

EXPOSE 4000

# Migrations are intentionally run as a separate deployment step,
# not every time the application container starts.
CMD ["bun", "run", "start"]
