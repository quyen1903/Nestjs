# Ecommerce Monorepo Quick Start

## Prerequisites

```bash
node --version
pnpm --version
psql --version
```

Use pnpm for this repository. The root package runs Turborepo; app code lives in
workspace packages.

## Install

```bash
pnpm install
```

## Environment

Create a root `.env` with local-only values. The API reads root `.env` first,
then `apps/api/.env` if you need app-local overrides.

```env
NODE_ENV=development
PORT=3056
DATABASE_URL=postgresql://user:password@localhost:5432/ecommerce_db
JWT_SECRET_KEY=replace-me-local-only
KAFKA_ENABLED=false
DISCORD_ENABLED=false
FRONTEND_URL=http://localhost:3000
```

`FRONTEND_URL` is where Google login returns to and the default allowed CORS
origin. Set `ALLOWED_ORIGINS` (comma-separated) to allow others.

The web app shows mock data unless `apps/web/.env.local` contains:

```env
NEXT_PUBLIC_API_MODE=live
NEXT_PUBLIC_API_BASE_URL=http://localhost:3056/v1/api
```

Kafka is disabled by default. Set `KAFKA_ENABLED=true` only when you are running
a local Kafka broker and want broker-backed events.

Discord delivery is disabled by default. Set `DISCORD_ENABLED=true` only with
approved local credentials; the middleware forwards request method, path, and
request ID only, never request bodies or query values.

## Database

```bash
pnpm --filter @ecommerce/api exec prisma generate
pnpm --filter @ecommerce/api exec prisma migrate deploy
```

Register a shop from the web app first, then add a demo catalog to it. The command
stops unless `SEED_DATABASE` matches the database name in `DATABASE_URL`, and it
skips products that already exist. If there are several shops, also set
`SEED_SHOP_EMAIL`.

```powershell
$env:SEED_DATABASE="ecommerce_db"
pnpm --filter "@ecommerce/api" exec prisma db seed
```

## Run

```bash
# API only
pnpm dev:api

# Web only
pnpm dev:web

# API and web through Turborepo
pnpm dev
```

Default API base:

```text
http://localhost:3056/v1/api
```

Swagger docs:

```text
http://localhost:3056/api-docs
```

## Common Commands

```bash
# Full workspace checks
pnpm typecheck
pnpm build

# API package
pnpm --filter @ecommerce/api typecheck
pnpm --filter @ecommerce/api build
pnpm --filter @ecommerce/api test
# Auth integration tests also run when TEST_DATABASE_URL names a migrated test database
pnpm --filter @ecommerce/api start

# Web package
pnpm --filter @ecommerce/web typecheck
pnpm --filter @ecommerce/web build
pnpm --filter @ecommerce/web dev
```

## Project Structure

```text
apps/
  api/
    src/                 NestJS API source
    prisma/              Prisma schema, migrations, generated client
    public/              API static callback pages
  web/
    app/                 Next.js App Router routes
    components/          UI components
    features/            Frontend feature modules
frontend/                Legacy static frontend demo
packages/                Future shared packages
```

## Troubleshooting

```bash
# Reinstall with the repo-local pnpm store
pnpm install

# Check Prisma migration status
pnpm --filter @ecommerce/api exec prisma migrate status

# Use a different API port in PowerShell
$env:PORT="3057"
pnpm dev:api
```

If `@nestjs-modules/mailer` cannot resolve `lodash`, run `pnpm install` from
the repository root. The workspace uses `publicHoistPattern` for that package's
undeclared runtime dependency.
