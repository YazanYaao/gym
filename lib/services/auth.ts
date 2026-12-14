import "server-only";
import { eq } from "drizzle-orm";
import { checkPassword, hashPassword } from "@/lib/auth/password";
import { limitAttempts } from "@/lib/auth/rate-limit";
import { issueSession } from "@/lib/auth/session";
import { db } from "@/lib/db/client";
import { users } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import { credentials, registration } from "@/lib/validation/auth";

export async function registerMember(input: unknown, headers: Headers) {
  const { email, fullName, password } = registration.parse(input);
  await limitAttempts("register", email, headers);
  const passwordHash = await hashPassword(password);
  await db.insert(users).values({ email, fullName, passwordHash, role: "MEMBER" })
    .onConflictDoNothing({ target: users.email });
}

export async function login(input: unknown, headers: Headers, previous?: string) {
  const { email, password } = credentials.parse(input);
  await limitAttempts("login", email, headers);
  const [user] = await db.select({
    id: users.id, isActive: users.isActive,
    passwordHash: users.passwordHash, version: users.authVersion,
  }).from(users).where(eq(users.email, email));
  const valid = await checkPassword(password, user?.passwordHash);
  if (!user?.isActive || !valid) throw new AppError("INVALID_LOGIN");
  return issueSession(user.id, user.version, previous);
}
