import { NextResponse } from "next/server";
import { authRoute } from "@/lib/auth/http";
import { requireUser } from "@/lib/auth/session";

export const GET = authRoute(async (_request, token) => {
  return NextResponse.json({ user: await requireUser(token) });
});
