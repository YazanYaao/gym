// @vitest-environment node
import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, expect, test } from "vitest";
import { eq, inArray, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { NextRequest } from "next/server";
import { POST, GET } from "@/app/api/bookings/route";
import { POST as cancel } from "@/app/api/bookings/cancel/route";
import { GET as eligible } from "@/app/api/classes/eligible/route";
import { GET as roster } from "@/app/api/classes/participants/route";
import { GET as schedule } from "@/app/api/classes/route";
import { cookieName, issueSession, revokeSession } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { db, pool } from "@/lib/db/client";
import { bookingRequests, bookings, gymClasses, memberships, users, type Role } from "@/lib/db/schema";
import { redis } from "@/lib/redis/client";

type Actor = { id: string; token: string };
const actors: Actor[] = [];
const classes: string[] = [];
let members: Actor[], trainer: Actor, admin: Actor;
const startTime = new Date(Date.now() + 86400000);
const day = new Date(+startTime + 10800000).toISOString().slice(0, 10);

async function actor(role: Role) {
  const [user] = await db
    .insert(users)
    .values({
      role,
      fullName: "Booking fixture",
      email: randomUUID() + "@example.org",
      passwordHash: "disabled",
    })
    .returning();
  const result = { id: user.id, token: await issueSession(user.id, user.authVersion) };
  actors.push(result);
  return result;
}

beforeAll(async () => {
  expect((await pool.query("select current_database() as name")).rows[0].name).toBe("gym_test");
  await migrate(db, { migrationsFolder: "drizzle" });
  trainer = await actor("TRAINER");
  admin = await actor("ADMIN");
  members = await Promise.all(Array.from({ length: 10 }, () => actor("MEMBER")));
  await db.insert(memberships).values(
    members.map((m) => ({
      memberId: m.id,
      planName: "Pass",
      startDate: day,
      endDate: day,
    })),
  );
});

afterAll(async () => {
  const ids = actors.map((a) => a.id);
  await db.delete(bookingRequests).where(inArray(bookingRequests.actorId, ids));
  await db.delete(bookings).where(inArray(bookings.classId, classes));
  await db.delete(gymClasses).where(inArray(gymClasses.id, classes));
  await db.delete(memberships).where(inArray(memberships.memberId, ids));
  await db.delete(users).where(inArray(users.id, ids));
  await Promise.all(actors.map((a) => revokeSession(a.token)));
  (await redis()).destroy();
  await pool.end();
});

async function lesson(capacity = 2, cancelled = false, start = startTime) {
  const [row] = await db
    .insert(gymClasses)
    .values({
      trainerId: trainer.id,
      name: "Pilates",
      capacity,
      cancelled,
      startTime: start,
      endTime: new Date(+start + 3600000),
    })
    .returning();
  classes.push(row.id);
  return row.id;
}

function request(a?: Actor, body?: object, key?: string, query = "") {
  return new NextRequest(env.APP_ORIGIN + "/api/bookings" + query, {
    method: body ? "POST" : "GET",
    body: body && JSON.stringify(body),
    headers: {
      origin: env.APP_ORIGIN,
      "content-type": "application/json",
      "x-gym-request": "1",
      ...(a && { cookie: cookieName + "=" + a.token }),
      ...(key && { "idempotency-key": key }),
    },
  });
}
const book = (a: Actor, classId: string, key = randomUUID()) => POST(request(a, { classId }, key));
const release = (a: Actor, bookingId: string, key = randomUUID()) =>
  cancel(request(a, { bookingId }, key));
async function state(id: string) {
  return (
    await db.execute(sql`select capacity, count(b.id)::int as occupied,
    capacity-count(b.id)::int as remaining from gym_classes c left join bookings b
    on c.id=b.class_id and b.status='CONFIRMED' where c.id=${id} group by c.id`)
  ).rows[0];
}

test("ten authenticated contenders, one remaining seat, nine capacity conflicts", async () => {
  const clients = await Promise.all(members.map(() => pool.connect()));
  clients.forEach((client) => client.release());
  expect(new Set(clients).size).toBe(10);
  const id = await lesson(1);
  expect(await state(id)).toMatchObject({ remaining: 1 });
  const results = await Promise.all(members.map((m) => book(m, id)));
  expect(results.filter((r) => r.status === 201)).toHaveLength(1);
  const conflicts = results.filter((r) => r.status === 409);
  expect(conflicts).toHaveLength(9);
  for (const r of conflicts) expect((await r.json()).error.code).toBe("FULL");
  expect(await state(id)).toEqual({ capacity: 1, occupied: 1, remaining: 0 });
});

test("distinct keys cannot double book or release twice", async () => {
  const id = await lesson();
  const [a] = members;
  const replies = await Promise.all([book(a, id), book(a, id)]);
  expect(replies.map((r) => r.status).sort()).toEqual([201, 409]);
  const booking = await replies.find((r) => r.ok)!.json();
  const releases = await Promise.all([release(a, booking.id), release(a, booking.id)]);
  expect(releases.map((r) => r.status).sort()).toEqual([200, 409]);
  expect(await state(id)).toMatchObject({ remaining: 2 });
});

test("concurrent and later retries, payload conflict, operation and actor scope, revocation", async () => {
  const id = await lesson(),
    key = randomUUID();
  const [a, other] = members;
  const results = await Promise.all([book(a, id, key), book(a, id, key)]);
  const original = await results[0].json();
  expect(results.map((r) => r.status)).toEqual([201, 201]);
  expect(await results[1].json()).toEqual(original);
  const conflict = await book(a, await lesson(), key);
  expect(conflict.status).toBe(409);
  expect((await conflict.json()).error.code).toBe("KEY_CONFLICT");
  expect((await book(other, id, key)).status).toBe(201);
  const releases = await Promise.all([release(a, original.id, key), release(a, original.id, key)]);
  expect(releases.map((r) => r.status)).toEqual([200, 200]);
  expect(await (await book(a, id, key)).json()).toEqual(original);
  expect(await state(id)).toMatchObject({ remaining: 1 });
  const token = await issueSession(a.id, 1);
  await revokeSession(token);
  expect((await book({ ...a, token }, id, key)).status).toBe(401);
});

test("booking racing cancellation serializes in either order and replays conflicts", async () => {
  const id = await lesson(1),
    key = randomUUID();
  const [a, b] = members;
  const first = await (await book(a, id)).json();
  const [released, added] = await Promise.all([release(a, first.id), book(b, id, key)]);
  expect(released.status).toBe(200);
  expect([201, 409]).toContain(added.status);
  expect((await book(b, id, key)).status).toBe(added.status);
  expect(await state(id)).toMatchObject({ occupied: added.ok ? 1 : 0 });
});

test("expired dates, suspended memberships, cancelled and past sessions", async () => {
  const a = await actor("MEMBER"),
    id = await lesson(),
    key = randomUUID();
  await db
    .insert(memberships)
    .values({ memberId: a.id, planName: "Old", startDate: "2020-01-01", endDate: "2020-01-01" });
  expect((await book(a, id, key)).status).toBe(403);
  await db
    .update(memberships)
    .set({ endDate: day, status: "SUSPENDED" })
    .where(eq(memberships.memberId, a.id));
  expect((await book(a, id)).status).toBe(403);
  await db.update(memberships).set({ status: "ACTIVE" }).where(eq(memberships.memberId, a.id));
  expect((await book(a, id, key)).status).toBe(403);
  await db
    .update(bookingRequests)
    .set({ expiresAt: new Date(0) })
    .where(eq(bookingRequests.key, key));
  expect((await book(a, id, key)).status).toBe(201);
  expect((await book(a, await lesson(1, true))).status).toBe(409);
  expect((await book(a, await lesson(1, false, new Date(0)))).status).toBe(409);
});

test("protected routes limit queries, ownership, assignment and replay", async () => {
  const id = await lesson(),
    [a, b] = members,
    key = randomUUID();
  expect((await GET(request())).status).toBe(401);
  expect((await GET(request(trainer))).status).toBe(403);
  expect((await book(trainer, id)).status).toBe(403);
  expect((await POST(request(a, { classId: id }))).status).toBe(400);
  expect((await POST(request(a, { classId: id, memberId: b.id }, key))).status).toBe(400);
  const bad = request(a, { classId: id }, key);
  bad.headers.delete("origin");
  expect((await POST(bad)).status).toBe(403);
  const booking = await (await POST(request(admin, { classId: id, memberId: a.id }, key))).json();
  expect((await release(b, booking.id)).status).toBe(404);
  expect((await GET(request(b, undefined, undefined, "?memberId=" + a.id))).status).toBe(400);
  expect((await (await GET(request(a))).json()).items).toContainEqual(
    expect.objectContaining({ id: booking.id }),
  );
  const candidates = (user: Actor) => eligible(request(user, undefined, undefined, "?classId=" + id));
  expect((await candidates(trainer)).status).toBe(403);
  expect((await candidates(a)).status).toBe(403);
  const choices = await (await candidates(admin)).json();
  expect(choices).not.toContainEqual(expect.objectContaining({ id: a.id }));
  expect(choices).toContainEqual({ id: b.id, name: "Booking fixture" });
  const participants = (user: Actor) => roster(request(user, undefined, undefined, "?classId=" + id));
  expect((await participants(a)).status).toBe(403);
  expect(await (await participants(await actor("TRAINER"))).json()).toEqual([]);
  expect(await (await participants(trainer)).json()).toEqual([{ fullName: "Booking fixture" }]);
  expect(await (await schedule(request(a, undefined, undefined, "?day=" + day))).json()).toContainEqual(
    expect.objectContaining({ classId: id, occupied: 1, booked: true }),
  );
  expect((await release(admin, booking.id)).status).toBe(200);
});

test("real PostgreSQL failure after insert rolls back both writes and permits retry", async () => {
  const id = await lesson(),
    key = randomUUID();
  const name = sql.identifier("fail_" + key.replaceAll("-", ""));
  // Only the generated UUID can match this temporary test constraint.
  await db.execute(sql`alter table booking_requests add constraint ${name}
    check (key <> ${sql.raw("'" + key + "'")} or booking_id is null)`);
  try {
    expect((await book(members[0], id, key)).status).toBe(503);
    expect(await state(id)).toMatchObject({ occupied: 0 });
    expect(await db.select().from(bookingRequests).where(eq(bookingRequests.key, key))).toEqual([]);
  } finally {
    await db.execute(sql`alter table booking_requests drop constraint ${name}`);
  }
  expect((await book(members[0], id, key)).status).toBe(201);
});

test("actor throttling bounds writes without sharing a quota across users", async () => {
  const a = await actor("MEMBER"),
    id = await lesson();
  for (let i = 0; i < 60; i++) expect((await book(a, id)).status).toBe(403);
  expect((await book(a, id)).status).toBe(429);
  expect((await book(members[0], id)).status).toBe(201);
});
