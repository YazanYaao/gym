import "server-only";
import { createClient } from "redis";
import { env } from "@/lib/env";

function createConnection() {
  const client = createClient({
    url: env.REDIS_URL,
    disableOfflineQueue: true,
    socket: { connectTimeout: 3000, reconnectStrategy: false },
  });
  client.on("error", () => console.error("Redis connection error"));
  return client;
}

const shared = globalThis as typeof globalThis & {
  gymRedis?: ReturnType<typeof createConnection>;
  gymConnecting?: Promise<unknown>;
};

export async function redis() {
  const client = shared.gymRedis ??= createConnection();
  if (!client.isReady) {
    shared.gymConnecting ??= client.connect().finally(() => {
      shared.gymConnecting = undefined;
    });
    await shared.gymConnecting;
  }
  return client;
}
