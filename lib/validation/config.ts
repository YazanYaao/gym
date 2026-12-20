import { z } from "zod";

export const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).refine((value) => {
  const url = URL.parse(value);
  return Boolean(url?.hostname && url.pathname.length > 1);
}, "Expected a PostgreSQL host and database");
export const redisUrl = z
  .url({ protocol: /^rediss?$/ })
  .refine((value) => Boolean(URL.parse(value)?.hostname), "Expected a Redis host");

export const configuration = z.object({
  QR_TTL_SECONDS: z.coerce.number().int().min(10).max(120).default(60),
  STRIPE_SECRET_KEY: z.string().regex(/^sk_test_[a-zA-Z0-9]+$/).optional(),
  STRIPE_WEBHOOK_SECRET: z.string().regex(/^whsec_[a-zA-Z0-9]+$/).optional(),
  RENEWAL_AMOUNT: z.coerce.number().int().min(200).max(99999999).default(15000),
  RENEWAL_DAYS: z.coerce.number().int().min(1).max(365).default(30),
  CHECK_IN_COOLDOWN_SECONDS: z.coerce.number().int().min(1).max(86400).default(300),
  MEMBERSHIP_CACHE_SECONDS: z.coerce.number().int().min(1).max(3600).default(300),
  QR_LIMIT: z.coerce.number().int().positive().default(12),
  SCAN_LIMIT: z.coerce.number().int().positive().default(180),
  INVALID_QR_LIMIT: z.coerce.number().int().positive().default(30),
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  APP_ORIGIN: z
    .url({ protocol: /^https?$/ })
    .refine(
      (value) => URL.parse(value)?.origin === value,
      "Expected an origin without a trailing slash",
    ),
  REDIS_NAMESPACE: z
    .string()
    .regex(/^[a-zA-Z0-9_-]{1,50}$/)
    .default("gym"),
  TRUST_PROXY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
});
