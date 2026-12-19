# Development handoff

<!-- Copy this entry's headings for each new session. Keep the newest entry first. -->

## 2026-12-19 · Phase 3 QR gate check-in · `feat/phase-3-qr-check-in`

### Changes and context

Started from clean fetched origin/main afb5ad2 after confirming Phase 2 b33f433 was an ancestor. No staging, commits, pushes, merges or PRs.

- Created app/{pass,gate,attendance}/{page,loading}.tsx, app/ui/gate.tsx, app/api/check-ins/{route,me/route,qr/route,scan/route}.ts, lib/services/{gate,gate-cache}.ts, __tests__/{gate.test.tsx,integration/gate.test.ts}, drizzle/0003_qr_gate.sql and drizzle/meta/0003_snapshot.json.
- Updated lib/auth/{http,session}.ts, lib/authorization/policy.ts, lib/dal/admin.ts, lib/db/schema.ts, lib/redis/client.ts, lib/validation/config.ts, app/ui/{shared,shell}.tsx, app/globals.css, drizzle/meta/_journal.json, package.json, pnpm-lock.yaml, .env.example, .github/workflows/ci.yml, README.md and docs/{security,database,design-system,handoff}.md. No files deleted.
- The existing shell and semantic tokens support a mobile pass (qrcode.react), camera scanner (lazy @zxing/browser), recent activity and filtered cursor history. Gate attendance is independent of class bookings.

### Migrations and configuration

Reviewed 0003 and applied all four migrations to isolated gym_test first, then gym_qr_preview on port 5433. No development migration, reset or seed. Apply pending migrations with pnpm db:migrate before using a normal development login. Sign in again for durable sessions. README and .env.example list QR_TTL_SECONDS, CHECK_IN_COOLDOWN_SECONDS, MEMBERSHIP_CACHE_SECONDS, QR_LIMIT, SCAN_LIMIT and INVALID_QR_LIMIT. CI checks migration consistency.

Local production-mode preview at http://localhost:3001 uses synthetic accounts, a separate namespace and a loopback fault proxy on port 6393 forwarding to isolated Redis on 6380. Temporary local preview tooling, private fixture access file and masked screenshots are in %TEMP%/gym-phase3. Do not share access files. Stop preview and proxy and retire temporary access data after review. Test services use disposable storage.

### Transactions and permissions

See [gate transactions](database.md#phase-3-gate-transactions) and [security review](security.md#phase-3-gate-access). Only MEMBER issues a 30-second opaque pass. ADMIN scans the bearer value. PostgreSQL stores SHA-256 digests, locks member and token, checks coverage in Riyadh and five-minute cooldown, and commits consumption, entry and audit atomically. A member version and durable queue protect the five-minute Redis cache. The admin mutation layer attempts eviction after commit. PostgreSQL validates gate sessions and records the same 60-second budgets as Redis (12 issues, 180 scans and 30 invalid submissions per actor). Trusted network budgets are tenfold. Gate calls recover automatically after bounded Redis failures. New logins still require Redis.

### Quality gates

| Command | Local result |
|---|---|
| pnpm lint | Passed |
| pnpm typecheck | Passed |
| pnpm test | Passed, 55 tests |
| pnpm verify | Passed, 55 tests |
| pnpm build | Passed, 25 static pages generated |
| pnpm exec drizzle-kit check | Passed |

An early Vitest worker shutdown warning did not recur in the final suite. With Redis healthy and with injected unavailability, ten authenticated Promise.all scans using a ten-connection PostgreSQL pool gave one approval, nine USED_QR responses, one consumed pass and one attendance row each. Competing pass issuance yielded one approval and one revoked rejection. Forced audit failure rolled back consumption and attendance. Coverage includes rate windows, stale cache, concurrent suspension, timeout recovery, session revocation and role isolation.

### Manual Test

- [x] In isolated Chrome sessions, check /pass, rotation and an admin camera scan of the generated QR. Observe approval, refresh and scan again for a duplicate warning.
- [x] Suspend and renew synthetic coverage. Refresh the pass to observe frozen status then a new scannable pass.
- [x] Start the scanner by keyboard with camera permission denied. Verify guidance, reduced motion, long content and enlarged text at 320px.
- [x] Disconnect only preview Redis after login. Refresh and scan successfully. Reconnect and observe normal refresh and recovery logs.
- [x] Open attendance, search a synthetic name and check results. Inspect /pass, /gate and /attendance at 320, 390, 768 and 1440px for page overflow. Mask pass and camera content in screenshots.
- [ ] Test physical front and rear cameras, switching and low light on a real gate device.

### Known issues and unfinished work

Browser checks used Chrome with a canvas MediaStream and real SVG encoding and ZXing decoding. Some stationary synthetic frames timed out. The complete flow passed on the final production build with simulated camera movement, including the outage scan and recovery. Chrome reported zero console or page errors and no hydration warnings were observed. No physical camera or hardware was tested. Deployment TLS, Redis ACLs, logging, cleanup schedules and retention need human review. A copied live pass can be presented first. Existing gate sessions can continue during Redis outages until their deadlines. Login and non-gate features still depend on Redis.

### Next task

Run a supervised physical-device acceptance test before rollout. Record scan latency, lighting, camera switching and operator recovery behavior.

## 2026-12-15 · Phase 2 class bookings and design system · `feat/phase-2-class-bookings`

### Changes and context

Started clean from fetched origin/main at 9c3745d. No commits, staging, push, merge or PR. No new project dependencies.

- Created app/api/classes/{route,participants/route,eligible/route}.ts, app/api/bookings/{route,cancel/route}.ts, app/{classes,bookings}/page.tsx, app/error.tsx and app/ui/{shell,shared,sessions,details,feedback,dates}.
- Created lib/auth/booking-http.ts, lib/dal/schedule.ts, __tests__/integration/bookings.test.ts, drizzle/0002_booking_requests.sql and drizzle/meta/0002_snapshot.json.
- Created and applied .agents/skills/design/SKILL.md and [the design reference](design-system.md). The skill passed skill-creator quick_validate.py. The responsive shell uses charcoal navigation, warm surfaces, emerald actions, system typography, inline icons, native controls and dialogs. Server pages fetch authorized records. Client components handle filtering, feedback and confirmation.
- Modified app/{layout,auth-form}.tsx, app/globals.css, app/{account,login,register}/page.tsx, lib/auth/{http,rate-limit}.ts, lib/dal/gym.ts, lib/db/schema.ts, lib/errors.ts, lib/services/bookings.ts, drizzle/meta/_journal.json, __tests__/integration/core.test.ts, README.md and docs/{database,security,handoff}.md. No files deleted.

### Migrations and configuration

Reviewed and applied 0002_booking_requests after 0000 and 0001 to isolated gym_test, then gym_preview and local gym_dev. Verified three migrations on test and development. Development had zero business rows before migration and zero users and receipts afterward. No reset or development seed. No new environment keys. Use the README setup for a new machine including pnpm test:services, pnpm verify, pnpm db:migrate and pnpm dev. Keep DATABASE_URL, REDIS_URL, APP_ORIGIN and REDIS_NAMESPACE separate per environment.

Live preview on http://localhost:3001 uses the dev server bound to localhost, temporary gym_preview on the isolated test PostgreSQL service and a separate Redis namespace. Synthetic users sign in normally. Temporary local access data, automation and screenshots are under %TEMP%/gym-phase2 outside Git. Stopping the test services loses the preview data. Remove temporary credentials after review. A normal pnpm dev uses gym_dev.

### Transactions and permissions

See [database](database.md#phase-2-transactions) and [security review](security.md#phase-2-api). Both mutations share an actor check, claim and class FOR UPDATE lock. A fresh READ COMMITTED statement counts confirmed seats after admission locks. Eligibility uses inclusive Asia/Riyadh dates. Cancellation conditionally changes one owned confirmation before start. Admins can act for members, trainers see assigned rosters, and members see their own bookings and available upcoming classes.

The 24-hour PostgreSQL receipt is unique by actor, operation and UUID. Canonical SHA-256 and minimal result commit with the write. Matching retries replay under current access, changed payloads conflict and transient failures roll back. Retry in the same dialog. After reload confirm history first. Redis limits attempts to 60 per minute per actor. Cleanup SQL is documented for operations.

### Quality gates

| Check | Local result |
| --- | --- |
| `pnpm lint` | Passed |
| `pnpm typecheck` | Passed |
| `pnpm test` | Passed, 36 tests across four files |
| `pnpm verify` | Passed including all 36 tests |
| `pnpm build` | Passed, 18 static generation steps |
| `pnpm exec drizzle-kit check` | Passed |

Real PostgreSQL Promise.all with ten authenticated eligible members and ten pool connections produced one 201 and nine 409 FULL responses. Direct state showed one confirmation and zero seats left. Other cases include simultaneous retries, duplicate releases, rebooking, membership dates and suspension, cancelled and past classes, ownership, assignment, rate limits, expiry and a forced PostgreSQL receipt failure followed by a successful retry. Early lint errors were fixed by deriving started state in SQL. Restored the auth-specific generic diagnostic after its regression test failed.

### Manual Test

- [x] Use local Chrome and isolated logins at 1440, 768, 390 and 320px with reduced motion. Check role navigation, no schedule overflow, search empty state and clearing, confirmation and Escape.
- [x] Simulate a lost 201 after commit. Retry in the same dialog and check identical key, one visible booking and success focus. Cancel and find the record under History.
- [x] Navigate forward a week, filter by trainer, check that stale confirmation is gone, open the account menu and sign out.
- [x] Use trainer and admin accounts. Check full classes, delayed participant loading and confirmed names. Create and cancel a booking for an eligible member. Confirm the member without coverage sees a safe 403 alert. No hydration or uncaught page errors observed. The deliberate network abort and denied request appear in the console.
- [ ] Exercise large rosters, long names, zoom and screen readers across browsers in staging. Verify deployment controls and GitHub Actions.

### Known issues and unfinished work

Admin member selection and staff rosters load all matching rows. Confirmation keys survive retries within an open dialog only. Product review is needed for the pre-start cutoff, rate limits and class cancellation workflow. No class cancellation endpoint or bulk participant changes. Operations must schedule expired-key cleanup and verify production grants, TLS, Redis ACLs and secret rotation. Prior provisioning, recovery, MFA and dependency peer review remain open. No deployment or remote CI run.

### Next task

Implement operator-approved administrator provisioning with audit logging and tests for revoked access.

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
