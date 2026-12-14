import { NextResponse } from "next/server";
import { authRoute, readJson } from "@/lib/auth/http";
import { registerMember } from "@/lib/services/auth";

export const POST = authRoute(async request => {
  await registerMember(await readJson(request), request.headers);
  return NextResponse.json({ ok: true });
});
