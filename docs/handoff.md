# Development handoff

<!-- Copy this entry's headings for each new session. Keep the newest entry first. -->

## 2026-12-14 · Phase 1 database and authentication · `feat/phase-1-core-schema-auth`

### Changes and context

Renamed the local branch from `feat/core-schema-auth` in place. The before and after change lists matched. Base commit `0835b65` is unchanged. No commits or pushes.

- Created `lib/db`, `lib/redis`, `lib/auth`, `lib/authorization`, `lib/dal`, `lib/services`, `lib/validation`, `lib/env.ts`, `lib/errors.ts`, `instrumentation.ts`, `drizzle.config.ts` and `drizzle/` SQL, snapshots and journal.
- Created `app/api/auth/{register,login,logout,me}/route.ts`, login, register and account pages, and `app/auth-form.tsx`.
- Created `.env.example`, `compose.test.yaml`, `pnpm-workspace.yaml`, unit, integration and support files under `__tests__`, [database documentation](database.md) and [security review](security.md).
- Modified `.github/workflows/ci.yml`, `.gitignore`, `README.md`, `package.json`, `pnpm-lock.yaml`, `vitest.config.mts`, `__tests__/page.test.tsx`, `app/page.tsx`, `app/layout.tsx`, `app/globals.css`, this handoff and the ignored local `.env` (app origin only). No tracked files removed.

### Migrations and configuration

Reviewed and applied `0000_core_schema` and `0001_account_and_record_guards` to isolated `gym_test` first, then to the confirmed empty local `gym_dev`. Both journals have two migrations. Development has four empty business tables and eight triggers. No reset or seed. Users have many memberships and bookings, trainers teach many classes, and each booking belongs to a class. Foreign keys restrict deletion. Confirmed bookings are unique per member and class. Booking requires a free seat and an active membership covering the class date in Asia/Riyadh.

Use Node 26 and pnpm 12.29.0. Keep existing development credentials. Set `POSTGRES_PASSWORD`, `DATABASE_URL`, `REDIS_URL` and `APP_ORIGIN`. Optional settings are `REDIS_NAMESPACE`, `TRUST_PROXY`, `TEST_DATABASE_URL` and `TEST_REDIS_URL`. Follow the README for Docker and PowerShell. Run `pnpm install --frozen-lockfile`, `docker compose up -d --no-recreate --wait`, `pnpm test:services`, `pnpm verify`, `pnpm db:migrate` and `pnpm dev`. Local app origin is http://localhost:3001. CI supplies separate service URLs. Test fixtures use random identities and remain in temporary test storage.

### Authentication and permissions

Registration creates MEMBER accounts and requires separate login. Argon2id protects passwords. Redis holds expiring sessions under digested identifiers. An HttpOnly cookie carries the opaque identifier. Server checks enforce active status, current permissions, account version, 30-minute idle and eight-hour absolute limits. Mutations require the trusted origin, a custom header and JSON. Account changes revoke previous logins. See the security review for evidence and operational checks.

| Role | Allowed scope |
| --- | --- |
| ADMIN | Own profile, other accounts' roles and activation, memberships, classes, participant names and bookings |
| TRAINER | Own profile, assigned classes and confirmed participant names |
| MEMBER | Own profile and memberships, upcoming classes with seats, own booking history, creation and cancellation |

### Quality gates

| Check | Local result |
| --- | --- |
| `pnpm lint` | Passed |
| `pnpm typecheck` | Passed |
| `pnpm test` | Passed, 28 tests across 3 files |
| `pnpm verify` | Passed, including all 28 tests |
| `pnpm build` | Passed, Next.js 16.5.1 with one build worker |
| `pnpm exec drizzle-kit check` | Passed |

The malformed URL test initially exposed a thrown URL parser error. Non-throwing parsing now returns a validation failure. All gates were verified sequentially. An earlier attempt was interrupted during Windows delays. Low free memory and high page reads were observed. The exact cause is unconfirmed. Docker reported all four gym containers exited with status 255. Restarted them without recreation and confirmed all four healthy. Limited local worker counts for verification and configured serial Vitest files.

### Manual Test

- [x] Start the production build on localhost port 3001 with isolated test services. In Chrome open `/account` while signed out and confirm redirection to `/login`.
- [x] Register a unique member, sign in separately, check name, role, production cookie flags and the safe response from `/api/auth/me`. Sign out and confirm the endpoint returns 401 and the cookie is gone.
- [x] Check the development database after the browser test. Expect zero development users. Confirm the development Redis service answers PING.
- [ ] In staging, verify TLS, trusted proxy handling, rate limits, Redis ACLs, least-privilege database access and secret rotation with operations.
- [ ] On a pull request to main, check the isolated service startup, frozen install, migration tests, verify and build on GitHub Actions.

### Known issues and unfinished work

Auth endpoints and minimal account UI are available. Gym operations remain internal. Privileged users exist only in test fixtures. Production provisioning, email verification, recovery and MFA are separate work. No deployment or remote CI run was performed. The earlier ESLint peer warnings remain. Drizzle Kit also brings deprecated esbuild-kit dependencies. The reviewed build policy relies on packaged binaries for Argon2 and esbuild.

### Next task

Phase 2 should establish operator-approved administrator provisioning and expose the existing membership and class operations through authorized management routes.

## 2026-12-14 · Local services · `feat/codex-standards`

### Changes and context

- Created `compose.yaml` and a Git-ignored local `.env`.
- Updated `README.md` and `docs/handoff.md`. Both services use named volumes and loopback ports.

### Migrations and configuration

No migrations. Follow the README to set `POSTGRES_PASSWORD`, `DATABASE_URL` and `REDIS_URL` on a fresh checkout. Keep the password with the existing database volume.

### Quality gates

`pnpm verify` passed with both services healthy. `pnpm lint`, `pnpm typecheck` and `pnpm test` each passed (1 test).

### Manual Test

- [x] Run `docker compose up -d --no-recreate --wait` and confirm both services are healthy.
- [x] Connect from Windows using the local URLs. PostgreSQL returned 1 for `SELECT 1` on gym_dev and Redis returned PONG for PING.

### Known issues and unfinished work

An overlapping startup check hit a name conflict during creation. The subsequent run reused both containers successfully. The application test still does not exercise these services.

### Next task

Verify the separate CI service containers on the first pull request to main.

## 2026-12-14 · Pull request CI · `feat/codex-standards`

### Changes and context

- Created `.github/workflows/ci.yml` for pull requests targeting `main`.
- Modified `package.json` and `docs/handoff.md`. The existing `version` script delegates to the new `verify` script.

### Migrations and configuration

No migrations or repository secrets required. CI uses Node 26, pnpm 12.29.0 and a frozen lockfile. PostgreSQL 17 and Redis 7 have health checks. The verification step receives `DATABASE_URL` and `REDIS_URL` for these disposable services.

### Quality gates

Local `pnpm verify` passed.

| Command | Result |
| --- | --- |
| `pnpm lint` | Passed |
| `pnpm typecheck` | Passed |
| `pnpm test` | Passed, 1 file and 1 test |

### Manual Test

- [ ] Open a pull request targeting `main`. Confirm both services become healthy and the verify job passes.
- [ ] Push a deliberately failing test to a disposable PR branch. Confirm CI reruns and fails at verification.

### Known issues and unfinished work

Docker was unavailable locally. The starter test does not connect to either service. The earlier ESLint peer compatibility review remains open.

### Next task

Confirm service startup and the frozen install on the first GitHub Actions run.

## 2026-12-13 · Quality gates and skill validation · `feat/codex-standards`

### Changes and context

Resolved the missing scripts from the previous entry. No testing infrastructure or gym business logic existed. The first component test renders the starter page and checks the accessible Documentation link, destination, new-tab target and link protections.

- Created `vitest.config.mts` and `__tests__/page.test.tsx`.
- Modified `package.json`, `pnpm-lock.yaml` and `docs/handoff.md`.

### Migrations and configuration

No migrations or runtime changes. Run `pnpm install --frozen-lockfile` after checkout. Tested with Node 26 and pnpm 12. Updated Node types to 26. Vitest uses React, jsdom, Testing Library and Vite's native tsconfig path resolution. The existing version script now calls typecheck.

### Quality gates

| Command | Result |
| --- | --- |
| `pnpm lint` | Passed |
| `pnpm typecheck` | Passed with `next typegen && tsc --noEmit` |
| `pnpm test` | Passed, 1 file and 1 test |

Both skills passed the official `quick_validate.py` with PyYAML 6.0.3 in a temporary Python virtual environment. Both appeared in the project skill catalog. A fresh read-only Codex CLI session selected and read both skills for a combined session wrap-up and policy compliance request without either skill name. It used the previous handoff, so its gate information was historical.

### Manual Test

- [ ] From a fresh checkout, install with the frozen lockfile and run all three gates before starting Next.js. Expect route types to generate and all gates to pass.
- [ ] In a disposable copy, change the Documentation link path and run `pnpm test`. Expect the destination assertion to fail.

### Known issues and unfinished work

`pnpm peers check` reports that eslint-plugin-import, eslint-plugin-jsx-a11y and eslint-plugin-react do not declare ESLint 10 support. The earlier interactive picker and manual invocation checks remain open. Replace the starter-page test when the homepage changes.

### Next task

Review the ESLint plugin compatibility ranges and select a supported combination before enforcing strict peer checks in CI.

## 2026-12-13 · Codex project standards · `feat/codex-standards`

### Changes and context

Added project rules and two reusable skills. Preserved all three Next.js instruction blocks. The repository has no initial commit. Existing untracked application files predate this session.

- Created `.agents/skills/feature-handoff/SKILL.md`, `.agents/skills/security-audit/SKILL.md` and `docs/handoff.md`.
- Modified `AGENTS.md`.

### Migrations and configuration

No migrations, runtime configuration changes or dependency changes.

### Quality gates

| Command | Result |
| --- | --- |
| `pnpm lint` | Passed |
| `pnpm typecheck` | Unavailable, missing script |
| `pnpm test` | Unavailable, missing script |

### Manual Test

- [ ] In a fresh Codex session at the repository root, open the skill picker with `$`. Expect both project skills to appear.
- [ ] Ask `$security-audit` to summarize the documented access policy. Expect evidence, required safeguards and human review items, with no unsupported compliance claims.
- [ ] In a disposable working copy, ask `$feature-handoff` to end a session. Expect prior blockers to remain and unexecuted tests to stay unchecked.

### Known issues and unfinished work

Two quality gates are unavailable. Manual skill discovery and invocation remain unverified.

### Next task

Define the missing typecheck and test scripts and verify all three gates.
