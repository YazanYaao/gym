import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { payments as p, paymentEvents, memberships } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { invalidateMember, reconcile } from "./gate-cache";
import { coverage, lockMember } from "./renewal";

const session = z.object({
  id: z.string().startsWith("cs_test_"),
  object: z.literal("checkout.session"),
  mode: z.literal("payment"),
  livemode: z.literal(false),
  amount_total: z.number().int(),
  currency: z.string(),
  client_reference_id: z.uuid(),
  payment_status: z.enum(["paid", "unpaid", "no_payment_required"]),
  status: z.enum(["complete", "expired", "open"]),
  payment_intent: z.string().startsWith("pi_").nullable(),
  metadata: z.object({ orderId: z.uuid(), memberId: z.uuid(), membershipId: z.uuid() }),
});
const types = [
  "checkout.session.completed",
  "checkout.session.async_payment_succeeded",
  "checkout.session.async_payment_failed",
  "checkout.session.expired",
];
export async function fulfill(input: unknown) {
  const event = z
    .object({
      id: z.string().startsWith("evt_").max(255),
      livemode: z.literal(false),
      type: z.string(),
      data: z.object({ object: z.unknown() }),
    })
    .parse(input);
  if (!types.includes(event.type)) return;
  const s = session.parse(event.data.object);
  const { orderId, memberId, membershipId } = s.metadata;
  const changed = await db.transaction(async (tx) => {
    const active = await lockMember(tx, memberId);
    const [order] = await tx
      .select()
      .from(p)
      .where(and(eq(p.id, orderId), eq(p.memberId, memberId), eq(p.membershipId, membershipId)))
      .for("update");
    if (
      !order ||
      s.client_reference_id !== orderId ||
      s.amount_total !== order.amount ||
      s.currency !== order.currency ||
      (order.sessionId && order.sessionId !== s.id) ||
      (order.intentId && s.payment_intent && order.intentId !== s.payment_intent)
    )
      throw new AppError("INVALID_INPUT");
    const [receipt] = await tx
      .insert(paymentEvents)
      .values({ eventId: event.id, eventType: event.type, paymentId: orderId, outcome: "IGNORED" })
      .onConflictDoNothing()
      .returning();
    if (!receipt || order.fulfilledAt || order.status === "REVIEW") return false;
    const paid =
      s.payment_status === "paid" &&
      s.status === "complete" &&
      (event.type === types[0] || event.type === types[1]);
    const terminal = order.status === "EXPIRED" || order.status === "FAILED";
    const changes: Partial<typeof p.$inferInsert> = {
      updatedAt: new Date(),
      sessionId: s.id,
      intentId: s.payment_intent ?? order.intentId,
    };
    if (paid && s.payment_intent) {
      const { today, m, quote, code } = await coverage(memberId, tx, order);
      if (
        terminal ||
        !active ||
        !m ||
        m.id !== membershipId ||
        quote?.fingerprint !== order.fingerprint
      ) {
        changes.status = "REVIEW";
      } else {
        const [target] =
          code === "ACTIVE"
            ? await tx
                .update(memberships)
                .set({ endDate: quote.end })
                .where(and(eq(memberships.id, membershipId), eq(memberships.memberId, memberId)))
                .returning()
            : await tx
                .insert(memberships)
                .values({ memberId, planName: m.planName, startDate: today, endDate: quote.end })
                .returning();
        changes.status = "FULFILLED";
        changes.newEnd = target.endDate;
        changes.resultingMembershipId = target.id;
        changes.fulfilledAt = new Date();
        await invalidateMember(tx, memberId);
      }
    } else if (!terminal && s.payment_status === "unpaid") {
      if (event.type === types[3] && s.status === "expired" && order.status !== "PROCESSING")
        changes.status = "EXPIRED";
      if (event.type === types[2] && s.status === "complete") changes.status = "FAILED";
      if (event.type === types[0] && s.status === "complete") changes.status = "PROCESSING";
    }
    if (!changes.status) return false;
    const [updated] = await tx
      .update(p)
      .set(changes)
      .where(and(eq(p.id, orderId), isNull(p.fulfilledAt)))
      .returning();
    if (!updated) throw new AppError("SERVICE_ERROR");
    await tx
      .update(paymentEvents)
      .set({ outcome: updated.status })
      .where(eq(paymentEvents.id, receipt.id));
    return updated.status === "FULFILLED";
  });
  if (changed) await reconcile(memberId).catch(() => console.warn("Membership eviction queued"));
}
