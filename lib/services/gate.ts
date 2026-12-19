import "server-only";
import { randomBytes, createHash } from "node:crypto";
import { and, eq, isNull, sql, desc, gt } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/lib/db/client";
import { users, memberships, qrTokens, gateAudit, checkIns } from "@/lib/db/schema";
import { env } from "@/lib/env";
import { durableUser, sessionKey } from "@/lib/auth/session";
import { permits, type Permission } from "@/lib/authorization/policy";
import { AppError } from "@/lib/errors";
import { type Tx, gateLimit, cachedMemberships } from "./gate-cache";

export async function gateActor(token: string | undefined, permission: Permission) {
  const actor = await durableUser(token);
  if (!actor) throw new AppError("UNAUTHENTICATED");
  if (!permits(actor.role, permission)) throw new AppError("FORBIDDEN");
  return actor;
}
async function lockActor(tx: Tx, token: string | undefined, id: string, role: "ADMIN" | "MEMBER") {
  const live = await tx.execute(sql`select u.id from users u join auth_sessions s on u.id=s.user_id
 where u.id=${id} and u.role=${role} and u.is_active and s.digest=${sessionKey(token)}
 and u.auth_version=s.version and least(s.idle_until,s.expires_at)>clock_timestamp()
 for share of u,s`);
  if (!live.rowCount) throw new AppError("UNAUTHENTICATED");
}
const digest = (raw: string) => createHash("sha256").update(raw).digest("hex");
const now = sql`clock_timestamp()`;
const outstanding = and(isNull(qrTokens.revokedAt), isNull(qrTokens.consumedAt));
type Coverage = Pick<typeof memberships.$inferSelect, "status" | "startDate" | "endDate">;
export function eligibility<T extends Coverage>(rows: T[], today: string) {
  const ordered = [...rows].sort((a, b) => b.endDate.localeCompare(a.endDate));
  const current = ordered.filter((m) => m.startDate <= today && m.endDate >= today);
  const active = current.find((m) => m.status === "ACTIVE");
  if (active) return { code: "ACTIVE", membership: active } as const;
  const next = ordered
    .filter((m) => m.startDate > today && m.status === "ACTIVE")
    .sort((a, b) => a.startDate.localeCompare(b.startDate))[0];
  const record = current.find((m) => m.status === "SUSPENDED") ?? current[0] ?? next ?? ordered[0];
  const code = !record
    ? "NO_MEMBERSHIP"
    : record.status === "CANCELLED"
      ? "CANCELLED"
      : record.status === "SUSPENDED"
        ? "FROZEN"
        : record.status === "EXPIRED" || record.endDate < today
          ? "EXPIRED"
          : "NOT_STARTED";
  return { code, membership: record } as const;
}
async function coverage(tx: Tx, id: string) {
  const rows = await tx
    .select()
    .from(memberships)
    .where(eq(memberships.memberId, id))
    .orderBy(memberships.id)
    .for("share");
  const {
    rows: [{ today }],
  } = await tx.execute<{ today: string }>(
    sql`select (clock_timestamp() at time zone 'Asia/Riyadh')::date::text as today`,
  );
  return eligibility(rows, today);
}
async function lockMember(tx: Tx, id: string) {
  const [member] = await tx
    .select({ name: users.fullName, role: users.role, active: users.isActive })
    .from(users)
    .where(eq(users.id, id))
    .for("update");
  return member?.role === "MEMBER" && member.active ? member : null;
}
export async function issuePass(token: string | undefined, headers: Headers) {
  const { id } = await gateActor(token, "pass.issue");
  await gateLimit("issue", id, headers);
  return db.transaction(async (tx) => {
    if (!(await lockMember(tx, id))) throw new AppError("FORBIDDEN");
    await lockActor(tx, token, id, "MEMBER");
    const { code, membership } = await coverage(tx, id);
    await tx
      .update(qrTokens)
      .set({ revokedAt: now })
      .where(and(eq(qrTokens.memberId, id), outstanding));
    if (code !== "ACTIVE") return { code, endDate: membership?.endDate };
    const raw = randomBytes(32).toString("base64url");
    const [pass] = await tx
      .insert(qrTokens)
      .values({
        memberId: id,
        tokenHash: digest(raw),
        expiresAt: sql`clock_timestamp()+${env.QR_TTL_SECONDS}*interval '1 second'`,
      })
      .returning({ expiresAt: qrTokens.expiresAt });
    return {
      code,
      token: raw,
      endDate: membership.endDate,
      expiresAt: pass.expiresAt,
      ttl: env.QR_TTL_SECONDS,
    };
  });
}

const scanInput = z.strictObject({ token: z.string().regex(/^[a-zA-Z0-9_-]{43}$/) });
export async function scanPass(token: string | undefined, input: unknown, headers: Headers) {
  const { id: operatorId } = await gateActor(token, "gate.scan");
  await gateLimit("scan", operatorId, headers);
  const parsed = scanInput.safeParse(input);
  const hash = parsed.success ? digest(parsed.data.token) : null;
  const result = await db.transaction(async (tx) => {
    await lockActor(tx, token, operatorId, "ADMIN");
    async function outcome(
      code:
        | "INVALID_QR"
        | "USED_QR"
        | "EXPIRED_QR"
        | "INACTIVE"
        | "NO_MEMBERSHIP"
        | "CANCELLED"
        | "FROZEN"
        | "EXPIRED"
        | "NOT_STARTED"
        | "DUPLICATE"
        | "APPROVED",
      memberId?: string,
      name?: string,
    ) {
      await tx.insert(gateAudit).values({ operatorId, memberId, outcome: code });
      return { code, name };
    }
    if (!hash) return outcome("INVALID_QR");
    const [owner] = await tx
      .select({ id: qrTokens.memberId })
      .from(qrTokens)
      .where(eq(qrTokens.tokenHash, hash));
    if (!owner || owner.id === operatorId) return outcome("INVALID_QR");
    const member = await lockMember(tx, owner.id);
    const [pass] = await tx
      .select()
      .from(qrTokens)
      .where(and(eq(qrTokens.tokenHash, hash), eq(qrTokens.memberId, owner.id)))
      .for("update");
    if (!pass || pass.revokedAt) return outcome("INVALID_QR");
    if (pass.consumedAt) return outcome("USED_QR", owner.id);
    const {
      rows: [time],
    } = await tx.execute<{ expired: boolean }>(
      sql`select clock_timestamp()>=${pass.expiresAt}::timestamptz as expired`,
    );
    if (time.expired) return outcome("EXPIRED_QR", owner.id);
    if (!member) return outcome("INACTIVE", owner.id);
    const { code, membership } = await coverage(tx, owner.id);
    if (code !== "ACTIVE") return outcome(code, owner.id);
    const [recent] = await tx
      .select({ id: checkIns.id })
      .from(checkIns)
      .where(
        and(
          eq(checkIns.memberId, owner.id),
          gt(
            checkIns.checkedInAt,
            sql`clock_timestamp()-${env.CHECK_IN_COOLDOWN_SECONDS}*interval '1 second'`,
          ),
        ),
      )
      .orderBy(desc(checkIns.checkedInAt))
      .limit(1);
    if (recent) return outcome("DUPLICATE", owner.id, member.name);
    const [consumed] = await tx
      .update(qrTokens)
      .set({ consumedAt: now })
      .where(and(eq(qrTokens.id, pass.id), outstanding, gt(qrTokens.expiresAt, now)))
      .returning({ id: qrTokens.id });
    if (!consumed) return outcome("EXPIRED_QR", owner.id);
    await tx
      .insert(checkIns)
      .values({ memberId: owner.id, membershipId: membership.id, checkedInBy: operatorId });
    return outcome("APPROVED", owner.id, member.name);
  });
  if (["INVALID_QR", "USED_QR", "EXPIRED_QR"].includes(result.code))
    await gateLimit("invalid", operatorId, headers);
  return result;
}

const filters = z
  .strictObject({
    cursor: z.string().max(90).optional(),
    q: z.string().trim().max(100).optional(),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to);
export async function history(token: string | undefined, mine: boolean, input: unknown) {
  const actor = await gateActor(token, mine ? "attendance.own" : "attendance.read");
  const { cursor, q, from, to } = filters.parse(input);
  if (mine && (q || from || to)) throw new AppError("INVALID_INPUT");
  const position = cursor ? z.tuple([z.iso.datetime(), z.uuid()]).parse(cursor.split("_")) : null;
  const at = checkIns.checkedInAt;
  const rows = await db
    .select({ id: checkIns.id, at, name: users.fullName })
    .from(checkIns)
    .innerJoin(users, eq(users.id, checkIns.memberId))
    .where(
      and(
        mine ? eq(checkIns.memberId, actor.id) : undefined,
        q ? sql`strpos(lower(${users.fullName}),lower(${q}))>0` : undefined,
        from ? sql`${at} >= (${from}::date::timestamp at time zone 'Asia/Riyadh')` : undefined,
        to ? sql`${at} < ((${to}::date+1)::timestamp at time zone 'Asia/Riyadh')` : undefined,
        position
          ? sql`(${at},${checkIns.id}) < (${position[0]}::timestamptz,${position[1]}::uuid)`
          : undefined,
      ),
    )
    .orderBy(desc(at), desc(checkIns.id))
    .limit(21);
  const last = rows[19];
  const summary = mine
    ? eligibility(
        await cachedMemberships(actor.id),
        new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" }).format(new Date()),
      )
    : undefined;
  return {
    rows: rows.slice(0, 20),
    cursor: rows.length > 20 ? last.at.toISOString() + "_" + last.id : null,
    status: summary?.code,
    endDate: summary?.membership?.endDate,
  };
}
