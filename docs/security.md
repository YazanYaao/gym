# Authentication and authorization

## Request flow

Use the same origin as `APP_ORIGIN`. Browser mutations require an exact Origin, `X-Gym-Request: 1` and `Content-Type: application/json`. The 8 KiB body limit and strict Zod schemas apply before service calls. Cross-origin access is not enabled. The routes return private, non-cacheable responses. Failures use `{ error: { code, message } }`.

| Method | Route | Body and outcome |
| --- | --- | --- |
| POST | `/api/auth/register` | `fullName`, `email`, `password`. Public, creates MEMBER only. New and duplicate emails receive the same confirmation. Sign in separately. |
| POST | `/api/auth/login` | `email`, `password`. Public, active accounts only. Replaces the browser's previous session with a fresh cookie. |
| POST | `/api/auth/logout` | Empty JSON object. Idempotently revokes only the presented session and expires the cookie. |
| GET | `/api/auth/me` | Authenticated only. Returns user ID, name, email and current role. |

Names are trimmed and limited to 120 characters. Email is trimmed, lowercased and limited to 254 characters. Passwords keep whitespace and must contain 15–128 characters. Argon2id uses 19 MiB, two iterations and parallelism one. See [OWASP password storage guidance](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

The opaque cookie carries 32 random bytes encoded as base64url. Only its SHA-256 digest appears in Redis keys. The cookie is HttpOnly, host-only, SameSite=Lax and scoped to /. Production uses Secure and the `__Host-` prefix. Redis enforces a sliding 30-minute idle timeout capped at eight hours from login. Each session references the user ID, account version and timestamps. Each authenticated call checks current PostgreSQL state. Password, role, email and activation changes invalidate earlier versions. Stale records expire or are removed on access. Users must sign in again after a privilege change. Logout ends the current browser session. A failed Redis operation must be retried before assuming revocation succeeded.

Redis counters are atomic and use 15-minute fixed windows. Per normalized email, registration permits three attempts and sign-in permits ten. With `TRUST_PROXY=true`, per-IP limits also apply (10 registrations and 50 logins per window). Only enable this when the app is reachable exclusively through a trusted proxy that overwrites `X-Real-IP`. Configure edge request limits for production. Identifiers in keys are hashed, and each namespace includes the environment. Use separate Redis instances or ACLs across deployments.

Without a trusted proxy, an additional deployment-wide limit of 30 registrations and 120 logins per minute bounds work across distinct accounts. The product owner should confirm these thresholds before launch.

## Access matrix

| Operation | ADMIN | TRAINER | MEMBER |
| --- | --- | --- | --- |
| Profile | Own | Own | Own |
| Account activation and roles | Other accounts | Denied | Denied |
| Memberships | All, create and change status | Denied | Own read |
| Classes | All, create and update | Assigned only | Upcoming with seats |
| Participant names | All confirmed | Confirmed in assigned classes | Denied |
| Booking history, creation, cancellation | All members | Denied | Own only |

Authentication is the only public API surface in this phase. Gym operations are internal server functions. They take the session from the trusted cookie boundary, independently resolve access and apply ownership predicates. Privileged test fixtures exist only in isolated tests. No default administrator or trainer account is created.

## Compliance summary

Reviewed 2026-12-14 using Phase 1 source, the local production build, 28 Vitest tests and a Chrome smoke test against isolated services. Verified statuses refer to this scope only. The deployed infrastructure and GitHub Actions run have not been observed.

| Control | Documented policy and evidence | Status | Required safeguard or follow-up |
| --- | --- | --- | --- |
| Authentication and sessions | `lib/auth`, `lib/services/auth.ts`, integration tests and Chrome checked password verification, active accounts, cookie flags, login rotation, lifetime bounds and logout. | Verified | Confirm timeouts and rate thresholds under real load. |
| RBAC | `lib/authorization` and the unit matrix enforce explicit grants and default denial. Tests confirm changed roles invalidate prior sessions. | Verified | Apply the same checks to future management routes. |
| Ownership | `lib/dal/gym.ts` and `lib/services/bookings.ts` filter queries by the authenticated member or assigned trainer. Integration tests cover cross-account reads and cancellation. | Verified | Keep participant fields limited to names. |
| Zod | Strict request schemas, bounded payloads, explicit account fields and configuration validators. Unit and route tests cover rejected fields and malformed values. | Verified | Validate new operations at their entry points. |
| Drizzle | Typed predicates, explicit profile and roster fields, transaction locks and migrations. Tests verify concurrent booking and the partial unique index. | Verified | Retain the same transaction discipline for new writers. |
| Route Handlers and Server Actions | Four auth routes, exact origin, required header, session checks and private responses in `lib/auth/http.ts` and `app/api/auth`. No Server Actions. | Verified | Verify public origin and header handling in staging. |
| Redis | Session and counter TTLs, version checks, environment-specific keys and safe failure tests. | Partial | Operations must verify deployment ACLs, network isolation and transport protection. |
| Secrets | `instrumentation.ts`, `lib/env.ts`, server-only modules and ignored local environment. | Partial | Confirm secret manager, rotation and database grants in deployment. |
| Errors and data protection | Auth errors expose only predefined codes and messages. Tests cover generic login errors, a simulated Redis outage and safe profile fields. | Verified | Verify infrastructure logs and retention outside the app. |

## Human review

- Operations must validate TLS, trusted origin and proxy behavior, Redis ACLs, private network access, backup policy, and separate migration and runtime database privileges. Test rotation of database and Redis credentials through the deployment secret manager and restart connections. Change the Redis namespace to invalidate a deployment's logins when necessary.
- The product owner must approve privileged account provisioning, membership status transitions, cancellation rules, and handling of future assignments when access changes.
- Security and operations must review production rate thresholds and session lifetimes, authentication logging and incident procedures. Keep request bodies, passwords, session cookies, database URLs and personal details out of logs. Registration does not verify email ownership. Password recovery and MFA are outside Phase 1.
