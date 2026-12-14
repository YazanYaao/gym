# Development handoff

<!-- Copy this entry's headings for each new session. Keep the newest entry first. -->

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
