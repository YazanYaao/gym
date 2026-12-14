import "server-only";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { permits, type Permission } from "./policy";

export async function authorize(token: string | undefined, permission: Permission) {
  const user = await requireUser(token);
  if (!permits(user.role, permission)) throw new AppError("FORBIDDEN");
  return user;
}
