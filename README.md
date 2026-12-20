# Gym Management System

A full-stack web app for running a gym from the class schedule to the front desk. Members reserve seats and renew access, trainers see who is coming, and reception staff check people in with a rotating QR pass.

![Next.js 16](https://img.shields.io/badge/Next.js-16-171717?logo=nextdotjs)
![React 19](https://img.shields.io/badge/React-19-172B38?logo=react)
![TypeScript strict](https://img.shields.io/badge/TypeScript-strict-3178C6?logo=typescript&logoColor=white)
![PostgreSQL 17](https://img.shields.io/badge/PostgreSQL-17-336791?logo=postgresql&logoColor=white)
![Redis 7](https://img.shields.io/badge/Redis-7-B92B27?logo=redis&logoColor=white)
![Stripe test mode](https://img.shields.io/badge/Stripe-test_mode-635BFF?logo=stripe&logoColor=white)
![Vitest](https://img.shields.io/badge/Vitest-70_passing-087553?logo=vitest&logoColor=white)

[Portals](#product-tour) · [Architecture](#system-architecture) · [Engineering decisions](#engineering-challenges-and-solutions) · [Test evidence](#verification) · [Run locally](#local-installation)

**Demo video** — Recording pending · **Live demo** — Public deployment pending · [Local demo guide](#phase-4-local-demo)

## Engineering highlights

| Scenario | Verified result |
| --- | --- |
| 10 authenticated members compete for one seat | **1 confirmed booking**, 9 capacity conflicts, 0 seats remaining |
| 10 scans of one pass during a simulated Redis outage | **1 admission**, 9 rejected replays, 1 attendance record |
| A paid Stripe test event arrives again | **1 fulfillment** and exactly 30 days added, with the original expiration result preserved |

## Product tour

These screenshots show the local demo with synthetic data. Profile details and the QR pass are hidden for publication.

### Member · `/member`

Check remaining days and renewal terms, display a single-use pass, filter classes by date or trainer, and manage upcoming and past bookings. A member can cancel a confirmed seat before class starts.

![Member dashboard with membership progress, renewal action and a privacy-masked digital pass](docs/screenshots/member.png)

### Trainer · `/trainer`

Review today's assignments and upcoming classes, compare confirmed bookings against capacity, and search confirmed participant names. The database query limits each roster to the signed-in trainer's assignments.

![Trainer dashboard showing three assigned classes, occupancy bars and participant controls](docs/screenshots/trainer.png)

### Reception · `/admin`

Search and sort a paginated member directory, filter by membership status, and see the latest visit. The camera scanner and manual pass entry share one protected endpoint. Staff can review admission results without leaving the directory.

![Reception dashboard with anonymized member records, status badges and an inactive gate scanner](docs/screenshots/admin.png)

## System architecture

Next.js App Router renders each portal with Server Components. React Client Components handle camera access, pass rotation, filters and confirmation dialogs. Server-rendered reads and Route Handlers share the data access layer and domain services.

```mermaid
flowchart LR
    Browser["Member · Trainer · Admin"] --> Pages["Next.js server pages"]
    Browser -->|Interactive requests| API["Route Handlers"]
    Pages --> Access["Session and role checks"]
    API --> Access
    Access --> Services["Data access and domain services"]
    Services -->|Drizzle ORM| DB[("PostgreSQL")]
    Services --> Cache[("Redis")]
    Services -->|Create or resume| Stripe["Stripe Checkout · test mode"]
    Stripe -->|Signed event| Hook["Webhook verifier"]
    Hook --> Renewal["Renewal transaction"]
    Renewal --> DB
    Renewal -->|Evict after commit| Cache
```

| Layer | Technology and responsibility |
| --- | --- |
| Interface | Next.js, React, strict TypeScript and Tailwind CSS with shared [design tokens and components](docs/design-system.md) |
| API | Node.js Route Handlers, Zod validation, server-side authorization and Argon2id password hashing |
| Data | PostgreSQL with Drizzle ORM and SQL migrations. Redis for sessions, rate limits and versioned eligibility data |
| Entry and billing | qrcode.react, ZXing browser decoding and the official Stripe SDK |
| Delivery | pnpm, Docker Compose, Vitest, Testing Library and GitHub Actions |

### Database relationships

The diagram focuses on business records. The [Drizzle schema](lib/db/schema.ts) also defines durable sessions, rate-limit windows, booking receipts, cache invalidations and gate audit events.

```mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : owns
    USERS ||--o{ GYM_CLASSES : teaches
    USERS ||--o{ BOOKINGS : reserves
    GYM_CLASSES ||--o{ BOOKINGS : contains
    USERS ||--o{ QR_TOKENS : receives
    USERS ||--o{ CHECK_INS : visits
    USERS ||--o{ CHECK_INS : authorizes
    MEMBERSHIPS ||--o{ CHECK_INS : covers
    USERS ||--o{ PAYMENTS : places
    MEMBERSHIPS ||--o{ PAYMENTS : renewal_target
    MEMBERSHIPS o|--o{ PAYMENTS : resulting_coverage
    USERS ||--o{ PAYMENT_REQUESTS : submits
    PAYMENTS ||--o{ PAYMENT_REQUESTS : groups
    PAYMENTS ||--o{ PAYMENT_EVENTS : records
```

A booking reserves a class seat. A check-in records physical entry to the gym. Keeping these histories separate lets a member enter without a reservation and preserves the difference between booking and attendance.

## Engineering challenges and solutions

### Preventing overbooking

Two requests can both see a free seat before either inserts a booking. The [booking service](lib/services/bookings.ts) serializes changes for each class while allowing unrelated classes to proceed independently.

1. Claim a request key scoped to the actor and operation. A matching retry can reuse the result for 24 hours. Reusing a key with different input returns a conflict.
2. Lock the class row with `SELECT … FOR UPDATE` and check membership coverage on the class date in Riyadh.
3. Count confirmed bookings in a fresh statement under `READ COMMITTED`. A waiting request now sees the previous transaction's committed seat.
4. Save the outcome and receipt together. A partial unique index prevents a second confirmed seat for the same member and class. Cancellation uses the same class lock.

### Keeping the gate safe during Redis outages

The [gate service](lib/services/gate.ts) issues an opaque pass with a default lifetime of 60 seconds. PostgreSQL stores its SHA-256 digest. Refreshing a pass revokes its predecessor.

On a scan, the server rechecks the operator's session, locks the member and pass, then checks expiration, membership coverage and the five-minute entry cooldown. A successful transaction consumes the pass, writes attendance and records the audit outcome together.

Redis accelerates membership summaries. **PostgreSQL makes the admission decision.** Existing gate sessions and rate-limit windows have durable database records, so a Redis failure cannot reset the scan budget or make a consumed pass valid again. New logins still require Redis. See the [cache and fallback implementation](lib/services/gate-cache.ts).

### Fulfilling a renewal exactly once

A checkout request can time out after Stripe accepts it. A webhook can also arrive more than once. The system handles those two failure modes separately.

```mermaid
sequenceDiagram
    participant M as Member
    participant A as Application
    participant D as PostgreSQL
    participant S as Stripe test mode
    M->>A: Confirm server quote with request key
    A->>D: Lock member and create or reuse order
    D-->>A: Commit order
    A->>S: Create or retrieve Checkout Session
    S-->>A: Hosted Checkout URL
    A-->>M: Redirect to Checkout
    M->>S: Complete payment
    S->>A: Signed Checkout event
    A->>A: Verify signature, mode, references and totals
    A->>D: Lock order and claim event in one transaction
    alt First eligible paid confirmation
        D->>D: Extend coverage and record fulfillment
        D-->>A: Commit audit and cache invalidation
        A->>A: Attempt Redis eviction
    else Duplicate event or fulfilled order
        D-->>A: Preserve original fulfillment
    end
    A-->>S: Acknowledge committed result
    M->>A: Read confirmed membership status
```

- **Before payment** — The [checkout service](lib/services/checkout.ts) maps competing request keys to one pending order per member. Stripe Session creation uses a stable order-derived key. External calls run outside database transactions.
- **After payment** — The [webhook handler](app/api/webhooks/stripe/route.ts) verifies the raw body. The [fulfillment service](lib/services/fulfill.ts) deduplicates event IDs and guards the order itself against a second extension from a different event. A browser redirect cannot grant access.
- **Calendar rules** — Active coverage extends from the existing end date. Expired coverage creates a new period beginning on the current Riyadh date. A 30-day period ends 29 days after its start because both dates count. Suspended, cancelled and conflicting plans are blocked.

## Security

- Server-side sessions use HttpOnly, SameSite=Lax cookies, the Secure flag in production, a 30-minute idle timeout and an eight-hour absolute limit. Account changes invalidate older sessions.
- [Permissions](lib/authorization/policy.ts) and database ownership checks restrict member payments, bookings and trainer rosters. Registration creates member accounts only.
- Browser mutations require the trusted origin, a request marker and validated JSON. The Stripe endpoint authenticates independently with a webhook signature.
- Hosted Checkout keeps card entry on Stripe. The application stores payment references and outcomes. QR camera frames are decoded in the browser.

The [security review](docs/security.md) distinguishes verified local controls from deployment checks and operational responsibilities.

## Verification

**70 tests passed across 8 files** in the latest local Vitest run. Integration tests use isolated PostgreSQL and Redis services. A deterministic Stripe double exercises provider failures without making charges.

| Evidence | What the test checks |
| --- | --- |
| [Class bookings](__tests__/integration/bookings.test.ts) | Ten concurrent requests against one remaining seat return one HTTP 201 and nine HTTP 409 `FULL` responses. |
| [Gate entry](__tests__/integration/gate.test.ts) | With Redis available and with injected failure, ten scans produce one approval, nine `USED_QR` responses and one consumed pass. |
| [Payments](__tests__/integration/payments.test.ts) | Same-key and competing-key requests converge on one order. Concurrent webhook deliveries, lost provider replies and database rollback are covered. |
| [Portal interactions](__tests__/portals.test.tsx) | Role destinations, explicit pass copying and manual scan submission are checked. |

**Separate Stripe test-mode verification.** A hosted SAR 150 payment extended one active membership from January 6 to February 5, 2027. The original event was retrieved from Stripe and sent directly to the local webhook with a fresh test signature. The handler returned HTTP 200. The charge count, fulfillment timestamp and membership dates stayed unchanged. This verified application replay handling. Stripe-managed redelivery remains untested.

[Pull request CI](.github/workflows/ci.yml) checks migrations, runs `pnpm verify` and builds the application. The [development handoff](docs/handoff.md) records browser checks at 320, 390, 768 and 1440 pixels.

## Local installation

Use **Node.js 26**, **pnpm 12.29.0** and **Docker Compose**. Run commands from the repository root. The examples use PowerShell.

### 1. Install dependencies

```powershell
pnpm install --frozen-lockfile
```

### 2. Configure the environment

Create a private `.env` only if one does not already exist. Replace the angle-bracket placeholders locally. Use the PostgreSQL user defined in `compose.yaml` and the same randomly generated hexadecimal password in both settings. Keep the existing password when reusing a database volume.

```dotenv
POSTGRES_PASSWORD=<local-password>
DATABASE_URL=postgresql://<local-user>:<local-password>@127.0.0.1:5432/gym_dev
REDIS_URL=redis://127.0.0.1:6379
REDIS_NAMESPACE=gym-dev
APP_ORIGIN=http://localhost:3001
TRUST_PROXY=false
QR_TTL_SECONDS=60
CHECK_IN_COOLDOWN_SECONDS=300
MEMBERSHIP_CACHE_SECONDS=300
RENEWAL_AMOUNT=15000
RENEWAL_DAYS=30

# Optional. Omit both until Stripe test mode is configured.
# STRIPE_SECRET_KEY=<stripe-test-secret>
# STRIPE_WEBHOOK_SECRET=<listener-signing-secret>
```

Keep secrets server-side and outside Git. Leave optional Stripe variables **unset** when unused. Empty strings fail startup validation. See the [configuration schema](lib/validation/config.ts) for limits and defaults.

### 3. Start the development stack

```powershell
docker compose up -d --no-recreate --wait
pnpm db:migrate
pnpm dev
```

Open [localhost:3001](http://localhost:3001). Registration creates a member without coverage. To explore all three roles, use the isolated demo below.

| Environment | PostgreSQL | Redis | Storage |
| --- | --- | --- | --- |
| Development | `gym_dev` on 5432 | 6379 | Named volumes |
| Automated tests | `gym_test` on 5433 | 6380 | Temporary |
| Local demo | `gym_demo` on 5433 | 6380, separate namespace | Temporary |

### 4. Run the checks

```powershell
pnpm test:services
pnpm verify
pnpm build
pnpm exec drizzle-kit check
```

`pnpm verify` runs lint, strict type checking and the test suite in sequence. Use `pnpm test` to rerun just Vitest. Stop the development server before building on memory-constrained machines.

## Phase 4 local demo

Use a separate PowerShell window and free port 3001 first. Start the disposable services and create the demo database **only on first setup**. Skip the `createdb` line if `gym_demo` already exists.

```powershell
pnpm test:services
docker compose -f compose.test.yaml exec -T postgres sh -c 'createdb -U "$POSTGRES_USER" gym_demo'
```

The seed checks for the exact isolated database target. Read the disposable connection settings into the current shell without printing them.

```powershell
$demo = (docker compose -f compose.test.yaml config --format json | ConvertFrom-Json).services.postgres.environment
$env:DATABASE_URL = "postgresql://$($demo.POSTGRES_USER):$($demo.POSTGRES_PASSWORD)@127.0.0.1:5433/gym_demo"
$env:REDIS_URL = "redis://127.0.0.1:6380"
$env:REDIS_NAMESPACE = "gym-phase4"
$env:APP_ORIGIN = "http://localhost:3001"
pnpm db:migrate
pnpm db:seed
pnpm dev --hostname 127.0.0.1
```

The seed generates demo passwords and reports the private credentials file location outside the repository. Keep that file for repeat runs against the same demo. Never publish it. Stopping the disposable containers discards their temporary data.

**Try a three-role walkthrough** in separate browser profiles at [the login page](http://localhost:3001/login).

1. As a member, reserve an available class.
2. As the assigned trainer, open **Participants** and confirm the reservation.
3. As the member, open **Overview** for a fresh pass. As an administrator, scan it at reception and check recent visits. Presenting the same pass again should leave one visit.

### Test Checkout

Use a Stripe test account and the Stripe CLI. In a separate terminal, sign in and forward Checkout events to the local handler.

```powershell
stripe login
stripe listen --events checkout.session.completed,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed,checkout.session.expired --forward-to http://localhost:3001/api/webhooks/stripe
```

Set both Stripe variables privately using the test account's secret key and the current listener's signing secret. Restart the app with the same demo settings and leave the listener running. Choose **Renew membership** and check the default quote of **SAR 150 for 30 days** before using [Stripe's test payment instructions](https://docs.stripe.com/testing). Confirm the new expiration in the member portal after the signed event arrives.

## Known limitations and next steps

| Current boundary | Next improvement |
| --- | --- |
| Stripe supports one-time test payments. An uncertain payment can require manual review. | Verify provider-managed redelivery against a registered test destination and document reconciliation procedures. |
| Browser checks used simulated camera input. A copied, unexpired pass can be presented first. | Test physical cameras under varied lighting and define staff identity checks. |
| Existing gate sessions tolerate Redis outages. Sign-in and ordinary booking operations still depend on Redis. | Exercise sustained outages and monitor recovery and pending cache evictions. |
| Privileged accounts come from isolated fixtures. | Add audited staff provisioning, account recovery and multifactor authentication. |

[Database transactions](docs/database.md) · [Security review](docs/security.md) · [Design system](docs/design-system.md) · [Development handoff](docs/handoff.md)
