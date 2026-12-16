import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { and, count, eq, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { authorize } from "@/lib/authorization/authorize";
import { limitBookingAttempts } from "@/lib/auth/rate-limit";
import type { CurrentUser } from "@/lib/auth/session";
import { db } from "@/lib/db/client";
import { bookingRequests as requests, bookings, gymClasses, memberships, users } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Operation = "create" | "cancel";
type Result = { id: string } | { failure: "NOT_FOUND" | "UNAVAILABLE" | "FULL" | "MEMBERSHIP_REQUIRED" };
const id = z.uuid().toLowerCase();
const bookingInput = z.strictObject({ classId: id });
const adminInput = bookingInput.extend({ memberId: id });

function accessible(actor: CurrentUser, bookingId: string) {
  return and(
    eq(bookings.id, bookingId),
    actor.role === "ADMIN" ? undefined : eq(bookings.memberId, actor.id),
  );
}

async function execute(
  actor: CurrentUser,
  operation: Operation,
  inputKey: unknown,
  payload: object,
  run: (tx: Tx) => Promise<Result>,
) {
  const key = id.parse(inputKey);
  await limitBookingAttempts(actor.id);
  const scope = { actorId: actor.id, operation, key };
  const fingerprint = createHash("sha256").update(JSON.stringify(payload)).digest("hex");
  const match = and(
    eq(requests.actorId, actor.id),
    eq(requests.operation, operation),
    eq(requests.key, key),
  );
  const result = await db.transaction(
    async (tx) => {
      const [active] = await tx
        .select({ id: users.id })
        .from(users)
        .where(and(eq(users.id, actor.id), eq(users.role, actor.role), eq(users.isActive, true)))
        .for("share");
      if (!active) throw new AppError("FORBIDDEN");

      // A competing insert waits for commit or rollback before resolving the unique key.
      const [claim] = await tx
        .insert(requests)
        .values({ ...scope, fingerprint })
        .onConflictDoNothing()
        .returning({ key: requests.key });
      if (!claim) {
        const [prior] = await tx.select().from(requests).where(match).for("update");
        if (!prior) throw new AppError("SERVICE_ERROR");
        const [expired] = await tx
          .update(requests)
          .set({
            fingerprint,
            bookingId: null,
            failure: null,
            expiresAt: sql`clock_timestamp() + interval '24 hours'`,
          })
          .where(and(match, lte(requests.expiresAt, sql`clock_timestamp()`)))
          .returning({ key: requests.key });
        if (!expired) {
          if (prior.fingerprint !== fingerprint) throw new AppError("KEY_CONFLICT");
          if (prior.failure)
            throw new AppError(
              z.enum(["NOT_FOUND", "UNAVAILABLE", "FULL", "MEMBERSHIP_REQUIRED"]).parse(prior.failure),
            );
          if (!prior.bookingId) throw new AppError("SERVICE_ERROR");
          const [owned] = await tx
            .select({ id: bookings.id })
            .from(bookings)
            .where(accessible(actor, prior.bookingId));
          if (!owned) throw new AppError("NOT_FOUND");
          return owned;
        }
      }
      const outcome = await run(tx);
      await tx
        .update(requests)
        .set("id" in outcome ? { bookingId: outcome.id } : outcome)
        .where(match);
      return outcome;
    },
    { isolationLevel: "read committed" },
  );
  // Commit deterministic rejections too. Unexpected exceptions roll back the entire claim.
  if ("failure" in result) throw new AppError(result.failure);
  return {
    id: result.id,
    status: operation === "create" ? ("CONFIRMED" as const) : ("CANCELLED" as const),
  };
}

async function lockClass(tx: Tx, classId: string) {
  const [row] = await tx
    .select({
      capacity: gymClasses.capacity,
      cancelled: gymClasses.cancelled,
      day: sql<string>`(${gymClasses.startTime} AT TIME ZONE 'Asia/Riyadh')::date::text`,
    })
    .from(gymClasses)
    .where(eq(gymClasses.id, classId))
    .for("update");
  return row;
}

async function upcoming(tx: Tx, classId: string) {
  const [row] = await tx
    .select({ open: sql<boolean>`${gymClasses.startTime} > clock_timestamp()` })
    .from(gymClasses)
    .where(eq(gymClasses.id, classId));
  return row.open;
}

export async function bookClass(token: string | undefined, input: unknown, key: unknown = randomUUID()) {
  const actor = await authorize(token, "bookings.create");
  const { classId, memberId } =
    actor.role === "ADMIN"
      ? adminInput.parse(input)
      : { ...bookingInput.parse(input), memberId: actor.id };

  return execute(actor, "create", key, { classId, memberId }, async (tx) => {
    const row = await lockClass(tx, classId);
    if (!row || row.cancelled || !(await upcoming(tx, classId))) return { failure: "UNAVAILABLE" };
    const [member] = await tx
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, memberId), eq(users.role, "MEMBER"), eq(users.isActive, true)))
      .for("share");
    if (!member) return { failure: "NOT_FOUND" };
    const [membership] = await tx
      .select({ id: memberships.id })
      .from(memberships)
      .where(
        and(
          eq(memberships.memberId, memberId),
          eq(memberships.status, "ACTIVE"),
          lte(memberships.startDate, row.day),
          gte(memberships.endDate, row.day),
        ),
      )
      .limit(1)
      .for("share");
    if (!membership) return { failure: "MEMBERSHIP_REQUIRED" };

    const [{ occupied, duplicate }] = await tx
      .select({
        occupied: count(),
        duplicate: sql<boolean>`bool_or(${bookings.memberId} = ${memberId})`,
      })
      .from(bookings)
      .where(and(eq(bookings.classId, classId), eq(bookings.status, "CONFIRMED")));
    if (duplicate || !(await upcoming(tx, classId))) return { failure: "UNAVAILABLE" };
    if (occupied >= row.capacity) return { failure: "FULL" };

    const [booking] = await tx
      .insert(bookings)
      .values({ memberId, classId })
      .onConflictDoNothing()
      .returning({ id: bookings.id });
    return booking ?? { failure: "UNAVAILABLE" };
  });
}

export async function cancelBooking(
  token: string | undefined,
  input: unknown,
  key: unknown = randomUUID(),
) {
  const actor = await authorize(token, "bookings.cancel");
  const bookingId = id.parse(input);
  return execute(actor, "cancel", key, { bookingId }, async (tx) => {
    const predicate = accessible(actor, bookingId);
    const [target] = await tx.select({ classId: bookings.classId }).from(bookings).where(predicate);
    if (!target) return { failure: "NOT_FOUND" };
    const row = await lockClass(tx, target.classId);
    if (!row || row.cancelled || !(await upcoming(tx, target.classId)))
      return { failure: "UNAVAILABLE" };
    const [cancelled] = await tx
      .update(bookings)
      .set({ status: "CANCELLED" })
      .where(and(predicate, eq(bookings.classId, target.classId), eq(bookings.status, "CONFIRMED")))
      .returning({ id: bookings.id });
    return cancelled ?? { failure: "UNAVAILABLE" };
  });
}
