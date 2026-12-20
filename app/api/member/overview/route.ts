import { NextResponse } from "next/server";
import { authRoute } from "@/lib/auth/http";
import { query } from "@/lib/auth/booking-http";
import { z } from "zod";
import { overview } from "@/lib/services/renewal";
export const GET = authRoute(async (req, token) => {
  z.strictObject({}).parse(query(req));
  return NextResponse.json(await overview(token));
});
