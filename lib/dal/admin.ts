import "server-only";
import { and, count, eq } from "drizzle-orm";
import { z } from "zod";
import { authorize } from "@/lib/authorization/authorize";
import { db } from "@/lib/db/client";
import { bookings, gymClasses, memberships, membershipStatus, role, users } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { invalidateMember, reconcile, type Tx } from "@/lib/services/gate-cache";

async function mutate<T>(memberId: string, write: (tx: Tx) => Promise<T>) {
  const value = await db.transaction(async (tx) => {
    await invalidateMember(tx, memberId);
    return write(tx);
  });
  await reconcile(memberId).catch(() => console.warn("Membership eviction queued"));
  return value;
}


const accountChange = z.strictObject({
  id: z.uuid(),
  role: z.enum(role.enumValues),
  isActive: z.boolean(),
});

export async function updateAccountAccess(token: string | undefined, input: unknown) {
  const actor = await authorize(token, "users.manage");
  const { id, ...fields } = accountChange.parse(input);
  if (id === actor.id) throw new AppError("FORBIDDEN");
  const [user] = await mutate(id, (tx) =>
    tx
      .update(users)
      .set(fields)
      .where(eq(users.id, id))
      .returning({ id: users.id, role: users.role, isActive: users.isActive }),
  );
  if (!user) throw new AppError("NOT_FOUND");
  return user;
}

const membershipInput = z
  .strictObject({
    memberId: z.uuid(),
    planName: z.string().trim().min(1).max(120),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
  })
  .refine((m) => m.startDate <= m.endDate);

export async function createMembership(token: string | undefined, input: unknown) {
  await authorize(token, "memberships.manage");
  const data = membershipInput.parse(input);
  const [created] = await mutate(data.memberId, (tx) =>
    tx.insert(memberships).values(data).returning(),
  );
  return created;
}

export async function changeMembershipStatus(token: string | undefined, input: unknown) {
  await authorize(token, "memberships.manage");
  const { id, status } = z
    .strictObject({
      id: z.uuid(),
      status: z.enum(membershipStatus.enumValues),
    })
    .parse(input);
  return modifyMembership(id, { status });
}

export async function changeMembershipDates(token: string | undefined, input: unknown) {
  await authorize(token, "memberships.manage");
  const { id, ...dates } = z
    .strictObject({
      id: z.uuid(),
      startDate: z.iso.date(),
      endDate: z.iso.date(),
      reactivate: z.boolean().default(false),
    })
    .refine((v) => v.startDate <= v.endDate)
    .parse(input);
  return modifyMembership(id, {
    startDate: dates.startDate,
    endDate: dates.endDate,
    ...(dates.reactivate ? { status: "ACTIVE" as const } : {}),
  });
}

async function modifyMembership(
  id: string,
  fields: Partial<Pick<typeof memberships.$inferInsert, "startDate" | "endDate" | "status">>,
) {
  const [row] = await db
    .select({ memberId: memberships.memberId })
    .from(memberships)
    .where(eq(memberships.id, id));
  if (!row) throw new AppError("NOT_FOUND");
  const [updated] = await mutate(row.memberId, (tx) =>
    tx
      .update(memberships)
      .set(fields)
      .where(and(eq(memberships.id, id), eq(memberships.memberId, row.memberId)))
      .returning(),
  );
  if (!updated) throw new AppError("NOT_FOUND");
  return updated;
}

const classInput = z
  .strictObject({
    id: z.uuid().optional(),
    trainerId: z.uuid(),
    name: z.string().trim().min(1).max(120),
    description: z.string().trim().max(2000).nullable(),
    capacity: z.int().positive().max(2147483647),
    startTime: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
    endTime: z.iso.datetime({ offset: true }).transform((v) => new Date(v)),
  })
  .refine((c) => c.endTime > c.startTime);

export async function saveClass(token: string | undefined, input: unknown) {
  await authorize(token, "classes.manage");
  const { id, ...fields } = classInput.parse(input);
  if (!id) {
    const [created] = await db.insert(gymClasses).values(fields).returning();
    return created;
  }
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(gymClasses)
      .where(eq(gymClasses.id, id))
      .for("update");
    if (!existing) throw new AppError("NOT_FOUND");
    const [{ occupied }] = await tx
      .select({ occupied: count() })
      .from(bookings)
      .where(and(eq(bookings.classId, id), eq(bookings.status, "CONFIRMED")));
    if (
      occupied > fields.capacity ||
      (occupied > 0 && existing.startTime.getTime() !== fields.startTime.getTime())
    ) {
      throw new AppError("UNAVAILABLE");
    }
    const [updated] = await tx
      .update(gymClasses)
      .set(fields)
      .where(eq(gymClasses.id, id))
      .returning();
    return updated;
  });
}
