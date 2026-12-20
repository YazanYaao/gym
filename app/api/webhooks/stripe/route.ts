import { z } from "zod";
import { readBody } from "@/lib/auth/http";
import { AppError } from "@/lib/errors";
import { configured } from "@/lib/services/renewal";
import { verifyEvent } from "@/lib/services/stripe";
import { fulfill } from "@/lib/services/fulfill";

export async function POST(request: Request) {
  if (!configured()) return new Response(null, { status: 503 });
  let event;
  try {
    const signature = z.string().min(1).max(2048).parse(request.headers.get("stripe-signature"));
    event = verifyEvent(await readBody(request, 262144), signature);
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    await fulfill(event);
    return new Response(null, { status: 200 });
  } catch (error) {
    return new Response(null, {
      status:
        error instanceof z.ZodError || (error instanceof AppError && error.code === "INVALID_INPUT")
          ? 400
          : 503,
    });
  }
}
