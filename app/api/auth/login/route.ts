import { authRoute, readJson, sessionResponse } from "@/lib/auth/http";
import { login } from "@/lib/services/auth";

export const POST = authRoute(async (request, previous) => {
  const token = await login(await readJson(request), request.headers, previous);
  return sessionResponse(token);
});
