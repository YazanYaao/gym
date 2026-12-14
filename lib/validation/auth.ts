import { z } from "zod";

export const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(15).max(128),
});

export const registration = credentials.extend({
  fullName: z.string().trim().min(1).max(120).regex(/^[^\p{Cc}]+$/u),
});

export const sessionId = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const sessionRecord = z.strictObject({
  userId: z.uuid(),
  version: z.int().positive(),
  createdAt: z.int().positive(),
  expiresAt: z.int().positive(),
});
