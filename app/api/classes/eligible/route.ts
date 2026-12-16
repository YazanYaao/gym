import { NextResponse } from "next/server";
import { authRoute } from "@/lib/auth/http";
import { query } from "@/lib/auth/booking-http";
import { bookingMembers } from "@/lib/dal/schedule";

export const GET = authRoute(async (request, token) =>
  NextResponse.json(await bookingMembers(token, query(request))),
);
