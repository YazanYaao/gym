import "server-only";
import { and, eq, inArray, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { payments as p, paymentRequests as keys, authSessions } from "@/lib/db/schema";
import { sessionKey } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { gateActor } from "./gate";
import { gateLimit } from "./gate-cache";
import { configured, coverage, lockMember, pending } from "./renewal";
import { checkoutSession } from "./stripe";

export async function checkout(
  token: string | undefined,
  input: unknown,
  key: string,
  headers: Headers,
) {
  const { id: memberId } = await gateActor(token, "payments.own");
  await gateLimit("checkout", memberId, headers);
  const { fingerprint } = z
    .strictObject({ fingerprint: z.string().regex(/^[a-f0-9]{64}$/) })
    .parse(input);
  z.uuid().parse(key);
  if (!configured()) throw new AppError("SERVICE_ERROR");
  const { order, create } = await db.transaction(async (tx) => {
    if (!(await lockMember(tx, memberId))) throw new AppError("FORBIDDEN");
    const [live] = await tx
      .select()
      .from(authSessions)
      .where(
        and(
          eq(authSessions.digest, sessionKey(token)!),
          eq(authSessions.userId, memberId),
          sql`least(idle_until,expires_at)>clock_timestamp() and version=(select auth_version from users where id=${memberId})`,
        ),
      )
      .for("share");
    if (!live) throw new AppError("UNAUTHENTICATED");
    const [prior] = await tx
      .select()
      .from(keys)
      .where(and(eq(keys.memberId, memberId), eq(keys.key, key)));
    const [existing] = await tx
      .select()
      .from(p)
      .where(
        and(
          eq(p.memberId, memberId),
          prior ? eq(p.id, prior.paymentId) : inArray(p.status, [...pending]),
        ),
      )
      .for("update");
    if (existing && existing.fingerprint !== fingerprint) throw new AppError("KEY_CONFLICT");
    if (prior && !existing) throw new AppError("NOT_FOUND");
    if (existing && !["CREATING", "OPEN"].includes(existing.status))
      return { order: existing, create: false };
    const { m, quote } = await coverage(memberId, tx);
    if (!m || quote?.fingerprint !== fingerprint) throw new AppError("RENEWAL_CHANGED");
    const order =
      existing ??
      (
        await tx
          .insert(p)
          .values({
            memberId,
            membershipId: m.id,
            amount: quote.amount,
            currency: "sar",
            renewalDays: quote.days,
            fingerprint,
            previousEnd: m.endDate,
            origin: env.APP_ORIGIN,
          })
          .returning()
      )[0];
    if (!prior) await tx.insert(keys).values({ memberId, key, paymentId: order.id });
    if (order.sessionId) return { order, create: false };
    // Never retry an ambiguous create beyond Stripe's guaranteed retention window.
    const [claim] = await tx
      .update(p)
      .set({ claimUntil: sql`clock_timestamp()+interval '45 seconds'`, updatedAt: new Date() })
      .where(
        and(
          eq(p.id, order.id),
          sql`(claim_until is null or claim_until<clock_timestamp()) and created_at>clock_timestamp()-interval '23 hours'`,
        ),
      )
      .returning();
    if (!claim && Date.now() - order.createdAt.getTime() >= 23 * 3600000) {
      await tx.update(p).set({ status: "REVIEW", updatedAt: new Date() }).where(eq(p.id, order.id));
      order.status = "REVIEW";
    }
    return { order, create: !!claim };
  });
  const result = { id: order.id, status: order.status };
  if (!create && order.status !== "OPEN") return result;
  // The order is committed before contacting Stripe. Retries use identical terms and key.
  const session = await checkoutSession(order);
  if (create) {
    const [saved] = await db
      .update(p)
      .set({ sessionId: session.id, status: "OPEN", claimUntil: null, updatedAt: new Date() })
      .where(and(eq(p.id, order.id), eq(p.status, "CREATING")))
      .returning();
    if (!saved) return result;
  }
  return { ...result, status: "OPEN", url: session.url };
}
