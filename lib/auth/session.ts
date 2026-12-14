import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { keyPrefix } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { redis } from "@/lib/redis/client";
import { sessionId, sessionRecord } from "@/lib/validation/auth";

export const idleMs = 30 * 60 * 1000;
export const lifetimeMs = 8 * 60 * 60 * 1000;
export const cookieName = process.env.NODE_ENV === "production" ? "__Host-gym" : "gym_session";
export const cookieOptions = {
  httpOnly: true, secure: process.env.NODE_ENV === "production",
  sameSite: "lax", path: "/", maxAge: lifetimeMs / 1000,
} as const;

function sessionKey(token?: string) {
  const parsed = sessionId.safeParse(token);
  if (!parsed.success) return null;
  const digest = createHash("sha256").update(parsed.data).digest("hex");
  return `${keyPrefix}:session:${digest}`;
}

export async function issueSession(userId: string, version: number, previous?: string) {
  const token = randomBytes(32).toString("base64url");
  const createdAt = Date.now();
  const record = sessionRecord.parse({ userId, version, createdAt, expiresAt: createdAt + lifetimeMs });
  const transaction = (await redis()).multi();
  const oldKey = sessionKey(previous);
  if (oldKey) transaction.del(oldKey);
  transaction.set(sessionKey(token)!, JSON.stringify(record), { PX: idleMs });
  await transaction.exec();
  return token;
}

export async function revokeSession(token?: string) {
  const key = sessionKey(token);
  if (key) await (await redis()).del(key);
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
  if (!record.success || record.data.expiresAt <= Date.now() ||
      record.data.expiresAt > record.data.createdAt + lifetimeMs) {
    await client.del(key);
    return null;
  }

  const { userId, version, expiresAt } = record.data;
  const [user] = await db.select({
    id: users.id, fullName: users.fullName, email: users.email, role: users.role,
  }).from(users).where(and(
    eq(users.id, userId), eq(users.isActive, true), eq(users.authVersion, version),
  ));
  if (!user) {
    await client.del(key);
    return null;
  }
  // Only extend a still-live key. A concurrent logout must never be undone.
  const remaining = Math.min(idleMs, expiresAt - Date.now());
  if (remaining <= 0 || !(await client.pExpire(key, remaining))) return null;
  return user;
}

export type CurrentUser = NonNullable<Awaited<ReturnType<typeof currentUser>>>;

export async function requireUser(token?: string) {
  const user = await currentUser(token);
  if (!user) throw new AppError("UNAUTHENTICATED");
  return user;
}
