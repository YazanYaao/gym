import { NextResponse } from "next/server";
import { z } from "zod";
import { authRoute } from "@/lib/auth/http";
import { query } from "@/lib/auth/booking-http";
import { payment } from "@/lib/services/renewal";
import { gateActor } from "@/lib/services/gate";
import { gateLimit } from "@/lib/services/gate-cache";
export const GET = authRoute(async (req, token) => {
  const actor = await gateActor(token, "payments.own");
  await gateLimit("payment", actor.id, req.headers);
  z.strictObject({}).parse(query(req));
  const id = z.uuid().parse(req.nextUrl.pathname.split("/").at(-1));
  return NextResponse.json(await payment(token, id));
});
