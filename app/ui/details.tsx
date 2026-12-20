"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { z } from "zod";
import type { Role } from "@/lib/db/schema";
import { errors } from "@/lib/errors";
import { Icon } from "./shared";
import type { Item } from "./sessions";
import { time, dateLabel } from "./dates";

function Participants({ classId }: { classId: string }) {
  const [search, setSearch] = useState("");
  const [names, setNames] = useState<string[]>();
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/classes/participants?classId=" + classId, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const list = z.array(z.object({ fullName: z.string() })).parse(await response.json());
        setNames(list.map((row) => row.fullName));
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [classId]);
  return (
    <section className="participants">
      <h3>Confirmed participants</h3>
      {failed ? (
        <p role="alert">Unable to load participants. Reopen to retry.</p>
      ) : !names ? (
        <p role="status">Loading…</p>
      ) : names.length ? (
        <>
          <input
            type="search"
            aria-label="Find participant"
            placeholder="Find participant"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <ol>
            {names
              .filter((n) => n.toLowerCase().includes(search.trim().toLowerCase()))
              .map((name, i) => (
                <li key={i}>{name}</li>
              ))}
          </ol>
        </>
      ) : (
        <p>No confirmed participants.</p>
      )}
    </section>
  );
}

export function Details({
  item,
  role,
  close,
}: {
  item: Item;
  role: Role;
  close: (message?: string) => void;
}) {
  const [members, setMembers] = useState<{ id: string; name: string }[]>();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const [memberId, setMember] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, startTransition] = useTransition();
  const key = useRef("");
  const warning = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (error) warning.current?.focus();
  }, [error]);
  const cancel = "status" in item;
  const open = !item.cancelled && !item.started;
  const allowed =
    open &&
    (cancel
      ? item.status === "CONFIRMED"
      : !item.booked && item.capacity > item.occupied && role !== "TRAINER");
  const action = cancel ? "Confirm cancellation" : "Confirm booking";
  useEffect(() => {
    const node = dialog.current!;
    node.showModal();
    return () => node.close();
  }, []);

  useEffect(() => {
    if (cancel || role !== "ADMIN" || !allowed) return;
    const controller = new AbortController();
    fetch("/api/classes/eligible?classId=" + item.classId, { signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        setMembers(
          z.array(z.object({ id: z.uuid(), name: z.string() })).parse(await response.json()),
        );
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load members. Reopen to retry.");
      });
    return () => controller.abort();
  }, [allowed, role, item.classId, cancel]);

  async function submit() {
    if (busy || pending || !allowed) return;
    setBusy(true);
    setError("");
    try {
      key.current ||= crypto.randomUUID();
      const body = cancel
        ? { bookingId: item.id }
        : { classId: item.classId, ...(role === "ADMIN" ? { memberId } : {}) };
      const response = await fetch("/api/bookings" + (cancel ? "/cancel" : ""), {
        method: "POST",
        body: JSON.stringify(body),
        headers: {
          "Content-Type": "application/json",
          "X-Gym-Request": "1",
          "Idempotency-Key": key.current,
        },
      });
      if (!response.ok) {
        const data = await response.json();
        const code = z.enum(Object.keys(errors) as (keyof typeof errors)[]).parse(data.error.code);
        if (response.status < 500 && response.status !== 429) key.current = "";
        setError(errors[code][1]);
        return;
      }
      startTransition(() => {
        router.refresh();
        close(cancel ? "Booking cancelled." : "Booking confirmed.");
      });
    } catch {
      setError("Could not confirm the result. Retry this request.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby="class-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!busy && !pending) {
          dialog.current?.close();
          close();
        }
      }}
    >
      <div className="dialog-heading">
        <h2 id="class-heading">{cancel && allowed ? "Cancel " + item.name + "?" : item.name}</h2>
        <button
          className="btn"
          aria-label="Close"
          disabled={busy || pending}
          onClick={() => {
            dialog.current?.close();
            close();
          }}
        >
          <Icon name="close" />
        </button>
      </div>
      <p>{dateLabel(item.start)}</p>
      <p>
        {time(item.start)} – {time(item.end)} · Riyadh
      </p>
      <p>Trainer · {item.trainer}</p>
      {item.description && <p>{item.description}</p>}
      {cancel && item.member && <p>Member · {item.member}</p>}
      {!cancel && !item.cancelled && (
        <p>
          {item.capacity - item.occupied} of {item.capacity} seats left
        </p>
      )}
      {!cancel && role !== "MEMBER" && <Participants classId={item.classId} />}
      {!cancel && item.booked && <Link href="/bookings">View my bookings</Link>}
      {allowed &&
        (cancel ? (
          <p>This will release the reserved seat.</p>
        ) : role === "ADMIN" ? (
          <label>
            Member
            <select
              value={memberId}
              disabled={busy || pending || !members?.length}
              onChange={(e) => {
                key.current = "";
                setMember(e.target.value);
                setError("");
              }}
            >
              <option value="">
                {!members
                  ? "Loading members…"
                  : members.length
                    ? "Select a member"
                    : "No eligible members"}
              </option>
              {members?.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} · {m.id.slice(0, 8)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <p>You can cancel any time before the class starts.</p>
        ))}
      {error && (
        <p ref={warning} tabIndex={-1} role="alert">
          {error} {error === errors.UNAUTHENTICATED[1] && <Link href="/login">Sign in</Link>}
        </p>
      )}
      {allowed && (
        <button
          className={cancel ? "danger" : "primary"}
          disabled={busy || pending || (!cancel && role === "ADMIN" && !memberId)}
          onClick={submit}
        >
          {busy || pending ? "Please wait…" : action}
        </button>
      )}
    </dialog>
  );
}
