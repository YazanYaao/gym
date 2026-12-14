import { databaseUrl, redisUrl } from "../../lib/validation/config";

export function testConnections(input: Record<string, string | undefined>) {
  const ci = input.GITHUB_ACTIONS === "true";
  const db = new URL(databaseUrl.parse(input.TEST_DATABASE_URL ??
    "postgresql://gym:local_test_only@127.0.0.1:5433/gym_test"));
  const cache = new URL(redisUrl.parse(input.TEST_REDIS_URL ?? "redis://127.0.0.1:6380"));
  if ([db, cache].some(url => url.hostname !== "127.0.0.1" || url.search || url.hash)
      || db.pathname !== "/gym_test" || db.port !== (ci ? "5432" : "5433")
      || cache.port !== (ci ? "6379" : "6380") || cache.pathname !== "") {
    throw new Error("Refusing to run outside the isolated gym test services.");
  }
  return { DATABASE_URL: db.href, REDIS_URL: cache.href };
}
