import "server-only";
import { createHash } from "node:crypto";
import { and, desc, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { memberships, payments, users } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { eligibility, gateActor } from "./gate";
import type { Tx } from "./gate-cache";

export const configured = () => Boolean(env.STRIPE_SECRET_KEY && env.STRIPE_WEBHOOK_SECRET);
export const pending = ["CREATING", "OPEN", "PROCESSING", "REVIEW"] as const;
type Terms = { amount: number; renewalDays: number };
export async function coverage(
  memberId: string,
  tx?: Tx,
  terms: Terms = { amount: env.RENEWAL_AMOUNT, renewalDays: env.RENEWAL_DAYS },
) {
  const client = tx ?? db;
  const list = client
    .select()
    .from(memberships)
    .where(eq(memberships.memberId, memberId))
    .orderBy(memberships.id);
  const rows = await (tx ? list.for("update") : list);
  const {
    rows: [{ today }],
  } = await client.execute<{ today: string }>(
    sql`select (clock_timestamp() at time zone 'Asia/Riyadh')::date::text as today`,
  );
  const { code, membership: m } = eligibility(rows, today);
  const active = code === "ACTIVE";
  const base = active && m ? m.endDate : today;
  const end = new Date(Date.parse(base) + (terms.renewalDays - (active ? 0 : 1)) * 86400000)
    .toISOString()
    .slice(0, 10);
  const conflict =
    m &&
    rows.some(
      (r) =>
        r.id !== m.id &&
        r.status !== "CANCELLED" &&
        ((r.startDate <= end && r.endDate >= today) || (!active && r.endDate === m.endDate)),
    );
  const eligible = m && (active || (code === "EXPIRED" && m.endDate < today)) && !conflict;
  const fingerprint = m
    ? createHash("sha256")
        .update(
          JSON.stringify([
            memberId,
            m.id,
            m.planName,
            m.startDate,
            m.endDate,
            terms.amount,
            terms.renewalDays,
            "sar",
          ]),
        )
        .digest("hex")
    : null;
  return {
    today,
    code,
    m,
    conflict,
    quote:
      eligible && fingerprint
        ? { fingerprint, amount: terms.amount, days: terms.renewalDays, end }
        : null,
  };
}
export async function lockMember(tx: Tx, id: string) {
  const [user] = await tx
    .select({ role: users.role, active: users.isActive })
    .from(users)
    .where(eq(users.id, id))
    .for("update");
  return user?.active && user.role === "MEMBER";
}
export const paymentFields = {
  id: payments.id,
  status: payments.status,
  amount: payments.amount,
  days: payments.renewalDays,
  end: payments.newEnd,
};
export async function payment(token: string | undefined, id: string) {
  const actor = await gateActor(token, "payments.own");
  const [row] = await db
    .select(paymentFields)
    .from(payments)
    .where(and(eq(payments.memberId, actor.id), eq(payments.id, id)));
  if (!row) throw new AppError("NOT_FOUND");
  return row;
}
export async function overview(token?: string) {
  const actor = await gateActor(token, "payments.own");

  const [latest] = await db
    .select({ ...paymentFields, fingerprint: payments.fingerprint })
    .from(payments)
    .where(eq(payments.memberId, actor.id))
    .orderBy(desc(payments.createdAt))
    .limit(1);
  // Read coverage after the receipt so a confirmed renewal never renders the old dates.
  const { code, today, m, quote, conflict } = await coverage(actor.id);
  const remaining =
    m && code === "ACTIVE" ? 1 + (Date.parse(m.endDate) - Date.parse(today)) / 86400000 : 0;
  return {
    name: actor.fullName,
    code,
    remaining,
    plan: m
      ? {
          name: m.planName,
          start: m.startDate,
          end: m.endDate,
          total: 1 + (Date.parse(m.endDate) - Date.parse(m.startDate)) / 86400000,
        }
      : null,
    quote,
    conflict: !!conflict,
    configured: configured(),
    latest: latest ?? null,
  };
}
export type Overview = Awaited<ReturnType<typeof overview>>;
