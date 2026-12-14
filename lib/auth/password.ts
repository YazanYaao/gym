import "server-only";
import { argon2id, hash, verify } from "argon2";
import { randomBytes } from "node:crypto";

export function hashPassword(password: string) {
  return hash(password, {
    type: argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1,
  });
}

let dummyHash: Promise<string> | undefined;
export async function checkPassword(password: string, stored?: string) {
  // Do equivalent password work for unknown accounts.
  const encoded = stored ?? await (dummyHash ??= hashPassword(randomBytes(32).toString("hex")));
  return verify(encoded, password);
}
