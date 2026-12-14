import "server-only";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { env } from "@/lib/env";
import * as schema from "./schema";

const shared = globalThis as typeof globalThis & { gymPool?: Pool };

function createPool() {
  const pool = new Pool({
    connectionString: env.DATABASE_URL, max: 10,
    connectionTimeoutMillis: 5000, statement_timeout: 10000,
  });
  pool.on("error", () => console.error("PostgreSQL connection error"));
  return pool;
}

export const pool = shared.gymPool ??= createPool();
export const db = drizzle(pool, { schema });
