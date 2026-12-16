import { NextResponse } from "next/server";
import { z } from "zod";
import { authRoute } from "@/lib/auth/http";
import { query } from "@/lib/auth/booking-http";
import { listParticipants } from "@/lib/dal/gym";

export const GET = authRoute(async (request, token) => {
  const { classId } = z.strictObject({ classId: z.uuid() }).parse(query(request));
  return NextResponse.json(await listParticipants(token, classId));
});
