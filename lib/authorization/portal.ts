import type { Role } from "@/lib/db/schema";
export const portalPath = {
  ADMIN: "/admin",
  TRAINER: "/trainer",
  MEMBER: "/member",
} as const satisfies Record<Role, string>;
