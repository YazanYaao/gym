// @vitest-environment node
import { randomUUID, createHash } from "node:crypto";
import { beforeAll, afterAll, afterEach, test, expect, vi } from "vitest";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { eq, sql, and, isNotNull } from "drizzle-orm";
import { db, pool } from "@/lib/db/client";
import {
  checkIns,
  qrTokens,
  users,
  invalidations,
  authSessions,
  gateAudit,
  type Role,
} from "@/lib/db/schema";
import { env, keyPrefix } from "@/lib/env";
import { issueSession, cookieName, revokeSession, sessionKey } from "@/lib/auth/session";
import * as cache from "@/lib/redis/client";
import {
  changeMembershipDates,
  changeMembershipStatus,
  updateAccountAccess,
  createMembership,
} from "@/lib/dal/admin";
import { cachedMemberships, gateLimit, reconcile } from "@/lib/services/gate-cache";
import { POST as qr } from "@/app/api/check-ins/qr/route";
import { POST as scan } from "@/app/api/check-ins/scan/route";
import { GET as mine } from "@/app/api/check-ins/me/route";
import { GET as all } from "@/app/api/check-ins/route";

async function fixture(role: Role) {
  const [user] = await db
    .insert(users)
    .values({
      fullName: "Gate " + randomUUID(),
      email: randomUUID() + "@example.org",
      role,
      passwordHash: "unused",
    })
    .returning();
  return { ...user, token: await issueSession(user.id, user.authVersion) };
}
let admin: Awaited<ReturnType<typeof fixture>>;
beforeAll(async () => {
  expect((await pool.query("select current_database() as name")).rows[0].name).toBe("gym_test");
  expect(keyPrefix).toMatch(/^gym-test-/);
  await migrate(db, { migrationsFolder: "drizzle" });
  admin = await fixture("ADMIN");
});
afterEach(() => {
  vi.restoreAllMocks();
});
afterAll(async () => {
  await pool.end();
  (await cache.redis()).destroy();
});
async function member() {
  const m = await fixture("MEMBER");
  const membership = await createMembership(admin.token, {
    memberId: m.id,
    planName: "Day",
    startDate: "2020-01-01",
    endDate: "2099-01-01",
  });
  return { ...m, membership };
}
function req(token: string, body?: object, path = "") {
  return new NextRequest(env.APP_ORIGIN + "/api/check-ins" + path, {
    method: body ? "POST" : "GET",
    headers: {
      cookie: cookieName + "=" + token,
      origin: env.APP_ORIGIN,
      "x-gym-request": "1",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}
const issue = async (token: string) => (await qr(req(token, {}))).json();
const submit = async (token: string, actor = admin.token) =>
  (await scan(req(actor, { token }))).json();
test("ownership, rotation, expiration, malformed and forged inputs, replay, cooldown and history", async () => {
  const m = await member(),
    other = await member(),
    trainer = await fixture("TRAINER");
  for (const t of [admin.token, trainer.token]) expect((await qr(req(t, {}))).status).toBe(403);
  for (const t of [m.token, trainer.token]) {
    expect((await scan(req(t, { token: "bad" }))).status).toBe(403);
    expect((await all(req(t))).status).toBe(403);
  }
  expect((await mine(req(trainer.token))).status).toBe(403);
  expect((await mine(req(m.token, undefined, "/me?memberId=" + other.id))).status).toBe(400);
  const first = await issue(m.token);
  const [stored] = await db.select().from(qrTokens).where(eq(qrTokens.memberId, m.id));
  expect(stored.tokenHash === createHash("sha256").update(first.token).digest("hex")).toBe(true);
  const second = await issue(m.token);
  expect((await submit(first.token)).code).toBe("INVALID_QR");
  expect((await submit("bad")).code).toBe("INVALID_QR");
  expect(
    (await (await scan(req(admin.token, { token: second.token, memberId: other.id }))).json()).code,
  ).toBe("INVALID_QR");
  await db
    .update(qrTokens)
    .set({ expiresAt: new Date(0) })
    .where(eq(qrTokens.memberId, m.id));
  expect((await submit(second.token)).code).toBe("EXPIRED_QR");
  const pass = await issue(m.token);
  expect((await submit(pass.token)).code).toBe("APPROVED");
  expect((await submit(pass.token)).code).toBe("USED_QR");
  const next = await issue(m.token);
  expect((await submit(next.token)).code).toBe("DUPLICATE");
  await db
    .update(checkIns)
    .set({ checkedInAt: sql`clock_timestamp()-interval '6 minutes'` })
    .where(eq(checkIns.memberId, m.id));
  expect((await submit(next.token)).code).toBe("APPROVED");
  expect((await (await mine(req(other.token))).json()).rows).toHaveLength(0);
  expect((await (await mine(req(m.token))).json()).rows).toHaveLength(2);
  expect(
    (await (await all(req(admin.token, undefined, "?q=" + encodeURIComponent(m.fullName)))).json())
      .rows,
  ).toHaveLength(2);
});

test("cache hits, invalidation, frozen and cancelled access, renewal and account changes", async () => {
  const m = await member(),
    id = m.membership.id,
    client = await cache.redis();
  const key = keyPrefix + ":eligibility:" + m.id + ":2";
  expect(await client.get(key)).toBeNull();
  const pass = await issue(m.token);
  await cachedMemberships(m.id);
  expect(await client.ttl(key)).toBeGreaterThan(0);
  const get = vi.spyOn(client, "get");
  await cachedMemberships(m.id);
  expect(get).toHaveBeenCalledWith(key);
  let version = 2;
  const versionKey = () => keyPrefix + ":eligibility:" + m.id + ":" + version;
  for (const status of ["SUSPENDED", "CANCELLED", "EXPIRED"] as const) {
    expect(await client.exists(versionKey())).toBe(1);
    await changeMembershipStatus(admin.token, { id, status });
    expect(await client.get(versionKey())).toBeNull();
    version++;
    expect((await submit(pass.token)).code).toBe(status === "SUSPENDED" ? "FROZEN" : status);
    expect((await cachedMemberships(m.id))[0].status).toBe(status);
  }
  await changeMembershipDates(admin.token, {
    id,
    startDate: "2090-01-01",
    endDate: "2091-01-01",
    reactivate: true,
  });
  expect(await client.exists(versionKey())).toBe(0);
  version++;
  expect((await issue(m.token)).code).toBe("NOT_STARTED");
  await cachedMemberships(m.id);
  const today = (await pool.query("select (now() at time zone 'Asia/Riyadh')::date::text as d"))
    .rows[0].d;
  await changeMembershipDates(admin.token, { id, startDate: today, endDate: today });
  expect(await client.exists(versionKey())).toBe(0);
  version++;
  const fresh = await issue(m.token);
  expect(fresh.code).toBe("ACTIVE");
  await cachedMemberships(m.id);
  await updateAccountAccess(admin.token, { id: m.id, isActive: false, role: "MEMBER" });
  expect(await client.exists(versionKey())).toBe(0);
  expect((await submit(fresh.token)).code).toBe("INACTIVE");
  expect((await qr(req(m.token, {}))).status).toBe(401);
});

test("scan waits for concurrent change, stale ACTIVE cache cannot authorize", async () => {
  const m = await member(),
    p = await issue(m.token);
  await cachedMemberships(m.id);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("update memberships set status='SUSPENDED' where id=$1", [m.membership.id]);
    const pending = submit(p.token);
    await new Promise((resolve) => setTimeout(resolve, 100));
    await client.query("COMMIT");
    expect((await pending).code).toBe("FROZEN");
  } finally {
    await client.query("ROLLBACK");
    client.release();
  }
});

test("independent issuance leaves one usable pass and one admission", async () => {
  const m = await member();
  const passes = await Promise.all([issue(m.token), issue(m.token)]);
  const outcomes = await Promise.all(passes.map((p) => submit(p.token)));
  expect(outcomes.map((r) => r.code).sort()).toEqual(["APPROVED", "INVALID_QR"]);
});
test("concurrent rate limits, independent identities and window rollover", async () => {
  const m = await member();
  const responses = await Promise.all(
    Array.from({ length: env.QR_LIMIT + 1 }, () => qr(req(m.token, {}))),
  );
  expect(responses.filter((r) => r.status === 200)).toHaveLength(env.QR_LIMIT);
  expect(
    Number(responses.find((r) => r.status === 429)?.headers.get("Retry-After")),
  ).toBeGreaterThan(0);
  await gateLimit("scan", m.id, new Headers());
  const id = randomUUID();
  await gateLimit("issue", id, new Headers());
  const key = keyPrefix + ":gate:issue:" + createHash("sha256").update(id).digest("hex");
  await pool.query(
    "update rate_limit_windows set attempts=999,expires_at=now()-interval '1 minute' where key=$1",
    [key],
  );
  await gateLimit("issue", id, new Headers());
  expect(
    (await pool.query("select attempts from rate_limit_windows where key=$1", [key])).rows[0]
      .attempts,
  ).toBe(1);
});

for (const outage of [false, true])
  test("10 simultaneous scans, Redis outage=" + outage, async () => {
    const m = await member(),
      operator = await fixture("ADMIN");
    const clients = await Promise.all(Array.from({ length: 10 }, () => pool.connect()));
    expect(new Set(clients).size).toBe(10);
    clients.forEach((c) => c.release());
    if (outage) vi.spyOn(cache, "redis").mockRejectedValue(new Error("offline"));
    const p = await issue(m.token);
    expect(p.code).toBe("ACTIVE");
    const results = await Promise.all(
      Array.from({ length: 10 }, () => submit(p.token, operator.token)),
    );
    expect(results.filter((r) => r.code === "APPROVED")).toHaveLength(1);
    expect(results.filter((r) => r.code === "USED_QR")).toHaveLength(9);
    expect(await db.select().from(checkIns).where(eq(checkIns.memberId, m.id))).toHaveLength(1);
    expect(
      await db
        .select()
        .from(qrTokens)
        .where(and(eq(qrTokens.memberId, m.id), isNotNull(qrTokens.consumedAt))),
    ).toHaveLength(1);
    expect(await db.select().from(gateAudit).where(eq(gateAudit.memberId, m.id))).toHaveLength(10);
    if (outage) {
      expect((await qr(req("invalid", {}))).status).toBe(401);
      for (let i = 1; i < env.QR_LIMIT; i++) await gateLimit("issue", m.id, new Headers());
      expect((await qr(req(m.token, {}))).status).toBe(429);
      await revokeSession(m.token);
      expect((await mine(req(m.token))).status).toBe(401);
      vi.restoreAllMocks();
      await new Promise((resolve) => setTimeout(resolve, 3100));
    }
  });
test("timeout, concurrent cache read, durable invalidation and recovery", async () => {
  const m = await member();
  await cachedMemberships(m.id);
  const client = await cache.redis();
  vi.spyOn(client, "get").mockImplementationOnce(() => new Promise(() => {}));
  const rows = await cachedMemberships(m.id);
  expect(rows[0].status).toBe("ACTIVE");
  await Promise.all([
    cachedMemberships(m.id),
    changeMembershipStatus(admin.token, { id: m.membership.id, status: "SUSPENDED" }),
  ]);
  expect(
    await db.select().from(invalidations).where(eq(invalidations.memberId, m.id)),
  ).toHaveLength(1);
  await new Promise((resolve) => setTimeout(resolve, 3100));
  await reconcile();
  expect((await cachedMemberships(m.id))[0].status).toBe("SUSPENDED");
  expect(
    await db.select().from(invalidations).where(eq(invalidations.memberId, m.id)),
  ).toHaveLength(0);
});
test("expired durable session and database failure fail closed with or without Redis", async () => {
  const m = await member();
  await db
    .update(authSessions)
    .set({ idleUntil: new Date(0) })
    .where(eq(authSessions.digest, sessionKey(m.token)!));
  expect((await qr(req(m.token, {}))).status).toBe(401);
  vi.spyOn(console, "error").mockImplementation(() => {});
  vi.spyOn(db, "execute").mockRejectedValue(new Error("internal"));
  expect((await scan(req(admin.token, { token: "bad" }))).status).toBe(503);
  vi.spyOn(cache, "redis").mockRejectedValue(new Error("offline"));
  expect((await scan(req(admin.token, { token: "bad" }))).status).toBe(503);
});

test("failed audit insert rolls consumption and attendance back", async () => {
  const m = await member(),
    p = await issue(m.token);
  const name = "gate_test_" + randomUUID().replaceAll("-", "");
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  await pool.query(
    "alter table gate_audit_events add constraint " +
      name +
      " check (member_id is distinct from '" +
      m.id +
      "'::uuid) not valid",
  );
  try {
    expect((await scan(req(admin.token, { token: p.token }))).status).toBe(503);
    expect(await db.select().from(checkIns).where(eq(checkIns.memberId, m.id))).toHaveLength(0);
    expect(
      (await db.select().from(qrTokens).where(eq(qrTokens.memberId, m.id)))[0].consumedAt,
    ).toBeNull();
  } finally {
    await pool.query("alter table gate_audit_events drop constraint " + name);
    log.mockRestore();
  }
  expect((await submit(p.token)).code).toBe("APPROVED");
});


test("Riyadh day filters and stable pagination across identical timestamps", async () => {
  const m = await member();
  await db.insert(checkIns).values(Array.from({ length: 22 }, (_, index) => ({
    memberId: m.id,
    membershipId: m.membership.id,
    checkedInBy: admin.id,
    checkedInAt: new Date(index ? "2026-01-01T21:00:00Z" : "2026-01-01T20:59:59Z"),
  })));
  const query = "?from=2026-01-02&to=2026-01-02&q=" + encodeURIComponent(m.fullName);
  const page = await (await all(req(admin.token, undefined, query))).json();
  expect(page.rows).toHaveLength(20);
  const more = await (await all(req(admin.token, undefined, query + "&cursor=" + page.cursor))).json();
  expect(more.rows).toHaveLength(1);
  expect(new Set([...page.rows, ...more.rows].map(row => row.id)).size).toBe(21);
  expect(more.cursor).toBeNull();
  expect((await all(req(admin.token, undefined, "?cursor=bad"))).status).toBe(400);
});

test("invalid submissions exhaust only the operator's invalid QR budget", async () => {
  const operator = await fixture("ADMIN");
  const m = await member();
  await Promise.all(Array.from({length: env.INVALID_QR_LIMIT}, () =>
    gateLimit("invalid", operator.id, new Headers())));
  const response = await scan(req(operator.token, {token: "bad"}));
  expect(response.status).toBe(429);
  expect(response.headers.get("Retry-After")).toBeTruthy();
  expect((await submit((await issue(m.token)).token, operator.token)).code).toBe("APPROVED");
});
