// @vitest-environment node
import { createHash, randomUUID } from "node:crypto";
import { afterAll, beforeAll, describe, expect, test, vi } from "vitest";
import { eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { POST as register } from "@/app/api/auth/register/route";
import { POST as login } from "@/app/api/auth/login/route";
import { POST as logout } from "@/app/api/auth/logout/route";
import { GET as me } from "@/app/api/auth/me/route";
import { cookieName, currentUser, idleMs, issueSession, lifetimeMs } from "@/lib/auth/session";
import { checkPassword, hashPassword } from "@/lib/auth/password";
import { env, keyPrefix } from "@/lib/env";
import { db, pool } from "@/lib/db/client";
import { bookings, gymClasses, memberships, users, type Role } from "@/lib/db/schema";
import * as cache from "@/lib/redis/client";
import { bookClass, cancelBooking } from "@/lib/services/bookings";
import { changeMembershipStatus, createMembership, saveClass, updateAccountAccess } from "@/lib/dal/admin";
import { listBookings, listClasses, listMemberships, listParticipants } from "@/lib/dal/gym";

const password = "A private test passphrase!";
function newEmail() {
  return `${randomUUID()}@example.org`;
}

function request(body?: object, token?: string, origin = env.APP_ORIGIN, marker = "1") {
  return new NextRequest(env.APP_ORIGIN + "/api/auth", {
    method: body ? "POST" : "GET",
    headers: {
      "Content-Type": "application/json", origin, "x-gym-request": marker,
      ...(token ? { cookie: `${cookieName}=${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
}

const migrationConfig = { migrationsFolder: "drizzle" };
let migrated = false;
let passwordHash: string;

beforeAll(async () => {
  const identity = await pool.query("SELECT current_database() AS name");
  expect(identity.rows[0].name).toBe("gym_test");
  expect(keyPrefix).toMatch(/^gym-test-[\da-f-]+:test$/);
  await migrate(db, migrationConfig);
  migrated = true;
  passwordHash = await hashPassword(password);
});

afterAll(async () => {
  await pool.end();
  if (migrated) (await cache.redis()).destroy();
});

async function fixture(role: Role, fullName = "Test Person") {
  const [user] = await db.insert(users).values({
    email: newEmail(), fullName, passwordHash, role,
  }).returning();
  const token = await issueSession(user.id, user.authVersion);
  return { ...user, token };
}

function classDetails(trainerId: string, capacity = 2) {
  const day = new Date(Date.now() + 7 * 86400000);
  day.setUTCHours(22, 0, 0, 0);
  return {
    name: "Strength", description: null, trainerId, capacity,
    startTime: day.toISOString(), endTime: new Date(day.getTime() + 3600000).toISOString(),
  };
}

function membershipFor(memberId: string, startTime: string) {
  const day = new Date(Date.parse(startTime) + 3 * 3600000).toISOString().slice(0, 10);
  return { memberId, planName: "Day pass", startDate: day, endDate: day };
}

describe("infrastructure and constraints", () => {
  test("PostgreSQL migrations are repeatable and Redis responds", async () => {
    await migrate(db, migrationConfig);
    expect((await db.execute(sql`SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations`))
      .rows[0].n).toBeGreaterThanOrEqual(2);
    expect(await (await cache.redis()).ping()).toBe("PONG");
  });

  test("rejects invalid dates, times, capacities, foreign keys, role assignments and noncanonical emails", async () => {
    const trainer = await fixture("TRAINER");
    const member = await fixture("MEMBER");
    const pass = membershipFor(member.id, new Date().toISOString());
    await expect(db.insert(memberships).values({ ...pass, endDate: "2000-01-01" }))
      .rejects.toMatchObject({ cause: { code: "23514" } });
    const details = classDetails(trainer.id);
    const base = { ...details, startTime: new Date(details.startTime), endTime: new Date(details.endTime) };
    for (const changes of [{ capacity: 0 }, { endTime: base.startTime }, { trainerId: member.id }]) {
      await expect(db.insert(gymClasses).values({ ...base, ...changes }))
        .rejects.toMatchObject({ cause: { code: "23514" } });
    }
    await expect(db.insert(bookings).values({ memberId: member.id, classId: randomUUID() }))
      .rejects.toMatchObject({ cause: { code: "23503" } });
    await expect(db.insert(users).values({ fullName: "Test", email: newEmail().toUpperCase(), passwordHash }))
      .rejects.toMatchObject({ cause: { code: "23514" } });
    await db.insert(memberships).values(pass);
    const constraints = await pool.query(
      "SELECT confdeltype FROM pg_constraint WHERE contype = 'f' AND conrelid IN ('memberships'::regclass, 'bookings'::regclass, 'gym_classes'::regclass)",
    );
    expect(constraints.rows.map(row => row.confdeltype)).toEqual(["r", "r", "r", "r"]);
  });
});

describe("authentication routes", () => {
  test("normalizes unique registrations, stores Argon2id, rotates and revokes sessions", async () => {
    const email = newEmail();
    const credentials = { email, password };
    const account = { ...credentials, fullName: "Test Member" };
    const result = await register(request({ ...account, email: email.toUpperCase() }));
    expect(result.status).toBe(200);
    expect(result.headers.has("set-cookie")).toBe(false);
    expect(await (await register(request(account))).json()).toEqual(await result.json());
    const rows = await db.select().from(users).where(eq(users.email, email));
    expect(rows).toHaveLength(1);
    const [user] = rows;
    expect(user.role).toBe("MEMBER");
    expect(user.passwordHash).toMatch(/^\$argon2id\$/);
    expect(await checkPassword(password, user.passwordHash)).toBe(true);
    expect(await checkPassword(password + "x", user.passwordHash)).toBe(false);

    const signedIn = await login(request(credentials));
    expect(signedIn.status).toBe(200);
    const first = signedIn.cookies.get(cookieName)!;
    expect(first).toMatchObject({ httpOnly: true, path: "/", sameSite: "lax", maxAge: lifetimeMs / 1000 });
    expect(first.value).toMatch(/^[\w-]{43}$/);
    expect(await signedIn.json()).toEqual({ ok: true });
    const second = (await login(request(credentials, first.value))).cookies.get(cookieName)!;
    expect(second.value).not.toBe(first.value);
    expect((await me(request(undefined, first.value))).status).toBe(401);
    const profile = await me(request(undefined, second.value));
    expect(profile.headers.get("cache-control")).toContain("no-store");
    expect(await profile.json()).toEqual({
      user: { id: user.id, email, fullName: account.fullName, role: "MEMBER" },
    });
    const out = await logout(request({}, second.value));
    expect(out.cookies.get(cookieName)?.maxAge).toBe(0);
    expect((await me(request(undefined, second.value))).status).toBe(401);
    expect((await logout(request({}))).status).toBe(200);
  });

  test("all mutations require the configured origin and request header", async () => {
    for (const route of [register, login, logout]) {
      expect((await route(request({}, undefined, "https://unrelated.example"))).status).toBe(403);
      expect((await route(request({}, undefined, env.APP_ORIGIN, ""))).status).toBe(403);
    }
    const account = { email: newEmail(), fullName: "Person", password };
    expect((await register(request({ ...account, role: "ADMIN" }))).status).toBe(400);
    expect((await register(request({ ...account, fullName: "a".repeat(9000) }))).status).toBe(400);
    expect((await me(request())).status).toBe(401);
  });

  test("fails closed on session storage errors and returns no internal diagnostics", async () => {
    const member = await fixture("MEMBER");
    const failure = vi.spyOn(cache, "redis").mockRejectedValueOnce(new Error("private details"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const result = await me(request(undefined, member.token));
      expect(result.status).toBe(503);
      expect(await result.json()).toEqual({
        error: { code: "SERVICE_ERROR", message: "Service temporarily unavailable." },
      });
      expect(log).toHaveBeenCalledWith("Authentication service error");
    } finally {
      failure.mockRestore();
      log.mockRestore();
    }
  });

  test("inactive, unknown and incorrect logins return the same safe response", async () => {
    const user = await fixture("MEMBER");
    const invalid = await login(request({ email: user.email, password: password + "x" }));
    await db.update(users).set({ isActive: false }).where(eq(users.id, user.id));
    const inactive = await login(request({ email: user.email, password }));
    const unknown = await login(request({ email: newEmail(), password }));
    for (const result of [invalid, inactive, unknown]) {
      expect(result.status).toBe(401);
      expect(result.cookies.get(cookieName)).toBeUndefined();
      expect((await result.json()).error.code).toBe("INVALID_LOGIN");
    }
    await db.update(users).set({ isActive: true }).where(eq(users.id, user.id));
    expect(await currentUser(user.token)).toBeNull();
  });

  test("Redis imposes idle and absolute limits and discards invalid records", async () => {
    const { token } = await fixture("MEMBER");
    const key = `${keyPrefix}:session:${createHash("sha256").update(token).digest("hex")}`;
    const client = await cache.redis();
    const raw = (await client.get(key))!;
    expect(raw).not.toContain(token);
    const record = JSON.parse(raw);
    expect(record.expiresAt - record.createdAt).toBe(lifetimeMs);
    expect(await client.pTTL(key)).toBeGreaterThan(idleMs - 30000);
    await client.set(key, JSON.stringify({ ...record, expiresAt: Date.now() + 30000 }), { EX: 60 });
    expect(await currentUser(token)).toBeTruthy();
    expect(await client.pTTL(key)).toBeLessThanOrEqual(30000);
    await client.pExpire(key, 1);
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(await currentUser(token)).toBeNull();
    for (const value of ["invalid", JSON.stringify({ ...record, expiresAt: Date.now() - 1 })]) {
      await client.set(key, value, { EX: 60 });
      expect(await currentUser(token)).toBeNull();
      expect(await client.exists(key)).toBe(0);
    }
  });

  test("rate limits normalized registration and login attempts", async () => {
    const email = newEmail();
    const account = { email, fullName: "Person", password };
    for (let i = 0; i < 3; i++) expect((await register(request(account))).status).toBe(200);
    expect((await register(request({ ...account, email: email.toUpperCase() }))).status).toBe(429);
    for (let i = 0; i < 10; i++) {
      expect((await login(request({ email, password: password + "x" }))).status).toBe(401);
    }
    expect((await login(request({ email, password }))).status).toBe(429);
  });
});

describe("authorization and concurrent bookings", () => {
  test("only admins change access and a role change revokes all previous sessions", async () => {
    const admin = await fixture("ADMIN");
    const member = await fixture("MEMBER");
    const otherSession = await issueSession(member.id, member.authVersion);
    const change = { id: member.id, isActive: true, role: "TRAINER" };
    await expect(updateAccountAccess(member.token, change)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateAccountAccess(undefined, change)).rejects.toMatchObject({ code: "UNAUTHENTICATED" });
    expect(await updateAccountAccess(admin.token, change)).toEqual(change);
    expect(await currentUser(member.token)).toBeNull();
    expect(await currentUser(otherSession)).toBeNull();
    const [updated] = await db.select().from(users).where(eq(users.id, member.id));
    expect(updated.authVersion).toBe(member.authVersion + 1);
    expect(updated.updatedAt.getTime()).toBeGreaterThanOrEqual(member.updatedAt.getTime());
  });

  test("member and trainer queries scope rows, rosters and mutations to their owners", async () => {
    const admin = await fixture("ADMIN");
    const trainer = await fixture("TRAINER");
    const otherTrainer = await fixture("TRAINER");
    const member = await fixture("MEMBER", "Class Participant");
    const other = await fixture("MEMBER");
    const details = classDetails(trainer.id);
    const gymClass = await saveClass(admin.token, details);
    const classId = gymClass.id;
    const input = membershipFor(member.id, details.startTime);
    await expect(createMembership(member.token, input)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(saveClass(trainer.token, details)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(bookClass(member.token, { classId })).rejects.toMatchObject({ code: "MEMBERSHIP_REQUIRED" });
    const pass = await createMembership(admin.token, input);
    await changeMembershipStatus(admin.token, { id: pass.id, status: "SUSPENDED" });
    await expect(bookClass(member.token, { classId })).rejects.toMatchObject({ code: "MEMBERSHIP_REQUIRED" });
    await changeMembershipStatus(admin.token, { id: pass.id, status: "ACTIVE" });
    expect((await listMemberships(member.token)).map(m => m.id)).toEqual([pass.id]);
    expect(await listMemberships(other.token)).toEqual([]);
    await expect(listMemberships(trainer.token)).rejects.toMatchObject({ code: "FORBIDDEN" });
    expect(await listClasses(member.token)).toContainEqual(gymClass);
    expect(await listClasses(trainer.token)).toEqual([gymClass]);
    expect(await listClasses(otherTrainer.token)).toEqual([]);
    await expect(bookClass(other.token, { classId, memberId: member.id })).rejects.toThrow();
    await expect(bookClass(trainer.token, { classId })).rejects.toMatchObject({ code: "FORBIDDEN" });
    const booking = await bookClass(member.token, { classId });
    expect(await listBookings(member.token)).toMatchObject([booking]);
    expect(await listBookings(other.token)).toEqual([]);
    expect(await listBookings(admin.token)).toContainEqual(expect.objectContaining(booking));
    expect(await listParticipants(trainer.token, classId)).toEqual([{ fullName: member.fullName }]);
    expect(await listParticipants(otherTrainer.token, classId)).toEqual([]);
    await expect(listParticipants(member.token, classId)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(cancelBooking(other.token, booking.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(bookClass(member.token, { classId })).rejects.toMatchObject({ code: "UNAVAILABLE" });
    await expect(db.insert(bookings).values({ memberId: member.id, classId }))
      .rejects.toMatchObject({ cause: { code: "23505" } });
    const joined = await db.query.bookings.findFirst({
      where: eq(bookings.id, booking.id),
      with: { member: { columns: { id: true } }, gymClass: { columns: { id: true } } },
    });
    expect(joined?.member.id).toBe(member.id);
    expect(joined?.gymClass.id).toBe(classId);
    expect((await cancelBooking(member.token, booking.id)).status).toBe("CANCELLED");
    expect(await listParticipants(trainer.token, classId)).toEqual([]);
    const replacement = await bookClass(admin.token, { classId, memberId: member.id });
    expect(replacement.id).not.toBe(booking.id);
    expect((await cancelBooking(admin.token, replacement.id)).status).toBe("CANCELLED");
  });

  test("two members competing for the final seat cannot exceed capacity", async () => {
    const trainer = await fixture("TRAINER");
    const admin = await fixture("ADMIN");
    const members = [await fixture("MEMBER"), await fixture("MEMBER")];
    const details = classDetails(trainer.id, 1);
    const { id: classId } = await saveClass(admin.token, details);
    for (const member of members) {
      await createMembership(admin.token, membershipFor(member.id, details.startTime));
    }
    const attempts = await Promise.allSettled(members.map(m => bookClass(m.token, { classId })));
    expect(attempts.filter(a => a.status === "fulfilled")).toHaveLength(1);
    expect(attempts.find(a => a.status === "rejected")?.reason).toMatchObject({ code: "FULL" });
    expect(await listParticipants(trainer.token, classId)).toHaveLength(1);
    expect((await listClasses(members[0].token)).some(c => c.id === classId)).toBe(false);
  });

  test("admins cannot reduce capacity below current bookings or move a booked class", async () => {
    const admin = await fixture("ADMIN");
    const trainer = await fixture("TRAINER");
    const details = classDetails(trainer.id);
    const { id } = await saveClass(admin.token, details);
    for (const member of [await fixture("MEMBER"), await fixture("MEMBER")]) {
      await createMembership(admin.token, membershipFor(member.id, details.startTime));
      await bookClass(member.token, { classId: id });
    }
    await expect(saveClass(admin.token, { ...details, id, capacity: 1 }))
      .rejects.toMatchObject({ code: "UNAVAILABLE" });
    const earlier = new Date(Date.parse(details.startTime) - 60000).toISOString();
    await expect(saveClass(admin.token, { ...details, id, startTime: earlier }))
      .rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect((await saveClass(admin.token, { ...details, id, capacity: 3 })).capacity).toBe(3);
  });

  test("class date is evaluated in Riyadh and classes already started are unavailable", async () => {
    const admin = await fixture("ADMIN");
    const trainer = await fixture("TRAINER");
    const member = await fixture("MEMBER");
    const details = classDetails(trainer.id);
    const dayBefore = details.startTime.slice(0, 10);
    await createMembership(admin.token, {
      memberId: member.id, planName: "Pass", startDate: dayBefore, endDate: dayBefore,
    });
    const future = await saveClass(admin.token, details);
    await expect(bookClass(member.token, { classId: future.id })).rejects.toMatchObject({ code: "MEMBERSHIP_REQUIRED" });
    const past = await saveClass(admin.token, {
      ...details, startTime: "2020-01-01T08:00:00Z", endTime: "2020-01-01T09:00:00Z",
    });
    await expect(bookClass(member.token, { classId: past.id })).rejects.toMatchObject({ code: "UNAVAILABLE" });
    expect((await listClasses(member.token)).some(c => c.id === past.id)).toBe(false);
  });
});
