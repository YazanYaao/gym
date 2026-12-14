// @vitest-environment node
import { expect, test } from "vitest";
import { registration } from "@/lib/validation/auth";
import { configuration } from "@/lib/validation/config";
import { permits, type Permission } from "@/lib/authorization/policy";
import { testConnections } from "../support/connections";

const account = {
  fullName: "  Gym Member  ", email: " MEMBER@Example.org ", password: " A valid passphrase ",
};

test("normalize names and emails, preserve password whitespace, reject extra properties", () => {
  expect(registration.parse(account)).toEqual({
    fullName: "Gym Member", email: "member@example.org", password: account.password,
  });
  for (const invalid of [
    { fullName: " " }, { email: "invalid" }, { role: "ADMIN" }, { isActive: true },
    { password: "short" }, { password: "a".repeat(129) }, { fullName: "a".repeat(121) },
  ]) {
    expect(registration.safeParse({ ...account, ...invalid }).success).toBe(false);
  }
});

test("configuration rejects invalid URLs and test connections never fall back to dev", () => {
  const local = testConnections({ DATABASE_URL: "postgresql://localhost/gym_dev" });
  expect(local.DATABASE_URL).toContain("/gym_test");
  expect(() => testConnections({ TEST_DATABASE_URL: "postgresql://127.0.0.1:5433/gym_dev" })).toThrow();
  expect(() => testConnections({ TEST_REDIS_URL: "redis://127.0.0.1:6379" })).toThrow();
  expect(() => testConnections({ TEST_DATABASE_URL: local.DATABASE_URL + "?host=other" })).toThrow();
  const good = { ...local, APP_ORIGIN: "http://localhost:3001" };
  expect(configuration.safeParse(good).success).toBe(true);
  for (const invalid of [
    { APP_ORIGIN: "https://example.org/path" }, { DATABASE_URL: "http://localhost" },
    { REDIS_URL: "" }, { TRUST_PROXY: "yes" }, { DATABASE_URL: "postgresql://localhost" },
    { DATABASE_URL: "not-a-url" }, { REDIS_URL: "redis:missing-host" }, { APP_ORIGIN: "" },
  ]) expect(configuration.safeParse({ ...good, ...invalid }).success).toBe(false);
});

const matrix: [Permission, boolean, boolean][] = [
  ["users.manage", false, false], ["memberships.manage", false, false],
  ["memberships.read", false, true], ["classes.manage", false, false],
  ["classes.read", true, true], ["participants.read", true, false],
  ["bookings.read", false, true], ["bookings.create", false, true],
  ["bookings.cancel", false, true],
];

test.each(matrix)("role policy for %s", (operation, trainer, member) => {
  expect(permits("ADMIN", operation)).toBe(true);
  expect(permits("TRAINER", operation)).toBe(trainer);
  expect(permits("MEMBER", operation)).toBe(member);
});

test("unspecified operations are denied even to admins", () => {
  expect(permits("ADMIN", "unknown" as Permission)).toBe(false);
});
