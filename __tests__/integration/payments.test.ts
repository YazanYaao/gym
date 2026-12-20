// @vitest-environment node
import { randomUUID } from "node:crypto";
import { beforeAll, afterAll, afterEach, expect, test, vi } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { eq } from "drizzle-orm";
import Stripe from "stripe";
import { db, pool } from "@/lib/db/client";
import {
  users,
  memberships,
  payments,
  paymentEvents,
  invalidations,
  type Role,
} from "@/lib/db/schema";
import { env, keyPrefix } from "@/lib/env";
import { cookieName, issueSession, revokeSession } from "@/lib/auth/session";
import * as cache from "@/lib/redis/client";
import { cachedMemberships } from "@/lib/services/gate-cache";
import { overview } from "@/lib/services/renewal";
import { issuePass } from "@/lib/services/gate";
import { POST as checkout } from "@/app/api/payments/checkout/route";
import { GET as status } from "@/app/api/payments/[id]/route";
import { POST as webhook } from "@/app/api/webhooks/stripe/route";
import { GET as admin } from "@/app/api/admin/members/route";
import { GET as trainer } from "@/app/api/trainer/overview/route";
import { GET as member } from "@/app/api/member/overview/route";

const provider = vi.hoisted(() => ({ create: vi.fn(), retrieve: vi.fn() }));
vi.mock("stripe", async (original) => {
  const { default: SDK } = await original<typeof import("stripe")>();
  return {
    default: class extends SDK {
      constructor(key: string) {
        super(key);
        this.checkout.sessions.create = provider.create;
        this.checkout.sessions.retrieve = provider.retrieve;
      }
    },
  };
});
const sessions = new Map<
  string,
  {
    id: string;
    client_reference_id: string;
    metadata: Record<string, string>;
    amount_total: number;
    currency: string;
    status: string;
    url: string;
    livemode: boolean;
  }
>();
let drop = false;
const secret = "whsec_" + randomUUID().replaceAll("-", "");
beforeAll(async () => {
  expect((await pool.query("select current_database() db")).rows[0].db).toBe("gym_test");
  expect(keyPrefix).toMatch(/^gym-test-/);
  await migrate(db, { migrationsFolder: "drizzle" });
  Object.assign(env, { STRIPE_SECRET_KEY: "sk_test_mock", STRIPE_WEBHOOK_SECRET: secret });
  provider.create.mockImplementation(async (args, opts) => {
    const key = opts.idempotencyKey;
    expect(key).toBe("gym-renewal-" + args.client_reference_id);
    const { currency, unit_amount } = args.line_items[0].price_data;
    if (!sessions.has(key))
      sessions.set(key, {
        id: "cs_test_" + randomUUID(),
        client_reference_id: args.client_reference_id,
        metadata: args.metadata,
        amount_total: unit_amount,
        currency,
        status: "open",
        url: "https://checkout.stripe.com/test",
        livemode: false,
      });
    if (drop) {
      drop = false;
      throw new Error("lost reply");
    }
    return sessions.get(key);
  });
  provider.retrieve.mockImplementation(async (id) =>
    Array.from(sessions.values()).find((s) => s.id === id),
  );
});
afterEach(() => {
  vi.restoreAllMocks();
  provider.create.mockClear();
  sessions.clear();
  drop = false;
});
afterAll(async () => {
  await pool.end();
  (await cache.redis()).destroy();
});
async function actor(role: Role = "MEMBER") {
  const [u] = await db
    .insert(users)
    .values({
      email: randomUUID() + "@example.org",
      fullName: "Test " + randomUUID(),
      role,
      passwordHash: "unused",
    })
    .returning();
  return { id: u.id, token: await issueSession(u.id, u.authVersion) };
}
async function fixture(expired = false) {
  const user = await actor();
  const [plan] = await db
    .insert(memberships)
    .values({
      memberId: user.id,
      planName: "Gym",
      startDate: "2020-01-01",
      endDate: expired ? "2021-01-01" : "2099-01-01",
      status: expired ? "EXPIRED" : "ACTIVE",
    })
    .returning();
  const { quote } = await overview(user.token);
  return { ...user, plan, fingerprint: quote!.fingerprint, key: randomUUID() };
}
function request(token: string, path: string, body?: object, key: string = randomUUID()) {
  return new NextRequest(env.APP_ORIGIN + path, {
    method: body ? "POST" : "GET",
    headers: {
      cookie: cookieName + "=" + token,
      origin: env.APP_ORIGIN,
      "x-gym-request": "1",
      "content-type": "application/json",
      "idempotency-key": key,
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const start = (f: Awaited<ReturnType<typeof fixture>>, key: string = f.key) =>
  checkout(request(f.token, "/api/payments/checkout", { fingerprint: f.fingerprint }, key));
function event(orderId: string, fields: Record<string, unknown> = {}, type = "completed") {
  const s = sessions.get("gym-renewal-" + orderId)!;
  return {
    id: "evt_" + randomUUID(),
    livemode: false,
    type: "checkout.session." + type,
    data: {
      object: {
        ...s,
        mode: "payment",
        object: "checkout.session",
        status: "complete",
        payment_status: "paid",
        payment_intent: "pi_" + orderId,
        ...fields,
      },
    },
  };
}
function send(e: ReturnType<typeof event>, valid = true) {
  const payload = JSON.stringify(e);
  const signature = Stripe.webhooks.generateTestHeaderString({
    payload,
    secret: valid ? secret : "wrong",
  });
  return webhook(
    new Request(env.APP_ORIGIN + "/api/webhooks/stripe", {
      method: "POST",
      headers: { "stripe-signature": signature },
      body: payload,
    }),
  );
}
const orders = (id: string) => db.select().from(payments).where(eq(payments.memberId, id));
test.each([false, true])(
  "ten concurrent requests and webhooks, competing keys=%s",
  async (competing) => {
    const f = await fixture();
    await cachedMemberships(f.id);
    const key = keyPrefix + ":eligibility:" + f.id + ":1";
    const redis = await cache.redis();
    expect(await redis.exists(key)).toBe(1);
    const keys = Array.from({ length: 10 }, () => (competing ? randomUUID() : f.key));
    const results = await Promise.all(keys.map(async (k) => (await start(f, k)).json()));
    const [order] = await orders(f.id);
    expect(new Set(results.map((r) => r.id))).toEqual(new Set([order.id]));
    expect(await orders(f.id)).toHaveLength(1);
    expect(provider.create).toHaveBeenCalledTimes(1);
    expect(sessions.size).toBe(1);
    // The fake provider completes each distinct hosted session once.
    const charges = Array.from(sessions.values(), (session) => event(session.client_reference_id));
    expect(charges).toHaveLength(1);
    const [paid] = charges;
    const replies = await Promise.all(
      Array.from({ length: 10 }, (_, i) => send(i % 2 ? paid : event(order.id))),
    );
    expect(replies.every((r) => r.status === 200)).toBe(true);
    const receipts = await db
      .select()
      .from(paymentEvents)
      .where(eq(paymentEvents.paymentId, order.id));
    expect(receipts).toHaveLength(6);
    expect(receipts.filter((r) => r.outcome === "FULFILLED")).toHaveLength(1);
    expect((await orders(f.id))[0]).toMatchObject({
      status: "FULFILLED",
      newEnd: "2099-01-31",
      intentId: "pi_" + order.id,
    });
    expect((await overview(f.token)).plan?.end).toBe("2099-01-31");
    expect(await redis.exists(key)).toBe(0);
    expect((await (await start(f, keys[9])).json()).status).toBe("FULFILLED");
    expect((await start({ ...f, fingerprint: "0".repeat(64) }, keys[0])).status).toBe(409);
    expect(sessions.size).toBe(1);
    expect(
      (await send(event(order.id, { payment_status: "unpaid" }, "async_payment_failed"))).status,
    ).toBe(200);
    expect((await orders(f.id))[0].status).toBe("FULFILLED");
  },
);
test("lost provider response reuses identical order and provider key", async () => {
  const f = await fixture();
  drop = true;
  vi.spyOn(console, "error").mockImplementation(() => {});
  expect((await start(f)).status).toBe(503);
  expect((await (await start(f)).json()).status).toBe("CREATING");
  await db
    .update(payments)
    .set({ claimUntil: new Date(0) })
    .where(eq(payments.memberId, f.id));
  expect((await (await start(f)).json()).status).toBe("OPEN");
  expect(provider.create.mock.calls[0]).toEqual(provider.create.mock.calls[1]);
  expect(sessions.size).toBe(1);
  expect((await (await start(f, randomUUID())).json()).url).toBeTruthy();
});
test("invalid signature, wrong totals, ownership, test mode and reference never grant access", async () => {
  const f = await fixture();
  const { id } = await (await start(f)).json();
  expect((await send(event(id), false)).status).toBe(400);
  for (const fields of [
    { currency: "usd" },
    { amount_total: 1 },
    { id: "cs_test_wrong" },
    { client_reference_id: randomUUID() },
    { livemode: true },
    { metadata: { ...sessions.get("gym-renewal-" + id)!.metadata, memberId: randomUUID() } },
  ]) {
    expect((await send(event(id, fields))).status).toBe(400);
  }
  expect((await orders(f.id))[0].fulfilledAt).toBeNull();
  const path = "/api/payments/" + id;
  expect((await status(request(f.token, path))).status).toBe(200);
  expect((await status(request((await actor()).token, path))).status).toBe(404);
  expect((await status(request((await actor("ADMIN")).token, path))).status).toBe(403);
  await revokeSession(f.token);
  expect((await start(f)).status).toBe(401);
});
test.each(["SUSPENDED", "CANCELLED"] as const)(
  "blocks %s before and after checkout",
  async (state) => {
    const f = await fixture();
    const { id } = await (await start(f)).json();
    await db.update(memberships).set({ status: state }).where(eq(memberships.id, f.plan.id));
    expect((await overview(f.token)).quote).toBeNull();
    expect((await start(f)).status).toBe(409);
    expect((await send(event(id))).status).toBe(200);
    expect((await orders(f.id))[0].status).toBe("REVIEW");
    expect((await overview(f.token)).plan?.end).toBe(f.plan.endDate);
  },
);
test.each(["async_payment_failed", "expired"])("abandoned or failed checkout %s", async (type) => {
  const f = await fixture();
  const { id } = await (await start(f)).json();
  expect((await overview(f.token)).plan?.end).toBe(f.plan.endDate);
  expect(
    (
      await send(
        event(
          id,
          { payment_status: "unpaid", status: type === "expired" ? "expired" : "complete" },
          type,
        ),
      )
    ).status,
  ).toBe(200);
  await send(event(id, { payment_status: "unpaid" }));
  expect((await orders(f.id))[0].status).toBe(type === "expired" ? "EXPIRED" : "FAILED");
  expect((await overview(f.token)).plan?.end).toBe(f.plan.endDate);
});
test("forced audit failure rolls back and signed retry succeeds", async () => {
  const f = await fixture();
  const { id } = await (await start(f)).json();
  const paid = event(id);
  const name = "test_" + randomUUID().replaceAll("-", "");
  await pool.query(
    "alter table payment_events add constraint " +
      name +
      " check(payment_id<>'" +
      id +
      "' or outcome<>'FULFILLED')",
  );
  try {
    expect((await send(paid)).status).toBe(503);
    expect((await orders(f.id))[0].fulfilledAt).toBeNull();
    expect((await overview(f.token)).plan?.end).toBe(f.plan.endDate);
  } finally {
    await pool.query("alter table payment_events drop constraint " + name);
  }
  expect((await send(paid)).status).toBe(200);
  expect((await orders(f.id))[0].status).toBe("FULFILLED");
});
test("role-scoped overview, directory pagination, filtering and refusal of overlapping coverage", async () => {
  const f = await fixture(),
    a = await actor("ADMIN"),
    t = await actor("TRAINER");
  for (const [index, user] of [f, a, t].entries()) {
    for (const [i, handler] of [member, admin, trainer].entries())
      expect((await handler(request(user.token, "/"))).status).toBe(i === index ? 200 : 403);
  }
  const q = randomUUID();
  await db
    .insert(users)
    .values(
      Array.from({ length: 26 }, (_, i) => ({
        fullName: q + " " + i,
        email: randomUUID() + "@example.org",
        passwordHash: "unused",
      })),
    );
  const list = async (page: number) =>
    (await admin(request(a.token, "/?q=" + q + "&status=NONE&page=" + page))).json();
  const first = await list(1),
    second = await list(2);
  expect(first.items).toHaveLength(25);
  expect(first.more).toBe(true);
  expect(second.items).toHaveLength(1);
  expect(first.items).not.toContainEqual(second.items[0]);
  expect((await admin(request(a.token, "/?sort=bad"))).status).toBe(400);
  await db
    .insert(memberships)
    .values({ memberId: f.id, planName: "Next", startDate: "2099-01-06", endDate: "2099-03-01" });
  expect((await overview(f.token)).quote).toBeNull();
  expect((await start(f)).status).toBe(409);
});
test("rejects missing coverage, forged price, missing CSRF marker and excessive attempts", async () => {
  const none = await actor();
  expect((await overview(none.token)).quote).toBeNull();
  const f = await fixture();
  const req = request(f.token, "/api/payments/checkout", { fingerprint: f.fingerprint });
  req.headers.delete("x-gym-request");
  expect((await checkout(req)).status).toBe(403);
  expect(
    (
      await checkout(
        request(f.token, "/api/payments/checkout", { amount: 1, fingerprint: f.fingerprint }),
      )
    ).status,
  ).toBe(400);
  for (let i = 0; i < 19; i++)
    expect((await start({ ...f, fingerprint: "0".repeat(64) })).status).toBe(409);
  expect((await start(f)).status).toBe(429);
  expect(provider.create).not.toHaveBeenCalled();
});
test("expired renewal, delayed payment and immediate QR access with Redis offline", async () => {
  const f = await fixture(true);
  vi.spyOn(cache, "redis").mockRejectedValue(new Error("offline"));
  const { id } = await (await start(f)).json();
  await send(event(id, { payment_status: "unpaid" }));
  expect((await orders(f.id))[0].status).toBe("PROCESSING");
  expect((await issuePass(f.token, new Headers())).code).toBe("EXPIRED");
  expect((await send(event(id, {}, "async_payment_succeeded"))).status).toBe(200);
  const views = await overview(f.token);
  expect(views.remaining).toBe(30);
  expect(await db.select().from(memberships).where(eq(memberships.memberId, f.id))).toHaveLength(2);
  expect(
    await db.select().from(invalidations).where(eq(invalidations.memberId, f.id)),
  ).toHaveLength(1);
  expect(await issuePass(f.token, new Headers())).toMatchObject({ code: "ACTIVE", ttl: 60 });
});
