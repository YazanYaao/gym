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
