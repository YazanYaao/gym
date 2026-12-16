import "server-only";
import type { NextRequest } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/errors";

export function query(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const values = Object.fromEntries(params);
  if (Object.keys(values).length !== params.size) throw new AppError("INVALID_INPUT");
  return values;
}

export function mutationKey(request: NextRequest) {
  z.strictObject({}).parse(query(request));
  return z.uuid().parse(request.headers.get("Idempotency-Key"));
}
