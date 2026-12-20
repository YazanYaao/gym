import "server-only";
import { and, asc, desc, eq, gt, lt, not, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { z } from "zod";
import { authorize } from "@/lib/authorization/authorize";
import { db } from "@/lib/db/client";
import { bookings as b, gymClasses as c, memberships as m, users } from "@/lib/db/schema";

export const dayInput = z.strictObject({
  day: z.iso
    .date()
    .min(10)
    .regex(/^[1-9]/),
});
export const historyInput = z.strictObject({
  view: z.enum(["upcoming", "history"]).default("upcoming"),
  page: z
    .string()
    .regex(/^[1-9]\d{0,5}$/)
    .default("1"),
});

const details = {
  classId: c.id,
  name: c.name,
  description: c.description,
  trainer: users.fullName,
  started: sql<boolean>`${c.startTime} <= now()`,
  start: c.startTime,
  end: c.endTime,
  cancelled: c.cancelled,
};

const occupied = sql<number>`(select count(*)::int from ${b}
    where ${b.classId} = ${c.id} and ${b.status} = 'CONFIRMED')`;
export async function trainerOverview(token: string | undefined, input: unknown) {
  const actor = await authorize(token, "trainer.read");
  const { q, view } = z
    .strictObject({
      q: z.string().trim().max(100).default(""),
      view: z.enum(["all", "today", "upcoming"]).default("all"),
    })
    .parse(input);
  const today = sql`(now() at time zone 'Asia/Riyadh')::date`;
  const day = sql`(${c.startTime} at time zone 'Asia/Riyadh')::date`;
  return db
    .select({
      ...details,
      capacity: c.capacity,
      occupied,
      booked: sql<boolean>`false`,
      day: sql<string>`${day}::text`,
    })
    .from(c)
    .innerJoin(users, eq(users.id, c.trainerId))
    .where(
      and(
        eq(c.trainerId, actor.id),
        eq(c.cancelled, false),
        sql`strpos(lower(${c.name}),lower(${q}))>0`,
        view === "today"
          ? sql`${day}=${today}`
          : view === "upcoming"
            ? sql`${day}>${today}`
            : sql`${day}>=${today}`,
      ),
    )
    .orderBy(c.startTime, c.id);
}
export async function schedule(token: string | undefined, input: unknown) {
  const actor = await authorize(token, "classes.read");
  const { day } = dayInput.parse(input);

  return db
    .select({
      ...details,
      capacity: c.capacity,
      occupied,
      booked:
        actor.role === "MEMBER"
          ? sql<boolean>`exists(select 1 from ${b}
      where ${b.classId} = ${c.id} and ${b.memberId} = ${actor.id} and ${b.status} = 'CONFIRMED')`
          : sql<boolean>`false`,
    })
    .from(c)
    .innerJoin(users, eq(users.id, c.trainerId))
    .where(
      and(
        sql`${c.startTime} >= (${day}::date::timestamp at time zone 'Asia/Riyadh')
        and ${c.startTime} < ((${day}::date + 1)::timestamp at time zone 'Asia/Riyadh')`,
        actor.role === "TRAINER" ? eq(c.trainerId, actor.id) : undefined,
        actor.role === "MEMBER"
          ? and(eq(c.cancelled, false), gt(c.startTime, sql`now()`), lt(occupied, c.capacity))
          : undefined,
      ),
    )
    .orderBy(asc(c.startTime), asc(c.id));
}

export async function history(token: string | undefined, input: unknown) {
  const actor = await authorize(token, "bookings.read");
  const { view, page } = historyInput.parse(input);
  const member = alias(users, "member");
  const upcoming = and(
    eq(b.status, "CONFIRMED"),
    eq(c.cancelled, false),
    gt(c.startTime, sql`now()`),
  )!;
  const rows = await db
    .select({
      ...details,
      id: b.id,
      status: b.status,
      member: actor.role === "ADMIN" ? member.fullName : sql<null>`null`,
    })
    .from(b)
    .innerJoin(c, eq(c.id, b.classId))
    .innerJoin(users, eq(users.id, c.trainerId))
    .innerJoin(member, eq(member.id, b.memberId))
    .where(
      and(
        actor.role === "ADMIN" ? undefined : eq(b.memberId, actor.id),
        view === "history" ? not(upcoming) : upcoming,
      ),
    )
    .orderBy(view === "history" ? desc(c.startTime) : asc(c.startTime), desc(b.id))
    .limit(26)
    .offset((Number(page) - 1) * 25);
  return { items: rows.slice(0, 25), more: rows.length > 25 };
}

export type SessionClass = Awaited<ReturnType<typeof schedule>>[number];
export type Reservation = Awaited<ReturnType<typeof history>>["items"][number];

export async function bookingMembers(token: string | undefined, input: unknown) {
  await authorize(token, "memberships.manage");
  const { classId } = z.strictObject({ classId: z.uuid() }).parse(input);
  return db
    .select({ id: users.id, name: users.fullName })
    .from(users)
    .innerJoin(c, eq(c.id, classId))
    .where(
      and(
        eq(users.role, "MEMBER"),
        eq(users.isActive, true),
        eq(c.cancelled, false),
        gt(c.startTime, sql`now()`),
        sql`exists(select 1 from ${m} where ${m.memberId}=${users.id} and ${m.status}='ACTIVE'
        and (${c.startTime} at time zone 'Asia/Riyadh')::date between ${m.startDate} and ${m.endDate})`,
        sql`not exists(select 1 from ${b} where ${b.memberId}=${users.id} and ${b.classId}=${c.id}
        and ${b.status}='CONFIRMED')`,
      ),
    )
    .orderBy(asc(users.fullName), asc(users.id));
}
