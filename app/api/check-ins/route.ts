import { NextResponse } from "next/server";
import { authRoute } from "@/lib/auth/http";

import { optionalRedis } from "@/lib/services/gate-cache";
import { query } from "@/lib/auth/booking-http";
import { history } from "@/lib/services/gate";

export const GET = authRoute(async (request, token) => {
  const result = await history(token, false, query(request));
  return NextResponse.json({ ...result, redis: (await optionalRedis((c) => c.ping())) === "PONG" });
});
