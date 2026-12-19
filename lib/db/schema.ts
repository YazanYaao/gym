import { relations, sql } from "drizzle-orm";
import {
  boolean, check, date, index, integer, pgEnum, pgTable, text, timestamp,
  primaryKey, uniqueIndex, uuid, varchar,
} from "drizzle-orm/pg-core";

export const role = pgEnum("user_role", ["ADMIN", "TRAINER", "MEMBER"]);
export type Role = typeof role.enumValues[number];
export const membershipStatus = pgEnum("membership_status", [
  "ACTIVE", "SUSPENDED", "CANCELLED", "EXPIRED",
]);
export const bookingStatus = pgEnum("booking_status", ["CONFIRMED", "CANCELLED"]);

const timestamps = () => ({
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
});

export const users = pgTable("users", {
  id: uuid().primaryKey().defaultRandom(),
  fullName: varchar("full_name", { length: 120 }).notNull(),
  email: varchar({ length: 254 }).notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: role().notNull().default("MEMBER"),
  isActive: boolean("is_active").notNull().default(true),
  eligibilityVersion: integer("eligibility_version").notNull().default(1),
  authVersion: integer("auth_version").notNull().default(1),
  ...timestamps(),
}, t => [
  check("normalized_email", sql`${t.email} = lower(btrim(${t.email})) AND ${t.email} !~ '[[:space:]]' AND ${t.email} <> ''`),
  check("nonblank_full_name", sql`btrim(${t.fullName}) <> ''`),
]);

export const memberships = pgTable("memberships", {
  id: uuid().primaryKey().defaultRandom(),
  memberId: uuid("member_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  planName: varchar("plan_name", { length: 120 }).notNull(),
  startDate: date("start_date").notNull(),
  endDate: date("end_date").notNull(),
  status: membershipStatus().notNull().default("ACTIVE"),
  ...timestamps(),
}, t => [
  check("membership_dates", sql`${t.endDate} >= ${t.startDate}`),
  check("nonblank_plan", sql`btrim(${t.planName}) <> ''`),
  index("membership_member_status_end").on(t.memberId, t.status, t.endDate),
]);

export const gymClasses = pgTable("gym_classes", {
  id: uuid().primaryKey().defaultRandom(),
  trainerId: uuid("trainer_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  name: varchar({ length: 120 }).notNull(),
  description: text(),
  cancelled: boolean().default(false).notNull(),
  capacity: integer().notNull(),
  startTime: timestamp("start_time", { withTimezone: true }).notNull(),
  endTime: timestamp("end_time", { withTimezone: true }).notNull(),
  ...timestamps(),
}, t => [
  check("positive_capacity", sql`${t.capacity} > 0`),
  check("class_times", sql`${t.endTime} > ${t.startTime}`),
  check("nonblank_class_name", sql`btrim(${t.name}) <> ''`),
  index("class_trainer_schedule").on(t.trainerId, t.startTime),
  index("class_schedule").on(t.startTime),
]);

export const bookings = pgTable("bookings", {
  id: uuid().primaryKey().defaultRandom(),
  memberId: uuid("member_id").notNull().references(() => users.id, { onDelete: "restrict" }),
  classId: uuid("class_id").notNull().references(() => gymClasses.id, { onDelete: "restrict" }),
  status: bookingStatus().notNull().default("CONFIRMED"),
  ...timestamps(),
}, t => [
  uniqueIndex("one_confirmed_booking").on(t.memberId, t.classId)
    .where(sql`${t.status} = 'CONFIRMED'`),
  index("booking_member_history").on(t.memberId, t.createdAt),
  index("booking_class_status").on(t.classId, t.status),
]);

export const userRelations = relations(users, ({ many }) => ({
  memberships: many(memberships), classes: many(gymClasses), bookings: many(bookings),
}));
export const membershipRelations = relations(memberships, ({ one }) => ({
  member: one(users, { fields: [memberships.memberId], references: [users.id] }),
}));
export const classRelations = relations(gymClasses, ({ one, many }) => ({
  trainer: one(users, { fields: [gymClasses.trainerId], references: [users.id] }),
  bookings: many(bookings),
}));
export const bookingRelations = relations(bookings, ({ one }) => ({
  member: one(users, { fields: [bookings.memberId], references: [users.id] }),
  gymClass: one(gymClasses, { fields: [bookings.classId], references: [gymClasses.id] }),
}));

export const bookingRequests = pgTable("booking_requests", {
  actorId: uuid("actor_id").notNull().references(() => users.id),
  operation: text().notNull(),
  key: uuid().notNull(),
  fingerprint: varchar({ length: 64 }).notNull(),
  bookingId: uuid("booking_id"),
  failure: text(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull()
    .default(sql`clock_timestamp() + interval '24 hours'`),
}, t => [
  primaryKey({ columns: [t.actorId, t.operation, t.key] }),
  index("request_expiry").on(t.expiresAt),
]);

const instant = (name: string) => timestamp(name, { withTimezone: true, precision: 3 });
const created = () =>
  instant("created_at")
    .notNull()
    .default(sql`clock_timestamp()`);
const member = () =>
  uuid("member_id")
    .notNull()
    .references(() => users.id, { onDelete: "restrict" });

export const qrTokens = pgTable(
  "qr_tokens",
  {
    id: uuid().primaryKey().defaultRandom(),
    memberId: member(),
    tokenHash: varchar("token_hash", { length: 64 }).notNull().unique(),
    expiresAt: instant("expires_at").notNull(),
    consumedAt: instant("consumed_at"),
    revokedAt: instant("revoked_at"),
    createdAt: created(),
  },
  (t) => [
    uniqueIndex("one_outstanding_pass")
      .on(t.memberId)
      .where(sql`${t.consumedAt} is null and ${t.revokedAt} is null`),
    index("qr_cleanup").on(t.expiresAt),
    check("qr_state", sql`${t.consumedAt} IS NULL OR ${t.revokedAt} IS NULL`),
  ],
);
export const checkIns = pgTable(
  "check_ins",
  {
    id: uuid().primaryKey().defaultRandom(),
    memberId: member(),
    membershipId: uuid("membership_id")
      .notNull()
      .references(() => memberships.id, { onDelete: "restrict" }),
    checkedInBy: uuid("checked_in_by")
      .notNull()
      .references(() => users.id),
    checkedInAt: instant("checked_in_at")
      .notNull()
      .default(sql`clock_timestamp()`),
    createdAt: created(),
  },
  (t) => [
    index("attendance_member").on(t.memberId, t.checkedInAt, t.id),
    index("attendance_recent").on(t.checkedInAt, t.id),
  ],
);
export const gateAudit = pgTable("gate_audit_events", {
  id: uuid().primaryKey().defaultRandom(),
  operatorId: uuid("operator_id")
    .notNull()
    .references(() => users.id),
  memberId: uuid("member_id").references(() => users.id),
  outcome: text().notNull(),
  createdAt: created(),
});
export const authSessions = pgTable(
  "auth_sessions",
  {
    digest: text().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    version: integer().notNull(),
    idleUntil: instant("idle_until").notNull(),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [index("session_cleanup").on(t.idleUntil)],
);
export const rateWindows = pgTable(
  "rate_limit_windows",
  {
    key: text().primaryKey(),
    attempts: integer().notNull(),
    expiresAt: instant("expires_at").notNull(),
  },
  (t) => [index("limit_cleanup").on(t.expiresAt)],
);
export const invalidations = pgTable(
  "cache_invalidations",
  {
    memberId: member(),
    version: integer().notNull(),
    createdAt: created(),
  },
  (t) => [primaryKey({ columns: [t.memberId, t.version] })],
);
export const qrRelations = relations(qrTokens, ({ one }) => ({
  member: one(users, { fields: [qrTokens.memberId], references: [users.id] }),
}));
export const attendanceRelations = relations(checkIns, ({ one }) => ({
  member: one(users, {
    fields: [checkIns.memberId],
    references: [users.id],
    relationName: "visitor",
  }),
  operator: one(users, {
    fields: [checkIns.checkedInBy],
    references: [users.id],
    relationName: "operator",
  }),
  membership: one(memberships, { fields: [checkIns.membershipId], references: [memberships.id] }),
}));
