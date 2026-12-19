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

The opaque cookie carries 32 random bytes encoded as base64url. Only its SHA-256 digest appears in Redis keys. The cookie is HttpOnly, host-only, SameSite=Lax and scoped to /. Production uses Secure and the `__Host-` prefix. Redis enforces a sliding 30-minute idle timeout capped at eight hours from login. Each session references the user ID, account version and timestamps. Each authenticated call checks current PostgreSQL state. Password, role, email and activation changes invalidate earlier versions. Stale records expire or are removed on access. Users must sign in again after a privilege change. Logout ends the current browser session. Since Phase 3, logout revokes the PostgreSQL session first. A failed Redis eviction cannot authorize a revoked session. Retry logout if PostgreSQL is unavailable.

Redis counters are atomic and use 15-minute fixed windows. Per normalized email, registration permits three attempts and sign-in permits ten. With `TRUST_PROXY=true`, per-IP limits also apply (10 registrations and 50 logins per window). Only enable this when the app is reachable exclusively through a trusted proxy that overwrites `X-Real-IP`. Configure edge request limits for production. Identifiers in keys are hashed, and each namespace includes the environment. Use separate Redis instances or ACLs across deployments.

Without a trusted proxy, an additional deployment-wide limit of 30 registrations and 120 logins per minute bounds work across distinct accounts. The product owner should confirm these thresholds before launch.

## Access matrix

| Operation | ADMIN | TRAINER | MEMBER |
| --- | --- | --- | --- |
| Profile | Own | Own | Own |
| Issue QR and read personal entries | Denied | Denied | Own |
| Scan passes and search attendance | All | Denied | Denied |
| Account activation and roles | Other accounts | Denied | Denied |
| Memberships | All, create and change status | Denied | Own read |
| Classes | All, create and update | Assigned only | Upcoming with seats |
| Participant names | All confirmed | Confirmed in assigned classes | Denied |
| Booking history, creation, cancellation | All members | Denied | Own only |

Only registration, login and session clearing are available without a current account. Class and booking handlers call protected server functions. They take the session from the trusted cookie boundary, independently resolve access and apply ownership predicates. Privileged fixtures exist only in isolated tests and local preview storage. No default administrator or trainer account is created.

## Phase 1 compliance summary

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


## Phase 2 API

All routes below use private, no-store responses. Read parameters are strict query strings. Both POSTs require the existing origin, marker and JSON checks plus an Idempotency-Key UUID. See [transaction and retry rules](database.md#phase-2-transactions). Class details are included in each schedule item.

| Method and path | Input | Scope and result |
| --- | --- | --- |
| GET /api/classes | day as YYYY-MM-DD in Riyadh | Members see upcoming, non-cancelled classes with free seats. Trainers see assigned classes. Admins see all classes on that day. Includes trainer name, occupancy and own booking indicator. |
| GET /api/classes/participants | classId | Admins and assigned trainers see confirmed names only. Unassigned trainers receive an empty list. |
| GET /api/classes/eligible | classId | Admin only. Active member IDs and names with coverage and no confirmed seat. Creation checks eligibility again. |
| GET /api/bookings | view defaults to upcoming, or history. page starts at 1 | Members see their own items. Admins see all with member names. 25 per page plus a more flag. |
| POST /api/bookings | classId plus memberId for admins only | 201 with booking ID and CONFIRMED. Requires a current member with qualifying coverage. |
| POST /api/bookings/cancel | bookingId | 200 with ID and CANCELLED for the owner or admin before start. No membership required for release. |

Bad input returns 400, signed-out requests with valid input 401, denied permissions and missing coverage 403, missing or inaccessible cancellation targets 404, changed payloads and unavailable seats 409. The 60-attempt fixed minute window per authenticated actor covers creation and cancellation including retries. Retry 429 after backoff. Infrastructure errors return 503. The UI uses the same DAL for server-rendered lists.

## Compliance summary

Reviewed 2026-12-15. Scope includes accounts entering the schedule, eligibility, booking mutations and receipts, member history and staff rosters. Local evidence comes from source review, isolated PostgreSQL and Redis integration tests in __tests__/integration/{core,bookings}.test.ts and Chrome with synthetic accounts. Deployment controls remain outside this evidence.

| Control | Documented policy and evidence | Status | Required safeguard or follow-up |
| --- | --- | --- | --- |
| Authentication and sessions | lib/auth/session.ts checks cookie format, digest lookup, active account and version, idle and absolute expiry. HttpOnly Lax cookie, Secure and host prefix in production. Login rotates and logout revokes. Core tests cover invalidation. Booking tests reject a revoked retry. | Verified | Confirm production HTTPS and proxy configuration. |
| RBAC | lib/authorization/policy.ts and authorize.ts enforce current permissions. Schedule, history, eligible candidates, rosters and mutations each authorize. Tests deny trainer writes and member candidate reads. | Verified | Review privileged role grants. |
| Ownership and IDOR | lib/dal/{gym,schedule}.ts restrict by member and trainer. lib/services/bookings.ts binds member, scopes cancellation lookup and update and checks receipt visibility. Cross-member cancellation and unassigned roster tests pass. | Verified | Preserve predicates for future bulk operations. |
| Zod | lib/auth/{http,booking-http}.ts validate origin, marker, JSON and UUID keys. Strict route and DAL schemas reject unknown and duplicate query fields, invalid dates and IDs. 8 KiB request ceiling. | Verified | Bound ingress header and request sizes at the edge. |
| Drizzle | Explicit projections, parameter binding and static SQL in schedule and booking modules. The test-only temporary constraint uses a locally generated UUID in DDL. | Verified | Restrict runtime grants and keep DDL privileges out of the web role. |
| Route Handlers and Server Actions | app/api/{classes,bookings} wrap each handler in authRoute with independent DAL or service checks. CSRF rejection and forged memberId tested. No Server Actions added. | Verified | Preserve same-origin deployment. |
| Redis | lib/auth/rate-limit.ts hashes actor IDs and sets atomic counter expiry. Tests verify 429 and actor isolation. Redis stores no seat count. | Partial | Verify network ACLs, TLS and namespace separation in deployment. |
| Secrets | lib/env.ts, instrumentation.ts and server-only modules keep connections private. Preview passwords generated locally outside Git for disposable accounts only. | Partial | Operations must verify vault rotation and destroy preview credentials with the fixtures. |
| Errors and data protection | lib/errors.ts and auth/http.ts return fixed codes and messages. Safe 503 rollback test, names-only roster assertions and Phase 1 storage outage test. | Verified | Review infrastructure logs for request data and access retention. |
| Concurrency | Class FOR UPDATE, shared eligibility locks, fresh confirmed count, unique index, guarded cancellation. Ten live pool clients, one admission, nine FULL responses and zero seats left. Mixed and duplicate writes tested. | Verified | Require every writer to follow the same class lock order. |
| Idempotency | 0002_booking_requests and lib/services/bookings.ts enforce actor, operation and UUID uniqueness. Tests cover simultaneous retries, changed payloads, expiry, stale sessions, replay after cancellation and rollback on failed receipt storage. | Verified | Schedule bounded cleanup and retain keys for 24 hours. |

## Human review

- Operations should provide staging evidence for the deployment controls above, backup and recovery, hourly expired-key cleanup and credential rotation. Review the disposable preview before sharing access.
- Product and security owners should approve the pre-start cancellation cutoff, booking limit, retention window, staff provisioning and treatment of confirmed attendees when a class is cancelled.
- Engineering should confirm CI and test larger rosters and the eligible-member picker against realistic volumes. Staff lists currently return all matches.


## Phase 3 gate access

The MEMBER can POST an empty JSON object to /api/check-ins/qr and GET /api/check-ins/me. ADMIN can POST only a token to /api/check-ins/scan and GET /api/check-ins with q, from, to and cursor. TRAINER has no gate permissions. All four routes are private, no-store. Admission returns 200 APPROVED. Duplicate and used passes return 409, remaining gate denials return 422, and ineligible issuance returns 403. Authentication, authorization, rate limiting and dependency errors use the existing error envelope.

Use the existing random cookie with an environment-scoped digest in auth_sessions. Sign in again after the migration. Normal login and existing non-gate routes retain Redis requirements. Gate pages and handlers use PostgreSQL sessions independently, verifying active account, role, auth_version, 30-minute idle and eight-hour absolute deadlines. Rotation and logout remove the previous durable row. A Redis eviction failure cannot restore access. PostgreSQL unavailability fails closed. Redis-only deletion is insufficient for incident revocation. Revoke the durable row or advance auth_version and remove stale Redis keys. Sign out unattended scanners.

Gate limits share the environment prefix but have separate gate:issue, gate:scan and gate:invalid keys with hashed identifiers. Per-minute defaults allow 12 pass requests per member for automatic rotation and retries, 180 scans per operator for peak traffic, and 30 invalid, expired or replay attempts per operator. Trusted proxy networks receive ten times each threshold when configured. Lua atomically counts and expires keys. PostgreSQL UPSERT counts the same attempts across failover, so Redis restarts cannot renew the allowance. Over-limit responses carry Retry-After. A 500 ms connection timeout and 650 ms gate operation deadline bound waits. After failure a process skips Redis for three seconds and probes again on demand. The database remains authoritative throughout recovery.

### Gate compliance summary

| Control | Documented policy and evidence | Status | Required safeguard or follow-up |
|---|---|---|---|
| Authentication and sessions | lib/auth/session.ts and core and gate integration cases cover digest storage, rotation, revocation, idle and hard deadlines, outage and account changes. | Verified locally | Verify production HTTPS and cookie delivery. |
| RBAC | Gate pages and gateActor apply the role matrix. Locked mutations recheck the live session. Gate tests exercise all three roles. | Verified locally | Review staff provisioning. |
| Ownership and IDOR | issuePass derives ownership, scanPass resolves a digest and personal history filters by the session ID. Tests reject supplied IDs. | Verified locally | Retain ownership checks on new exports. |
| Zod | Strict request bodies, cursor tuple, date filters, configuration and trusted IP checks in gate.ts, gate-cache.ts and auth/http.ts. | Verified locally | Keep proxy header rewriting enabled if trusted. |
| Drizzle | Parameterized statements, member serialization, guarded consumption and transaction rollback tested with real PostgreSQL. | Verified locally | Preserve lock order for additional writers. |
| Server Actions and Route Handlers | No new actions. authRoute verifies mutation origin and request marker, caps JSON and forces no-store. | Verified locally | Exclude routes from intermediary caching. |
| Redis | Versioned cache, durable invalidations, Lua limits and outage tests. | Partial | Verify network controls, TLS and ACLs on target infrastructure. |
| Secrets | Server-only configuration, random 32-byte bearer values, SHA-256 lookup and no QR or credentials in URLs. | Partial | Review infrastructure request capture and secret rotation. |
| Errors and data protection | Predefined errors, local camera processing, no raw pass in audit rows. Audit records include operator, outcome, time and resolved member when applicable. | Partial | Approve retention, logging redaction and physical scanner privacy. |

### Human review

Operations owns transport, backups, Redis isolation and scheduled cleanup. Security should verify proxy, tracing, analytics and log redaction and approve rate limits. The facility owner must approve retention and physical gate procedures. A person who copies a live bearer image could present it first. Operators should compare the approved name to authorized identification when required. Physical camera performance requires device testing.
