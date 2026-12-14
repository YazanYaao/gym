import "server-only";
import { configuration } from "./validation/config";

function readEnvironment() {
  const result = configuration.safeParse(process.env);
  if (!result.success) {
    const keys = result.error.issues.map(issue => issue.path.join("."));
    throw new Error(`Invalid server configuration: ${keys.join(", ")}`);
  }
  const origin = new URL(result.data.APP_ORIGIN);
  if (process.env.NODE_ENV === "production" && origin.protocol !== "https:"
      && !["localhost", "127.0.0.1"].includes(origin.hostname)) {
    throw new Error("APP_ORIGIN must use HTTPS in production");
  }
  return result.data;
}

export const env = readEnvironment();
export const keyPrefix = `${env.REDIS_NAMESPACE}:${process.env.NODE_ENV}`;
