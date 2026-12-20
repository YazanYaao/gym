"use client";
import { useRef, useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import type { Overview } from "@/lib/services/renewal";
import { format } from "./dates";
const money = (amount: number) =>
  new Intl.NumberFormat("en-SA", { currency: "SAR", style: "currency" }).format(amount / 100);
const states = {
  OPEN: "Checkout open",
  CREATING: "Preparing checkout",
  PROCESSING: "Awaiting confirmation",
  FAILED: "Payment failed",
  FULFILLED: "Payment confirmed",
  EXPIRED: "Checkout expired",
  REVIEW: "Contact reception for payment review",
};
export function Renewal({ data }: { data: Overview }) {
  const { quote, latest, configured } = data;
  const modal = useRef<HTMLDialogElement>(null);
  const key = useRef("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const router = useRouter();
  const pending = latest && ["OPEN", "CREATING", "PROCESSING"].includes(latest.status);
  useEffect(() => {
    if (!latest || !pending) return;
    const controller = new AbortController();
    const timer = setInterval(async () => {
      if (document.hidden) return;
      try {
        const r = await fetch("/api/payments/" + latest.id, {
          signal: controller.signal,
          cache: "no-store",
        });
        if (r.ok && (await r.json()).status !== latest.status) router.refresh();
      } catch {
        /* Keep the last verified state until the next poll. */
      }
    }, 4000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [latest, pending, router]);
  async function pay() {
    if (busy || !configured || !quote) return;
    setBusy(true);
    setMessage("");
    try {
      key.current ||= crypto.randomUUID();
      const response = await fetch("/api/payments/checkout", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Gym-Request": "1",
          "Idempotency-Key": key.current,
        },
        body: JSON.stringify({ fingerprint: quote.fingerprint }),
        signal: AbortSignal.timeout(25000),
      });
      const result = await response.json();
      if (!response.ok) {
        setMessage(result.error.message);
        return;
      }
      if (result.url) {
        window.location.assign(result.url);
        return;
      }
      modal.current?.close();
      router.refresh();
    } catch {
      setMessage("Checkout could not be confirmed. Retry this same order.");
    } finally {
      setBusy(false);
    }
  }
  const blocked =
    latest?.status === "REVIEW" ||
    latest?.status === "PROCESSING" ||
    !!(pending && latest?.fingerprint !== quote?.fingerprint);
  return (
    <div className="renew">
      <small>Latest payment</small>
      <p role="status">
        {latest ? states[latest.status] + " · " + money(latest.amount) : "No payments yet"}
      </p>
      <button
        className="primary"
        disabled={!quote || blocked}
        onClick={() => modal.current?.showModal()}
      >
        {pending ? "Resume checkout" : "Renew membership"}
      </button>
      {!quote ? (
        <p>
          {data.conflict
            ? "Overlapping plans need review at reception."
            : "Renewal unavailable for this membership. Contact reception."}
        </p>
      ) : !configured ? (
        <p>Stripe test checkout is not configured.</p>
      ) : null}
      {quote && (
        <dialog ref={modal} aria-labelledby="renew-heading">
          <h2 id="renew-heading">Renew membership</h2>
          <p>
            {quote.days} days · {money(quote.amount)} · One-time payment
          </p>
          <p>Expected expiration {format(new Date(quote.end), { dateStyle: "long" })}</p>
          {!configured && <p>Stripe test checkout is not configured. No payment can be taken.</p>}
          {message && <p role="alert">{message}</p>}
          <div className="pages">
            <button onClick={() => modal.current?.close()}>Close</button>
            <button className="primary" disabled={busy || !configured} onClick={pay}>
              {busy ? "Connecting…" : "Continue to Stripe"}
            </button>
          </div>
        </dialog>
      )}
    </div>
  );
}
