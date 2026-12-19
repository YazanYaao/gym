import { NextResponse } from "next/server";
import { authRoute, readJson } from "@/lib/auth/http";
import { z } from "zod";

import { issuePass } from "@/lib/services/gate";

export const POST = authRoute(async (request, token) => {
  z.strictObject({}).parse(await readJson(request));
  const result = await issuePass(token, request.headers);
  return NextResponse.json(result, { status: result.code === "ACTIVE" ? 200 : 403 });
});
