import { afterEach, test, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { GateView } from "@/app/ui/gate";
import { portalPath } from "@/lib/authorization/portal";
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
test("role landing destinations", () =>
  expect(portalPath).toEqual({ MEMBER: "/member", ADMIN: "/admin", TRAINER: "/trainer" }));
test("copies current token only on demand", async () => {
  const writeText = vi.fn();
  vi.stubGlobal("navigator", { clipboard: { writeText } });
  vi.stubGlobal("fetch", async (url: string) =>
    Response.json(
      url.endsWith("/qr") ? { code: "ACTIVE", ttl: 60, token: "a".repeat(43) } : { rows: [] },
    ),
  );
  render(<GateView mode="pass" name="Test" />);
  const copy = await screen.findByText("Copy token");
  expect(writeText).not.toHaveBeenCalled();
  fireEvent.click(copy);
  expect(await screen.findByText(/Copied/)).toBeTruthy();
  expect(writeText).toHaveBeenCalledWith("a".repeat(43));
  expect(localStorage.length + sessionStorage.length).toBe(0);
});
test("manual scan uses the protected scanner path and clears the input", async () => {
  const token = "b".repeat(43);
  const scan = vi.fn(async () => Response.json({ code: "APPROVED" }));
  vi.stubGlobal("fetch", async (url: string, opts: RequestInit) =>
    url.endsWith("/scan") ? scanWithRequest(url, opts) : Response.json({ rows: [], redis: false }),
  );
  function scanWithRequest(url: string, opts: RequestInit) {
    expect(url).toBe("/api/check-ins/scan");
    expect(opts.headers).toMatchObject({ "x-gym-request": "1" });
    expect(JSON.parse(String(opts.body))).toEqual({ token });
    return scan();
  }
  render(<GateView mode="gate" name="Test" />);
  expect(await screen.findByText("PostgreSQL fallback")).toBeTruthy();
  const field = screen.getByLabelText("Manual entry") as HTMLInputElement;
  fireEvent.change(field, { target: { value: token } });
  fireEvent.click(screen.getByText("Check pass"));
  expect(await screen.findByText("Entry approved")).toBeTruthy();
  expect(field.value).toBe("");
  expect(scan).toHaveBeenCalledTimes(1);
});
