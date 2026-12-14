import { z } from "zod";
import { authRoute, readJson, sessionResponse } from "@/lib/auth/http";
import { revokeSession } from "@/lib/auth/session";

export const POST = authRoute(async (request, token) => {
  z.strictObject({}).parse(await readJson(request));
  // Idempotent. Only revoke the caller's own cookie, including stale sessions.
  await revokeSession(token);
  return sessionResponse();
});
