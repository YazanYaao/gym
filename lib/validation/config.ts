import { z } from "zod";

export const databaseUrl = z.url({ protocol: /^postgres(ql)?$/ }).refine(value => {
  const url = URL.parse(value);
  return Boolean(url?.hostname && url.pathname.length > 1);
}, "Expected a PostgreSQL host and database");
export const redisUrl = z.url({ protocol: /^rediss?$/ })
  .refine(value => Boolean(URL.parse(value)?.hostname), "Expected a Redis host");

export const configuration = z.object({
  DATABASE_URL: databaseUrl,
  REDIS_URL: redisUrl,
  APP_ORIGIN: z.url({ protocol: /^https?$/ }).refine(
    (value) => URL.parse(value)?.origin === value,
    "Expected an origin without a trailing slash",
  ),
  REDIS_NAMESPACE: z.string().regex(/^[a-zA-Z0-9_-]{1,50}$/).default("gym"),
  TRUST_PROXY: z.enum(["true", "false"]).default("false").transform(v => v === "true"),
});
