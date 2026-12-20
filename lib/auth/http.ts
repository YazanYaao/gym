import "server-only";
import { Throttled } from "@/lib/services/gate-cache";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { env } from "@/lib/env";
import { AppError, errors } from "@/lib/errors";
import { cookieName, cookieOptions } from "./session";

export function authRoute(
  handler: (request: NextRequest, token?: string) => Promise<NextResponse>,
) {
  return async (request: NextRequest) => {
    // Let Next.js handle its request-time boundary outside application error mapping.
    const token = request.cookies.get(cookieName)?.value;
    try {
      if (request.method !== "GET") {
        const origin = z.literal(env.APP_ORIGIN).safeParse(request.headers.get("origin"));
        const marker = z.literal("1").safeParse(request.headers.get("x-gym-request"));
        if (!origin.success || !marker.success) throw new AppError("FORBIDDEN");
      }
      const response = await handler(request, token);
      response.headers.set("Cache-Control", "private, no-store");
      return response;
    } catch (error) {
      const code =
        error instanceof AppError
          ? error.code
          : error instanceof z.ZodError
            ? "INVALID_INPUT"
            : "SERVICE_ERROR";
      const [status, message] = errors[code];
      if (code === "SERVICE_ERROR")
        console.error(
          request.nextUrl.pathname.startsWith("/api/auth")
            ? "Authentication service error"
            : request.nextUrl.pathname.startsWith("/api/check-ins")
              ? "Gate service error"
              : request.nextUrl.pathname.startsWith("/api/payments")
                ? "Payment service error"
                : "Booking service error",
        );
      return NextResponse.json(
        { error: { code, message } },
        {
          status,
          headers: {
            "Cache-Control": "private, no-store",
            ...(error instanceof Throttled ? { "Retry-After": String(error.seconds) } : {}),
          },
        },
      );
    }
  };
}

export async function readJson(request: NextRequest): Promise<unknown> {
  const type = z.string().regex(/^application\/json(?:\s*;|$)/i);
  if (!type.safeParse(request.headers.get("content-type")).success || !request.body) {
    throw new AppError("INVALID_INPUT");
  }
  try {
    return JSON.parse(await readBody(request, 8192));
  } catch {
    throw new AppError("INVALID_INPUT");
  }
}

export async function readBody(request: Request, limit: number) {
  if (!request.body) throw new AppError("INVALID_INPUT");
  const reader = request.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        await reader.cancel();
        throw new AppError("INVALID_INPUT");
      }
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } catch {
    throw new AppError("INVALID_INPUT");
  }
}

export function sessionResponse(token?: string) {
  const response = NextResponse.json({ ok: true });
  response.cookies.set(cookieName, token ?? "", {
    ...cookieOptions,
    maxAge: token ? cookieOptions.maxAge : 0,
  });
  return response;
}
