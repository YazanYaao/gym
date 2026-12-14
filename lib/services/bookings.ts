import "server-only";
import { and, count, eq, gt, gte, lte, sql } from "drizzle-orm";
import { z } from "zod";
import { authorize } from "@/lib/authorization/authorize";
import { db } from "@/lib/db/client";
import { bookings, gymClasses, memberships } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";

const bookingInput = z.strictObject({ classId: z.uuid() });
const adminInput = bookingInput.extend({ memberId: z.uuid() });

export async function bookClass(token: string | undefined, input: unknown) {
  const actor = await authorize(token, "bookings.create");
  const { classId, memberId } = actor.role === "ADMIN"
    ? adminInput.parse(input)
    : { ...bookingInput.parse(input), memberId: actor.id };

  return db.transaction(async tx => {
    // Serialize admissions for this class. Count in a new statement after the lock.
    const [gymClass] = await tx.select({
      capacity: gymClasses.capacity,
      day: sql<string>`(${gymClasses.startTime} AT TIME ZONE 'Asia/Riyadh')::date::text`,
    }).from(gymClasses).where(and(
      eq(gymClasses.id, classId), gt(gymClasses.startTime, sql`clock_timestamp()`),
    )).for("update");
    if (!gymClass) throw new AppError("UNAVAILABLE");

    const [membership] = await tx.select({ id: memberships.id }).from(memberships)
      .where(and(
        eq(memberships.memberId, memberId), eq(memberships.status, "ACTIVE"),
        lte(memberships.startDate, gymClass.day), gte(memberships.endDate, gymClass.day),
      )).limit(1).for("share");
    if (!membership) throw new AppError("MEMBERSHIP_REQUIRED");

    const [{ occupied }] = await tx.select({ occupied: count() }).from(bookings)
      .where(and(eq(bookings.classId, classId), eq(bookings.status, "CONFIRMED")));
    if (occupied >= gymClass.capacity) throw new AppError("UNAVAILABLE");

    const [booking] = await tx.insert(bookings).values({ memberId, classId })
      .onConflictDoNothing().returning();
    if (!booking) throw new AppError("UNAVAILABLE");
    return booking;
  });
}

export async function cancelBooking(token: string | undefined, input: unknown) {
  const actor = await authorize(token, "bookings.cancel");
  const bookingId = z.uuid().parse(input);
  const [cancelled] = await db.update(bookings).set({ status: "CANCELLED" })
    .where(and(
      eq(bookings.id, bookingId), eq(bookings.status, "CONFIRMED"),
      actor.role === "ADMIN" ? undefined : eq(bookings.memberId, actor.id),
    )).returning();
  if (!cancelled) throw new AppError("NOT_FOUND");
  return cancelled;
}
