import { NextResponse } from "next/server";
import { authRoute, readJson } from "@/lib/auth/http";
import { mutationKey } from "@/lib/auth/booking-http";
import { checkout } from "@/lib/services/checkout";
export const POST = authRoute(async (req, token) =>
  NextResponse.json(await checkout(token, await readJson(req), mutationKey(req), req.headers)),
);
