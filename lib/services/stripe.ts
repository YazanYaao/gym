import "server-only";
import Stripe from "stripe";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import type { payments } from "@/lib/db/schema";
import { configured } from "./renewal";

function stripe() {
  if (!configured()) throw new AppError("SERVICE_ERROR");
  return new Stripe(env.STRIPE_SECRET_KEY!, { timeout: 8000, maxNetworkRetries: 1 });
}
export function verifyEvent(raw: string, signature: string) {
  return stripe().webhooks.constructEvent(raw, signature, env.STRIPE_WEBHOOK_SECRET!);
}
export async function checkoutSession(order: typeof payments.$inferSelect) {
  const sessions = stripe().checkout.sessions;
  const session = order.sessionId
    ? await sessions.retrieve(order.sessionId)
    : await sessions.create(
        {
          mode: "payment",
          client_reference_id: order.id,
          metadata: {
            orderId: order.id,
            memberId: order.memberId,
            membershipId: order.membershipId,
          },
          line_items: [
            {
              quantity: 1,
              price_data: {
                currency: order.currency,
                unit_amount: order.amount,
                product_data: { name: order.renewalDays + " day gym renewal" },
              },
            },
          ],
          success_url: order.origin + "/member",
          cancel_url: order.origin + "/member",
        },
        { idempotencyKey: "gym-renewal-" + order.id },
      );
  if (
    session.livemode ||
    !session.id.startsWith("cs_test_") ||
    (order.sessionId && session.id !== order.sessionId) ||
    session.metadata?.membershipId !== order.membershipId ||
    session.metadata?.orderId !== order.id ||
    session.client_reference_id !== order.id ||
    session.amount_total !== order.amount ||
    session.currency !== order.currency ||
    session.metadata?.memberId !== order.memberId
  )
    throw new AppError("SERVICE_ERROR");
  return { id: session.id, url: session.status === "open" ? session.url : null };
}
