import type { Role } from "@/lib/db/schema";

const permissions = {
  "payments.own": ["MEMBER"],
  "directory.read": ["ADMIN"],
  "trainer.read": ["TRAINER"],
  "pass.issue": ["MEMBER"],
  "attendance.own": ["MEMBER"],
  "attendance.read": ["ADMIN"],
  "gate.scan": ["ADMIN"],
  "users.manage": ["ADMIN"],
  "memberships.manage": ["ADMIN"],
  "memberships.read": ["ADMIN", "MEMBER"],
  "classes.manage": ["ADMIN"],
  "classes.read": ["ADMIN", "TRAINER", "MEMBER"],
  "participants.read": ["ADMIN", "TRAINER"],
  "bookings.read": ["ADMIN", "MEMBER"],
  "bookings.create": ["ADMIN", "MEMBER"],
  "bookings.cancel": ["ADMIN", "MEMBER"],
} as const satisfies Record<string, readonly Role[]>;

export type Permission = keyof typeof permissions;

export function permits(role: Role, permission: Permission) {
  if (!Object.hasOwn(permissions, permission)) return false;
  const roles: readonly Role[] = permissions[permission];
  return roles.includes(role);
}
