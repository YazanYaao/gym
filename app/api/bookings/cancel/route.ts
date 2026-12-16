import { NextResponse } from "next/server";
import { z } from "zod";
import { authRoute, readJson } from "@/lib/auth/http";
import { mutationKey } from "@/lib/auth/booking-http";
import { cancelBooking } from "@/lib/services/bookings";

export const POST = authRoute(async (request, token) => {
  const { bookingId } = z.strictObject({ bookingId: z.uuid() }).parse(await readJson(request));
  return NextResponse.json(await cancelBooking(token, bookingId, mutationKey(request)));
});
