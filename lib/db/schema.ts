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
