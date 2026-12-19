import { NextResponse } from "next/server";
import { authRoute, readJson } from "@/lib/auth/http";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { scanPass } from "@/lib/services/gate";

export const POST = authRoute(async (request, token) => {
  const input = await readJson(request).catch((error) => {
    if (error instanceof AppError || error instanceof z.ZodError) return null;
    throw error;
  });
  const result = await scanPass(token, input, request.headers);
  return NextResponse.json(result, {
    status:
      result.code === "APPROVED"
        ? 200
        : result.code === "DUPLICATE" || result.code === "USED_QR"
          ? 409
          : 422,
  });
});
