"use client";

import { useState, type SubmitEvent } from "react";
import { credentials, registration } from "@/lib/validation/auth";
import { errors } from "@/lib/errors";

const labels = { register: "Create account", login: "Sign in", logout: "Sign out" };

export function AuthForm({ mode }: { mode: keyof typeof labels }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [registered, setRegistered] = useState(false);

  async function submit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = Object.fromEntries(new FormData(form));
    if (mode !== "logout") {
      const schema = mode === "register" ? registration : credentials;
      if (!schema.safeParse(data).success) {
        setError("Check your email and use a password of 15–128 characters.");
        return;
      }
    }
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST", headers: { "Content-Type": "application/json", "X-Gym-Request": "1" },
        body: JSON.stringify(data),
      });
      if (!response.ok) {
        const known = Object.values(errors).find(([status]) => status === response.status);
        setError(response.status === 401 ? errors.INVALID_LOGIN[1] : known?.[1] ?? errors.SERVICE_ERROR[1]);
      } else if (mode === "register") {
        form.reset();
        setRegistered(true);
      } else {
        window.location.replace(mode === "login" ? "/account" : "/login");
      }
    } catch {
      setError(errors.SERVICE_ERROR[1]);
    } finally {
      setBusy(false);
    }
  }

  if (registered) return <p role="status">If the account is new, it’s ready. Please sign in.</p>;

  return (
    <form onSubmit={submit} method="post">
      {mode === "register" && (
        <label>Full name<input name="fullName" required maxLength={120} autoComplete="name" /></label>
      )}
      {mode !== "logout" && (
        <>
          <label>Email<input name="email" type="email" autoComplete="email" maxLength={254} required /></label>
          <label>Password
            <input name="password" type="password" required minLength={15} maxLength={128}
              autoComplete={mode === "register" ? "new-password" : "current-password"} />
          </label>
          {mode === "register" && <small>Use 15–128 characters.</small>}
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button type="submit" disabled={busy}>{busy ? "Please wait…" : labels[mode]}</button>
    </form>
  );
}
