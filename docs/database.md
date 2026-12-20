# Phase 1 database

PostgreSQL 17 owns the accounts and gym records. Redis 7 holds temporary session and rate-limit state only. The Drizzle schema and relations are in `lib/db/schema.ts`.

```mermaid
erDiagram
    USERS ||--o{ MEMBERSHIPS : owns
    USERS ||--o{ GYM_CLASSES : teaches
    USERS ||--o{ BOOKINGS : makes
    GYM_CLASSES ||--o{ BOOKINGS : receives
```

All four tables use generated UUID primary keys, creation timestamps, and trigger-maintained update timestamps. Foreign keys use `ON DELETE RESTRICT`. Deactivate users and cancel bookings to preserve history. An account can hold one role at a time. PostgreSQL verifies that new trainer and member assignments reference active users in the appropriate role. Changing a role keeps historical references. Review future assignments before reassigning roles or deactivating users.

| Table | Invariants and access paths |
| --- | --- |
| `users` | Lowercase, trimmed, unique email. Role defaults to MEMBER. Changes to role, activation, email or password advance `auth_version` to invalidate all old sessions. |
| `memberships` | Inclusive calendar dates. End cannot precede start. ACTIVE, SUSPENDED, CANCELLED or EXPIRED. The member/status/end date index supports eligibility checks. |
| `gym_classes` | Positive capacity and strictly ordered timezone-aware instants. Indexes support trainer schedules and upcoming classes. |
| `bookings` | CONFIRMED or CANCELLED. A partial unique B-tree permits one confirmed booking per member/class pair and retains cancellations. Separate indexes support member history and participant counts. |

## Admission rules

Booking checks an ACTIVE membership covering the class start date in Asia/Riyadh. Dates are enforced even when the stored status has not changed to EXPIRED. A class must be in the future and have capacity. The booking transaction locks the class, checks membership under a shared lock, then counts confirmed seats in a separate statement at PostgreSQL's default READ COMMITTED isolation level. A unique index also rejects duplicate confirmations. Cancelled seats can be rebooked.

All writers must use the booking service for capacity and eligibility. The administrative class update takes the same lock and refuses to reduce capacity below confirmed seats or change the start time with confirmed attendees. There is no background job to expire memberships, reschedule classes or cancel existing bookings after membership changes.

## Migrations

1. Set `DATABASE_URL` for the intended database. Check the target and back up any existing data using the deployment operator's normal process.
2. Run `pnpm db:generate --name=change_name` for a schema change. Use a custom migration for triggers. Review the SQL and include the migration and metadata in the feature change.
3. Run `pnpm test:services` and `pnpm test`. The integration suite applies the checked-in migrations to `gym_test` and checks repeat application.
4. Apply reviewed pending SQL with `pnpm db:migrate`. The initial migrations are `0000_core_schema` (types, tables, constraints, indexes) and `0001_account_and_record_guards` (timestamp, account version and assignment triggers).
5. Check the Drizzle migration journal and application connectivity. Stop on any unexpected object conflict. Do not reset, drop, or push a schema over existing data. Correct problems with a reviewed forward migration.

Application startup does not apply migrations. Use a dedicated migration role in production. Grant the runtime account only the required table privileges.

## Phase 2 transactions

Migration `0002_booking_requests` adds gym_classes.cancelled defaulting to false and booking_requests with an actor foreign key, a composite primary key and an expiry index. Existing assignments, triggers, confirmed-seat uniqueness and times are preserved. Apply with the migration procedure above. A cancelled class is closed to mutations and appears in history. This phase does not expose a class cancellation operation or alter attendance records automatically.

### Lock order and capacity

In lib/services/bookings.ts, both operations authenticate and validate before entering a READ COMMITTED Drizzle transaction. Share-lock the active actor, claim the request key, then lock a single class FOR UPDATE. Cancellation first reads the authorized booking to locate the class without locking the booking. After the class lock it checks cancellation and the database clock, then updates only the same owned, still-confirmed booking for that class. A second distinct cancellation cannot match. Cancellation is allowed until start, even after membership lapse.

Creation checks the locked class, share-locks the active member and a qualifying ACTIVE membership for the inclusive Riyadh date, then counts confirmed bookings and tests for an existing confirmation in a separate statement. Check the database clock again after waits. The next writer cannot acquire this class lock until commit or rollback. Its new statement snapshot therefore sees seats committed by the previous holder. Class edits in lib/dal/admin.ts also lock the class before counting. The unique partial index backs up the duplicate check. Each confirmed row represents one seat. There is no counter to release twice. All admission writers must use this protocol, including imports. Direct SQL inserts can bypass capacity checks.

### Retry contract

Use a fresh random UUID in Idempotency-Key per logical POST. Reuse it with the same payload after network uncertainty, 429 after backoff or 503. The client retains it in the open confirmation dialog, including on a lost reply. Changing the selected member or starting another operation creates a new request. After closing or reloading, check history before starting over.

The primary key is (actor_id, operation, key). SHA-256 covers a fixed-order JSON object of normalized UUIDs, including the resolved member ID on creation. INSERT ON CONFLICT waits for an uncommitted competing claim. After rollback a waiter can insert. After commit it locks the prior row, rejects a changed fingerprint with 409, or returns the original booking ID and status derived from operation, or the stored business error. This includes full, unavailable, not found and membership failures. A later cancellation does not change a creation receipt. Current session and role are required on every attempt and successful receipts require current booking access. Bad inputs, denied route permissions and rate limits occur before the claim. Unexpected exceptions roll back the mutation and key together. An uncertain commit is safe to retry with the same key.

Keys expire after 24 hours by PostgreSQL time. Expired keys are reclaimed under lock. Operations should schedule this bounded cleanup hourly and repeat until a batch deletes fewer than 1000 rows. The expiry index supports the scan. A cleanup racing an expired-key lookup may produce a retryable 503. No scheduler is installed by the web server.

```sql
DELETE FROM booking_requests
WHERE (actor_id, operation, key) IN (
  SELECT actor_id, operation, key FROM booking_requests
  WHERE expires_at <= now() ORDER BY expires_at
  LIMIT 1000 FOR UPDATE SKIP LOCKED
);
```


## Phase 3 gate transactions

Migration `0003_qr_gate` adds a user eligibility version and six tables. Gate attendance is independent of bookings. `check_ins` retains the operator, member, selected membership and millisecond-precision entry instant. Restricted foreign keys preserve history. Recent and per-member B-tree indexes support descending (checked_in_at, id) cursors. The QR digest constraint provides indexed lookup. A partial unique index permits at most one unconsumed, unrevoked pass per member, including recently expired passes until replacement or cleanup.

Gate writes use READ COMMITTED. A scan rechecks the admin and session under shared locks, resolves the digest owner, locks the member FOR UPDATE, re-reads the matching token FOR UPDATE, then locks memberships in ID order FOR SHARE. Date checks use the database clock in Asia/Riyadh. Any ACTIVE record covering today inclusively qualifies, preferring the latest end date and then lowest ID. SUSPENDED means frozen. Under the member lock, a fresh statement checks the cooldown, then conditional consumption, attendance and the approval audit commit together. Only an approval consumes a token. A rejected pass cannot bypass eligibility or cooldown on retry. Lost responses require checking recent history before rescanning.

Issue and membership writes take the member lock before changing pass or membership state. Use the admin DAL for all membership/account writes, including changeMembershipDates with explicit reactivate for renewal. Each mutation advances eligibility_version and queues the prior version in cache_invalidations transactionally. After commit the DAL evicts old keys. Before cache reads, reconcile drains up to 64 queued keys, bypassing cache on failure or backlog. A late fill of an old version cannot affect a subsequent lookup. Redis stores only dates and statuses at `<namespace>:<environment>:eligibility:<member UUID>:<version>` for five minutes. The cache serves pass history metadata only. Issuance and scanning always query PostgreSQL.

Operations should run these bounded cleanup statements periodically, repeating until caught up. Retain attendance and gate_audit_events under the facility's approved records policy.

```sql
DELETE FROM qr_tokens WHERE id IN (SELECT id FROM qr_tokens WHERE expires_at < now() - interval '24 hours' LIMIT 1000);
DELETE FROM auth_sessions WHERE digest IN (SELECT digest FROM auth_sessions WHERE idle_until <= now() LIMIT 1000);
DELETE FROM rate_limit_windows WHERE key IN (SELECT key FROM rate_limit_windows WHERE expires_at <= now() LIMIT 1000);
```

## Phase 4 renewals

Migration `0004_renewal_payments` adds the payment state enum, payments, payment_requests and payment_events. Apply to gym_test first, then the isolated gym_demo. Existing membership constraints remain intact. The payment history index begins with member_id. A partial unique index allows one creating, open, processing or review order per member. Unique session, intent and event references prevent reuse. Request keys are durable per member and map competing attempts to one order. Retain receipts with payment history.

Checkout locks the member, verifies the live session, resolves the key and pending order, then locks coverage in ID order. It checks the quote fingerprint against server-derived member, plan, dates, amount, duration and currency. The order stores terms and prior expiration. A 45-second creation claim expires after an interrupted call. Stripe calls run outside transactions with a stable order-derived key. Retry the same operation after uncertainty. A known session is retrieved. After 23 hours an unresolved creation attempt requires review. Do not clear an uncertain order to issue another charge.

Signed webhooks lock the member and order, validate references, claim the event and recheck coverage. Fulfillment conditionally updates an unfulfilled payment and records resulting membership ID and dates, event outcome, eligibility version and queued eviction atomically. Redis eviction follows commit. Failed writes roll back the event claim. Retry the signed event after recovery. Duplicate deliveries and stale failures cannot reverse fulfillment.

Current coverage extends by the purchased days. Expired coverage gets a new ACTIVE row from the Riyadh processing date through that date plus duration minus one. Preserve the old row. No new sale is offered for conflicting dates, missing coverage, suspension or cancellation. A paid order with a conflicting change is held for review. Compare Stripe test session and intent against stored references, member history and event outcomes before resolving it. No automatic refunds or staff overrides are included.
