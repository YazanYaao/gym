import { NextResponse } from "next/server";
import { authRoute } from "@/lib/auth/http";
import { query } from "@/lib/auth/booking-http";

import { directory } from "@/lib/dal/directory";
export const GET = authRoute(async (req, token) => {
  return NextResponse.json(await directory(token, query(req)));
});
