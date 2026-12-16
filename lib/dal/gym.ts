import "server-only";
import { and, asc, desc, eq, gt, sql } from "drizzle-orm";
import { z } from "zod";
import { authorize } from "@/lib/authorization/authorize";
import { db } from "@/lib/db/client";
import { bookings, gymClasses, memberships, users } from "@/lib/db/schema";

export async function listMemberships(token?: string) {
  const actor = await authorize(token, "memberships.read");
  return db.select().from(memberships)
    .where(actor.role === "ADMIN" ? undefined : eq(memberships.memberId, actor.id))
    .orderBy(desc(memberships.endDate));
}

export async function listBookings(token?: string) {
  const actor = await authorize(token, "bookings.read");
  return db.select().from(bookings)
    .where(actor.role === "ADMIN" ? undefined : eq(bookings.memberId, actor.id))
    .orderBy(desc(bookings.createdAt));
}

export async function listClasses(token?: string) {
  const actor = await authorize(token, "classes.read");
  const classes = db.select().from(gymClasses);
  if (actor.role === "TRAINER") {
    classes.where(eq(gymClasses.trainerId, actor.id));
  } else if (actor.role === "MEMBER") {
    classes.where(and(
      eq(gymClasses.cancelled, false), gt(gymClasses.startTime, sql`now()`),
      sql`${gymClasses.capacity} > (
        SELECT count(*) FROM ${bookings}
        WHERE ${bookings.classId} = ${gymClasses.id} AND ${bookings.status} = 'CONFIRMED'
      )`,
    ));
  }
  return classes.orderBy(asc(gymClasses.startTime));
}

export async function listParticipants(token: string | undefined, input: unknown) {
  const actor = await authorize(token, "participants.read");
  const classId = z.uuid().parse(input);
  return db.select({ fullName: users.fullName })
    .from(bookings)
    .innerJoin(gymClasses, eq(gymClasses.id, bookings.classId))
    .innerJoin(users, eq(users.id, bookings.memberId))
    .where(and(
      eq(bookings.classId, classId), eq(bookings.status, "CONFIRMED"),
      actor.role === "ADMIN" ? undefined : eq(gymClasses.trainerId, actor.id),
    )).orderBy(asc(users.fullName));
}
