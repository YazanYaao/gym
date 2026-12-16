import { NextResponse } from "next/server";
import { authRoute, readJson } from "@/lib/auth/http";
import { mutationKey, query } from "@/lib/auth/booking-http";
import { history } from "@/lib/dal/schedule";
import { bookClass } from "@/lib/services/bookings";

export const GET = authRoute(async (request, token) =>
  NextResponse.json(await history(token, query(request))),
);

export const POST = authRoute(async (request, token) =>
  NextResponse.json(await bookClass(token, await readJson(request), mutationKey(request)), {
    status: 201,
  }),
);
