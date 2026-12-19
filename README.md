# Gym Management System

Phase 3 adds QR passes, gate scanning and gym entry history alongside class scheduling, bookings, cancellation and staff rosters. See the [design system](docs/design-system.md). See [database design](docs/database.md) and [security controls](docs/security.md).

## Getting Started

Use Node 26, pnpm 12.29.0 and Docker Compose. On a fresh checkout copy
`.env.example` to `.env` and replace both password placeholders with the
same random hexadecimal value. Keep the existing credentials for an existing
PostgreSQL volume. Set `APP_ORIGIN=http://localhost:3001` without a trailing slash.
If the current PowerShell session cannot find Docker Desktop or blocks the pnpm
PowerShell launcher, use the CLI directory and `pnpm.cmd` in that session.

```powershell
$env:Path = "$env:ProgramFiles\Docker\Docker\resources\bin;$env:Path"
pnpm.cmd --version
```

```bash
pnpm install --frozen-lockfile
docker compose up -d --no-recreate --wait
pnpm test:services
pnpm verify
pnpm db:migrate
pnpm dev
```

Open [the registration page](http://localhost:3001/register), create a member, then sign in to browse /classes. Open My account for your profile. Booking requires an active membership covering the class day. No privileged accounts are seeded.

## Testing

The Vitest suite applies migrations to a dedicated `gym_test` database on port 5433 and uses Redis on 6380. The local test project uses temporary storage. Production and development URLs are never test fallbacks. Optional overrides `TEST_DATABASE_URL` and `TEST_REDIS_URL` are read from the test process environment. GitHub Actions supplies its own isolated containers and URLs.

Test files run serially. Each run generates new test users and a separate Redis namespace. Test rows remain in temporary PostgreSQL storage for the container's running lifetime. No database reset or shared Redis flush is needed.

Run `pnpm verify` for ESLint, strict typechecking and Vitest. Run `pnpm build` separately. Both commands run in pull request CI. Use `docker compose -f compose.test.yaml stop` to stop disposable test services and `docker compose stop` to stop development services without deleting their volumes.


## Phase 3 · QR entry

Apply all migrations with `pnpm db:migrate` on the intended database, then sign in again. Existing Redis-only logins predate the durable session record. Use a MEMBER with current coverage at `/pass` and an ADMIN at `/gate` and `/attendance`. Browser cameras require localhost or HTTPS and permission. Frames are decoded locally. Class bookings and gate entries have separate histories.

The optional server settings in .env.example default to QR_TTL_SECONDS=30, CHECK_IN_COOLDOWN_SECONDS=300, MEMBERSHIP_CACHE_SECONDS=300, QR_LIMIT=12, SCAN_LIMIT=180 and INVALID_QR_LIMIT=30. Limits are per minute. Use separate database and Redis namespaces per environment. See [gate transactions and cleanup](docs/database.md#phase-3-gate-transactions) and [security](docs/security.md#phase-3-gate-access) for recovery and operations.

Start disposable PostgreSQL and Redis with `pnpm test:services`, then run `pnpm verify`, `pnpm build` and `pnpm exec drizzle-kit check`. Gate tests use isolated services and inject outages without flushing shared storage.
