import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { env, keyPrefix } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { redis } from "@/lib/redis/client";

const countAttempt = `
  local n = redis.call('INCR', KEYS[1])
  if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
  return n
`;

export async function limitAttempts(
  operation: "register" | "login", email: string, headers: Headers,
) {
  const client = await redis();
  const limit = async (scope: string, identifier: string, maximum: number, seconds = 900) => {
    const digest = createHash("sha256").update(identifier).digest("hex");
    const n = await client.eval(countAttempt, {
      keys: [`${keyPrefix}:limit:${operation}:${scope}:${digest}`],
      arguments: [String(seconds)],
    });
    if (Number(n) > maximum) throw new AppError("TOO_MANY_REQUESTS");
  };

  if (env.TRUST_PROXY) {
    const ip = z.union([z.ipv4(), z.ipv6()]).safeParse(headers.get("x-real-ip"));
    if (!ip.success) throw new AppError("FORBIDDEN");
    await limit("network", ip.data, operation === "register" ? 10 : 50);
  } else {
    // Bound hashing work across distinct accounts when no trusted IP is available.
    await limit("service", "all", operation === "register" ? 30 : 120, 60);
  }
  await limit("account", email, operation === "register" ? 3 : 10);
}

export async function limitBookingAttempts(actorId:string) {
  const digest=createHash("sha256").update(actorId).digest("hex");
  const n=await (await redis()).eval(countAttempt,{
    keys:[keyPrefix+":limit:bookings:"+digest],arguments:["60"],
  });
  if(Number(n)>60)throw new AppError("TOO_MANY_REQUESTS");
}
