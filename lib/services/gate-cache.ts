import "server-only";
import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { invalidations, users, memberships, membershipStatus } from "@/lib/db/schema";
import { env, keyPrefix } from "@/lib/env";
import { redis } from "@/lib/redis/client";
import { AppError } from "@/lib/errors";

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
let retryAt = 0;
export async function optionalRedis<T>(
  work: (client: Awaited<ReturnType<typeof redis>>) => Promise<T>,
) {
  if (Date.now() < retryAt) return undefined;
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    const value = await Promise.race([
      redis().then(work),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(reject, 650);
      }),
    ]);
    if (retryAt) console.info("Gate Redis recovered");
    retryAt = 0;
    return value;
  } catch {
    if (!retryAt) console.warn("Gate using PostgreSQL fallback");
    retryAt = Date.now() + 3000;
    return undefined;
  } finally {
    clearTimeout(timeout);
  }
}

const cacheKey = (id: string, v: number) => keyPrefix + ":eligibility:" + id + ":" + v;
export async function invalidateMember(tx: Tx, memberId: string) {
  const [user] = await tx
    .update(users)
    .set({ eligibilityVersion: sql`${users.eligibilityVersion}+1` })
    .where(eq(users.id, memberId))
    .returning({ version: users.eligibilityVersion });
  if (!user) throw new AppError("NOT_FOUND");
  await tx.insert(invalidations).values({ memberId, version: user.version - 1 });
}
export async function reconcile(memberId?: string) {
  const pending = await db
    .select()
    .from(invalidations)
    .where(memberId ? eq(invalidations.memberId, memberId) : undefined)
    .orderBy(invalidations.createdAt)
    .limit(64);
  if (!pending.length) return true;
  if (
    (await optionalRedis((c) => c.del(pending.map((p) => cacheKey(p.memberId, p.version))))) ===
    undefined
  )
    return false;
  await db.delete(invalidations).where(
    sql`(member_id,version) in (${sql.join(
      pending.map((p) => sql`(${p.memberId}::uuid,${p.version}::integer)`),
      sql`,`,
    )})`,
  );
  return pending.length < 64;
}

const records = z.array(
  z.strictObject({
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    status: z.enum(membershipStatus.enumValues),
  }),
);
export async function cachedMemberships(id: string) {
  const clean = await reconcile();
  const [user] = await db
    .select({ version: users.eligibilityVersion })
    .from(users)
    .where(and(eq(users.id, id), eq(users.isActive, true), eq(users.role, "MEMBER")));
  if (!user) throw new AppError("FORBIDDEN");
  const key = cacheKey(id, user.version);
  const raw = clean ? await optionalRedis((c) => c.get(key)) : undefined;
  if (raw) {
    try {
      return records.parse(JSON.parse(raw));
    } catch {
      /* replace corrupt entries */
    }
  }
  const rows = await db
    .select({
      status: memberships.status,
      startDate: memberships.startDate,
      endDate: memberships.endDate,
    })
    .from(memberships)
    .where(eq(memberships.memberId, id));
  if (clean)
    await optionalRedis((c) =>
      c.set(key, JSON.stringify(rows), { EX: env.MEMBERSHIP_CACHE_SECONDS }),
    );
  return rows;
}

export class Throttled extends AppError {
  constructor(readonly seconds: number) {
    super("TOO_MANY_REQUESTS");
  }
}
const increment = `local n=redis.call('INCR',KEYS[1])
if n==1 then redis.call('EXPIRE',KEYS[1],ARGV[1]) end
return n`;
export async function gateLimit(
  kind: "checkout" | "payment" | "issue" | "scan" | "invalid",
  id: string,
  headers: Headers,
) {
  const max = {
    checkout: 20,
    payment: 90,
    issue: env.QR_LIMIT,
    scan: env.SCAN_LIMIT,
    invalid: env.INVALID_QR_LIMIT,
  }[kind];
  const scopes: [string, number][] = [[id, max]];
  if (env.TRUST_PROXY) {
    const ip = z.union([z.ipv4(), z.ipv6()]).safeParse(headers.get("x-real-ip"));
    if (!ip.success) throw new AppError("FORBIDDEN");
    scopes.push([ip.data, max * 10]);
  }
  for (const [scope, limit] of scopes) {
    const key =
      keyPrefix + ":gate:" + kind + ":" + createHash("sha256").update(scope).digest("hex");
    // Keep a durable counter even when Redis is healthy so outages never reset the budget.
    const {
      rows: [row],
    } = await db.execute<{ attempts: number; ttl: number; bucket: string }>(sql`
 INSERT INTO rate_limit_windows AS w (key,attempts,expires_at)
 VALUES (${key},1,statement_timestamp()+interval '1 minute')
 ON CONFLICT(key) DO UPDATE SET attempts=CASE WHEN w.expires_at<=statement_timestamp() THEN 1 ELSE w.attempts+1 END,
 expires_at=CASE WHEN w.expires_at<=statement_timestamp() THEN excluded.expires_at ELSE w.expires_at END
 RETURNING attempts, greatest(1,ceil(extract(epoch from expires_at-clock_timestamp())))::int as ttl,extract(epoch from expires_at)::text as bucket`);
    const count = await optionalRedis((c) =>
      c.eval(increment, { keys: [key + ":" + row.bucket], arguments: [String(row.ttl)] }),
    );
    if (row.attempts > limit || Number(count) > limit) throw new Throttled(row.ttl);
  }
}
