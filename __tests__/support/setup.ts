import { randomUUID } from "node:crypto";
import { testConnections } from "./connections";

Object.assign(process.env, testConnections(process.env), {
  APP_ORIGIN: "http://localhost:3001",
  REDIS_NAMESPACE: "gym-test-" + randomUUID(),
  TRUST_PROXY: "false",
});
