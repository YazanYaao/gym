import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { users, authSessions } from "@/lib/db/schema";
import { keyPrefix } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { redis } from "@/lib/redis/client";
import { sessionId, sessionRecord } from "@/lib/validation/auth";

export const idleMs = 30 * 60 * 1000;
export const lifetimeMs = 8 * 60 * 60 * 1000;
export const cookieName = process.env.NODE_ENV === "production" ? "__Host-gym" : "gym_session";
export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
  maxAge: lifetimeMs / 1000,
} as const;

export function sessionKey(token?: string) {
  const parsed = sessionId.safeParse(token);
  if (!parsed.success) return null;
  const digest = createHash("sha256").update(parsed.data).digest("hex");
  return `${keyPrefix}:session:${digest}`;
}

export async function issueSession(userId: string, version: number, previous?: string) {
  const token = randomBytes(32).toString("base64url");
  const createdAt = Date.now();
  const record = sessionRecord.parse({
    userId,
    version,
    createdAt,
    expiresAt: createdAt + lifetimeMs,
  });
  const transaction = (await redis()).multi();
  const oldKey = sessionKey(previous);
  if (oldKey) transaction.del(oldKey);
  transaction.set(sessionKey(token)!, JSON.stringify(record), { PX: idleMs });
  await db.transaction(async (tx) => {
    if (oldKey) await tx.delete(authSessions).where(eq(authSessions.digest, oldKey));
    await tx
      .insert(authSessions)
      .values({
        digest: sessionKey(token)!,
        userId,
        version,
        idleUntil: new Date(createdAt + idleMs),
        expiresAt: new Date(record.expiresAt),
      });
    await transaction.exec();
  });
  return token;
}

export async function revokeSession(token?: string) {
  const key = sessionKey(token);
  if (key) {
    await db.delete(authSessions).where(eq(authSessions.digest, key));
    try {
      await (await redis()).del(key);
    } catch {
      console.warn("Session cache eviction unavailable");
    }
  }
}

export async function currentUser(token?: string) {
  const key = sessionKey(token);
  if (!key) return null;
  const client = await redis();
  const raw = await client.get(key);
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    await client.del(key);
    return null;
  }
  const record = sessionRecord.safeParse(value);
  if (
    !record.success ||
    record.data.expiresAt <= Date.now() ||
    record.data.expiresAt > record.data.createdAt + lifetimeMs
  ) {
    await client.del(key);
    return null;
  }

  const { userId, version, expiresAt } = record.data;
  const [user] = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      email: users.email,
      role: users.role,
    })
    .from(users)
    .where(and(eq(users.id, userId), eq(users.isActive, true), eq(users.authVersion, version)));
  if (!user) {
    await client.del(key);
    return null;
  }
  // Only extend a still-live key. A concurrent logout must never be undone.
  const remaining = Math.min(idleMs, expiresAt - Date.now());
  if (remaining <= 0 || !(await client.pExpire(key, remaining))) return null;
  return durableUser(token);
}

// The durable row is mandatory even when a stale Redis entry survives logout.
export async function durableUser(token?: string) {
  const key = sessionKey(token);
  if (!key) return null;
  const result = await db.execute<{
    id: string;
    fullName: string;
    email: string;
    role: typeof users.$inferSelect.role;
  }>(sql`
    UPDATE auth_sessions s SET idle_until=least(s.expires_at,clock_timestamp()+${idleMs}*interval '1 millisecond')
    FROM users u WHERE s.digest=${key} AND s.user_id=u.id AND u.is_active
    AND s.version=u.auth_version AND s.idle_until>clock_timestamp() AND s.expires_at>clock_timestamp()
    RETURNING u.id,u.full_name AS "fullName",u.email,u.role`);
  return result.rows[0] ?? null;
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

export async function requireUser(token?: string) {
  const user = await currentUser(token);
  if (!user) throw new AppError("UNAUTHENTICATED");
  return user;
}
