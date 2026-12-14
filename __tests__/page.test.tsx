import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import Home from "@/app/page";
import Register from "@/app/register/page";
import { AuthForm } from "@/app/auth-form";

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

test("sign-in has accessible inputs, registration navigation and safe login errors", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: false, status: 401 }));
  render(<Home />);
  expect(screen.getByRole("link", { name: "Create an account" }).getAttribute("href")).toBe("/register");
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "gym@example.org" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test passphrase!" } });
  fireEvent.click(screen.getByRole("button", { name: "Sign in" }));
  expect((await screen.findByRole("alert")).textContent).toBe("Invalid email or password.");
});

test("registration requests a separate login and clears the form", async () => {
  const submit = vi.fn().mockResolvedValue({ ok: true });
  vi.stubGlobal("fetch", submit);
  render(<Register />);
  fireEvent.change(screen.getByLabelText("Full name"), { target: { value: "Gym Member" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "gym@example.org" } });
  fireEvent.change(screen.getByLabelText("Password"), { target: { value: "test passphrase!" } });
  fireEvent.click(screen.getByRole("button", { name: "Create account" }));
  expect((await screen.findByRole("status")).textContent).toMatch(/please sign in/i);
  expect(screen.queryByLabelText("Password")).toBeNull();
  expect(submit).toHaveBeenCalledWith("/api/auth/register", expect.objectContaining({
    headers: expect.objectContaining({ "X-Gym-Request": "1" }),
  }));
});

test("logout reports a service failure without claiming success", async () => {
  vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("unavailable")));
  render(<AuthForm mode="logout" />);
  fireEvent.click(screen.getByRole("button", { name: "Sign out" }));
  expect((await screen.findByRole("alert")).textContent).toMatch(/temporarily unavailable/i);
});
