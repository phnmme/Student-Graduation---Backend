# Deployment Guide

This repository supports the same Elysia application on Vercel and Docker/VM.

## Vercel

1. Import this repository into Vercel. Keep the project Root Directory at the repository root.
2. Vercel detects Elysia from `src/app.ts`; do not add `.listen()` to that file.
3. Set these Environment Variables in the Vercel project:
   - `DATABASE_URL`: PostgreSQL connection URL. Prefer a pooled connection URL if your database provider supplies one.
   - `JWT_SECRET`: a long, random secret. Do not use `your-secret-key`.
   - `CORS_ORIGINS`: optional comma-separated additional frontend origins, for example `https://your-frontend.vercel.app`.
4. Keep the Build Command at the Vercel default or use `bun run vercel-build`. The build script generates Prisma Client only; it does not run database migrations.
5. Apply pending migrations once, from a trusted deployment/CI environment connected to the production database:
   `bun run db:migrate:deploy`

## Docker / VM

Build the image:

```bash
docker build -t student-graduation-backend .
```

Before starting a new release, apply database migrations once using the same image and production environment variables:

```bash
docker run --rm --env-file .env student-graduation-backend bun run db:migrate:deploy
```

Then start the application:

```bash
docker run -d --name student-graduation-backend --restart unless-stopped \
  --env-file .env -p 4000:4000 student-graduation-backend
```

The `.env` file used by Docker should contain at least `DATABASE_URL` and `JWT_SECRET`. Add `CORS_ORIGINS` when the frontend origin differs from the defaults.

The container listens on `0.0.0.0:4000`. The VM deployment remains a persistent Bun server; it does not use Vercel's serverless execution model.

## Important notes

- Do not commit `.env` or put secrets in the Docker image.
- Do not run migrations independently from every Vercel Function invocation.
- Back up the database before applying production migrations.
- Vercel and VM share the same Controllers, Services, routes, validation, JWT logic, and Prisma schema.
