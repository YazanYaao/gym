import { afterEach, expect, test, vi } from "vitest";
import { cleanup, fireEvent, render, screen, act } from "@testing-library/react";
import { GateView } from "@/app/ui/gate";
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const empty = () => Response.json({ rows: [] });
test("pass loads, refreshes before expiration and reports suspension", async () => {
  vi.useFakeTimers();
  const qr = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ token: "test", code: "ACTIVE", ttl: 30 }))
    .mockResolvedValueOnce(Response.json({ code: "FROZEN" }));
  vi.stubGlobal("fetch", async (url: string) => (url.endsWith("/qr") ? qr() : empty()));
  render(<GateView mode="pass" name="Test" />);
  expect(screen.getByText("Preparing your pass…")).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(100);
  });
  expect(screen.getByText("No check-ins yet.")).toBeTruthy();
  expect(screen.getByText("Refresh pass")).toBeTruthy();
  await act(async () => {
    await vi.advanceTimersByTimeAsync(25000);
  });
  expect(qr).toHaveBeenCalledTimes(2);
  expect(screen.getByText("Membership frozen")).toBeTruthy();
});
test.each(["NotAllowedError", "NotFoundError"])("camera failure %s", async (name) => {
  vi.stubGlobal("fetch", async () => empty());
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async () => {
        throw Object.assign(new Error(), { name });
      },
    },
  });
  render(<GateView mode="gate" name="Test" />);
  fireEvent.click(screen.getByText("Start camera"));
  expect(
    await screen.findByText(
      name === "NotAllowedError" ? /Permission denied/ : /Camera unavailable/,
    ),
  ).toBeTruthy();
});
test("attendance error can be retried", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValueOnce(new Error()).mockResolvedValueOnce(empty()));
  render(<GateView mode="attendance" name="Test" />);
  fireEvent.click(await screen.findByText("Retry"));
  expect(await screen.findByText(/No check-ins/)).toBeTruthy();
});

vi.mock("@zxing/browser", () => ({
  BrowserQRCodeReader: class {
    decodeFromCanvas() {
      return { getText: () => "a".repeat(43) };
    }
  },
}));
test.each([
  ["APPROVED", "Entry approved"],
  ["INVALID_QR", "Invalid QR code"],
  ["DUPLICATE", "Already checked in"],
])("camera feedback %s suppresses repeated frames", async (code, label) => {
  const stop = vi.fn();
  const submit = vi.fn(async () => Response.json({ code }));
  vi.stubGlobal("fetch", async (url: string) => (url.endsWith("/scan") ? submit() : empty()));
  vi.stubGlobal("navigator", {
    mediaDevices: {
      getUserMedia: async () => ({ getTracks: () => [{ stop }] }),
      enumerateDevices: async () => [],
    },
  });
  vi.spyOn(HTMLMediaElement.prototype, "play").mockResolvedValue();
  vi.spyOn(HTMLVideoElement.prototype, "videoWidth", "get").mockReturnValue(640);
  vi.spyOn(HTMLVideoElement.prototype, "videoHeight", "get").mockReturnValue(640);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    drawImage: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const view = render(<GateView mode="gate" name="Test" />);
  fireEvent.click(screen.getByText("Start camera"));
  expect(await screen.findByText(label, {}, { timeout: 4000 })).toBeTruthy();
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(submit).toHaveBeenCalledTimes(1);
  view.unmount();
  expect(stop).toHaveBeenCalled();
  vi.restoreAllMocks();
});
