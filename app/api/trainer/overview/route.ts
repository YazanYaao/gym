import { NextResponse } from "next/server";
import { authRoute } from "@/lib/auth/http";
import { query } from "@/lib/auth/booking-http";

import { trainerOverview } from "@/lib/dal/schedule";
export const GET = authRoute(async (req, token) => {
  return NextResponse.json(await trainerOverview(token, query(req)));
});
