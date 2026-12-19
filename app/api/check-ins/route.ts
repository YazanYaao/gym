import { NextResponse } from "next/server";
import { authRoute } from "@/lib/auth/http";

import { history } from "@/lib/services/gate";

export const GET = authRoute(async (request, token) => {
  return NextResponse.json(
    await history(token, false, Object.fromEntries(request.nextUrl.searchParams)),
  );
});
