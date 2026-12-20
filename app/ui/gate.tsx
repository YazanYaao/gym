"use client";
import { useEffect, useRef, useState, useCallback } from "react";
import { QRCodeSVG } from "qrcode.react";
import Link from "next/link";
import { Icon } from "./shared";

const messages: Record<string, string> = {
  ACTIVE: "Active",
  APPROVED: "Entry approved",
  DUPLICATE: "Already checked in",
  USED_QR: "Pass already used",
  EXPIRED_QR: "QR expired. Refresh the pass.",
  INVALID_QR: "Invalid QR code",
  INACTIVE: "Account inactive",
  EXPIRED: "Membership expired",
  FROZEN: "Membership frozen",
  CANCELLED: "Membership cancelled",
  NOT_STARTED: "Membership has not started",
  NO_MEMBERSHIP: "No membership",
  TOO_MANY_REQUESTS: "Too many attempts. Please wait.",
  SERVICE_ERROR: "Service temporarily unavailable",
  UNAUTHENTICATED: "Session expired. Sign in again.",
  FORBIDDEN: "Access denied",
  INVALID_INPUT: "Check the filters and try again.",
};
type Result = {
  code: string;
  name?: string;
  token?: string;
  endDate?: string;
  expiresAt?: string;
  ttl?: number;
};
async function post(path: string, input: object): Promise<Result> {
  try {
    const response = await fetch("/api/check-ins/" + path, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-gym-request": "1" },
      body: JSON.stringify(input),
      cache: "no-store",
      signal: AbortSignal.timeout(12000),
    });
    const data = await response.json();
    return data.error ?? data;
  } catch {
    return { code: "SERVICE_ERROR" };
  }
}
const date = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", dateStyle: "medium" });
const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Riyadh", timeStyle: "short" });
export function Pass({ name }: { name: string }) {
  const [copied, setCopied] = useState("");
  const [pass, setPass] = useState<Result>();
  const [seconds, setSeconds] = useState(0);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  const deadline = useRef(0);
  const refresh = useCallback(async () => {
    if (pending.current || document.hidden) return;
    pending.current = true;
    setCopied("");
    setBusy(true);
    const start = Date.now();
    const result = await post("qr", {});
    deadline.current = result.token ? start + (result.ttl ?? 0) * 1000 : 0;
    setSeconds(Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000)));
    setPass(document.hidden ? undefined : result);
    setBusy(false);
    pending.current = false;
  }, []);
  useEffect(() => {
    const visible = () => {
      if (document.hidden) setPass(undefined);
      else void refresh();
    };
    const initial = setTimeout(visible, 0);
    const clock = setInterval(() => {
      if (!deadline.current || document.hidden) return;
      const remaining = Math.max(0, Math.ceil((deadline.current - Date.now()) / 1000));
      setSeconds(remaining);
      if (remaining <= 5) void refresh();
    }, 250);
    document.addEventListener("visibilitychange", visible);
    return () => {
      clearInterval(clock);
      clearTimeout(initial);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [refresh]);
  return (
    <section className="panel digital">
      <div className="gate-row">
        <h2>{name}</h2>
        {pass?.token && <strong className="gate-tag">Active</strong>}
      </div>
      {pass?.endDate && <p>Membership ends {date.format(new Date(pass.endDate))}</p>}
      {pass?.token && seconds > 0 ? (
        <>
          <QRCodeSVG
            title="Single-use entry pass"
            value={pass.token}
            level="M"
            marginSize={4}
            size={320}
          />
          <div className="gate-row">
            <b>Code expires in {seconds}s</b>
            <Icon name="clock" />
          </div>
          <progress aria-label="Seconds remaining" max={pass.ttl} value={seconds} />
          <p>Show this code at reception. It refreshes automatically.</p>
        </>
      ) : pass && !pass.token ? (
        <div role="alert">
          <h3>{messages[pass.code]}</h3>
          <p>
            {pass.code === "UNAUTHENTICATED" ? (
              <Link href="/login">Sign in</Link>
            ) : (
              "Retry or ask reception for help."
            )}
          </p>
        </div>
      ) : (
        <p role="status">Preparing your pass…</p>
      )}
      {pass?.token && seconds > 0 && (
        <button
          className="primary"
          disabled={busy}
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(pass.token!);
              setCopied("Copied. Keep this pass private.");
            } catch {
              setCopied("Clipboard unavailable. Show your QR code instead.");
            }
          }}
        >
          Copy token
        </button>
      )}
      {copied && <p role="status">{copied}</p>}
      <button disabled={busy} onClick={refresh}>
        {busy ? "Refreshing…" : pass?.token ? "Refresh pass" : "Retry"}
      </button>
    </section>
  );
}

function Scanner({ onEntry }: { onEntry: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [device, setDevice] = useState("");
  const [running, setRunning] = useState(false);
  const [camera, setCamera] = useState("");
  const [result, setResult] = useState<Result>();
  const [busy, setBusy] = useState(false);
  const locked = useRef(false);
  const last = useRef("");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const submit = useCallback(
    (value: string) => {
      if (locked.current) return;
      locked.current = true;
      setBusy(true);
      void post("scan", { token: value.length === 43 ? value : "" }).then((answer) => {
        setBusy(false);
        setResult(answer);
        if (answer.code === "APPROVED") onEntry();
        timer.current = setTimeout(() => {
          setResult(undefined);
          locked.current = false;
          if (answer.code === "SERVICE_ERROR") last.current = "";
        }, 3500);
      });
    },
    [onEntry],
  );
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    if (!running) return;
    let cancelled = false,
      stream: MediaStream | undefined,
      interval: ReturnType<typeof setInterval> | undefined;
    const element = video.current!;
    const stop = () => {
      clearInterval(interval);
      stream?.getTracks().forEach((track) => track.stop());
      element.srcObject = null;
    };
    async function start() {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: device
            ? { deviceId: { exact: device } }
            : { facingMode: { ideal: "environment" } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        element.srcObject = stream;
        await element.play();
        const { BrowserQRCodeReader } = await import("@zxing/browser");
        const reader = new BrowserQRCodeReader();
        const cameras = await navigator.mediaDevices.enumerateDevices();
        if (cancelled) return;
        setDevices(cameras.filter((c) => c.kind === "videoinput"));
        setCamera("Scanning");
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        let blanks = 0;
        interval = setInterval(() => {
          if (locked.current || !element.videoWidth || document.hidden) return;
          canvas.width = Math.min(960, element.videoWidth);
          canvas.height = (canvas.width * element.videoHeight) / element.videoWidth;
          ctx.drawImage(element, 0, 0, canvas.width, canvas.height);
          let value: string;
          try {
            value = reader.decodeFromCanvas(canvas).getText();
          } catch {
            if (++blanks > 5) last.current = "";
            return;
          }
          blanks = 0;
          if (value === last.current) return;
          last.current = value;
          submit(value);
        }, 220);
      } catch (error) {
        if (cancelled) return;
        stop();
        setRunning(false);
        setCamera(
          error instanceof Error && error.name === "NotAllowedError"
            ? "Permission denied. Allow camera access in browser settings."
            : "Camera unavailable. Check the device and use HTTPS or localhost.",
        );
      }
    }
    void start();
    return () => {
      cancelled = true;
      stop();
    };
  }, [running, device, submit]);
  const tone =
    result?.code === "APPROVED"
      ? "good"
      : result?.code === "DUPLICATE" || result?.code === "TOO_MANY_REQUESTS"
        ? "warn"
        : result?.code === "SERVICE_ERROR"
          ? "offline"
          : "bad";
  return (
    <section className="panel digital">
      <div className="gate-row">
        <h2>Scan a pass</h2>
        <b>{running ? camera : "Camera off"}</b>
      </div>
      <div className="viewfinder">
        <video ref={video} muted playsInline />
        {!running && <Icon name="scan" />}
      </div>
      {!running && (
        <p role={camera ? "alert" : "status"}>
          {camera || "Allow camera access, then center the member’s QR code in the frame."}
        </p>
      )}
      <div className={"verdict " + (result ? tone : "")} role="status" aria-live="polite">
        <h3>
          {busy
            ? "Checking pass…"
            : result
              ? messages[result.code]
              : running
                ? "Ready for a pass"
                : "Waiting for camera"}
        </h3>
        {result?.name && <span>{result.name}</span>}
      </div>
      {running && devices.length > 1 && (
        <label>
          Camera
          <select value={device} onChange={(e) => setDevice(e.target.value)}>
            <option value="">Automatic</option>
            {devices.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>
                {d.label || "Camera " + (i + 1)}
              </option>
            ))}
          </select>
        </label>
      )}
      <button
        className="primary"
        onClick={() => {
          setCamera(running ? "" : "Starting…");
          setRunning(!running);
        }}
      >
        {running ? "Stop camera" : "Start camera"}
      </button>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget;
          const value = String(new FormData(form).get("token")).trim();
          form.reset();
          submit(value);
        }}
      >
        <label>
          Manual entry
          <input
            name="token"
            type="text"
            className="private-token"
            autoComplete="off"
            spellCheck={false}
            maxLength={128}
            required
            placeholder="Paste QR token"
            disabled={busy || !!result}
          />
        </label>
        <button disabled={busy || !!result}>Check pass</button>
      </form>
    </section>
  );
}

type Visit = { id: string; name: string; at: string };
type Mode = "pass" | "gate" | "attendance";
export function GateView({
  mode,
  name,
  onApproval,
}: {
  mode: Mode;
  name: string;
  onApproval?: () => void;
}) {
  const [redis, setRedis] = useState(false);
  const mine = mode === "pass",
    full = mode === "attendance";
  const [rows, setRows] = useState<Visit[]>([]);
  const [membership, setMembership] = useState<string>();
  const [next, setNext] = useState<string>();
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const approved = useCallback(() => {
    refresh();
    onApproval?.();
  }, [refresh, onApproval]);
  useEffect(() => {
    const abort = new AbortController();
    async function load() {
      setLoading(true);
      setError("");
      try {
        const r = await fetch("/api/check-ins" + (mine ? "/me" : "") + "?" + query, {
          signal: abort.signal,
          cache: "no-store",
        });
        const data = await r.json();
        if (!r.ok) {
          setError(messages[data.error?.code] ?? messages.SERVICE_ERROR);
          return;
        }
        setRedis(data.redis);
        setRows(data.rows);
        setNext(data.cursor);
        if (mine) setMembership(data.status);
      } catch {
        if (!abort.signal.aborted) setError(messages.SERVICE_ERROR);
      } finally {
        if (!abort.signal.aborted) setLoading(false);
      }
    }
    void load();
    const timer = full
      ? undefined
      : setInterval(() => {
          if (!document.hidden) void load();
        }, 30000);
    return () => {
      abort.abort();
      clearInterval(timer);
    };
  }, [mine, full, query, version]);
  return (
    <div className={full ? "" : "gate-grid"}>
      {mine ? <Pass name={name} /> : !full ? <Scanner onEntry={approved} /> : null}
      <section className="panel digital">
        <div className="gate-row">
          <h2>{full ? "Attendance history" : "Recent check-ins"}</h2>
          {mode === "gate" && (
            <span role="status">
              {error
                ? "Service unavailable"
                : loading
                  ? "Connecting…"
                  : redis
                    ? "Redis online"
                    : "PostgreSQL fallback"}
            </span>
          )}
        </div>
        {mine && membership && membership !== "ACTIVE" && (
          <p>Last membership check · {messages[membership]}</p>
        )}
        {full && (
          <form
            className="gate-filter"
            onSubmit={(e) => {
              e.preventDefault();
              const params = new URLSearchParams();
              new FormData(e.currentTarget).forEach((v, k) => {
                if (v) params.set(k, String(v));
              });
              setQuery(params.toString());
              refresh();
            }}
          >
            <label>
              Member
              <input name="q" type="search" maxLength={100} placeholder="Search by name" />
            </label>
            <label>
              From
              <input type="date" name="from" />
            </label>
            <label>
              To
              <input type="date" name="to" />
            </label>
            <button className="primary">Apply filters</button>
            <button type="reset" onClick={() => setQuery("")}>
              Clear
            </button>
          </form>
        )}
        {error ? (
          <div role="alert">
            {error} <button onClick={refresh}>Retry</button>
          </div>
        ) : loading && !rows.length ? (
          <p role="status">Loading check-ins…</p>
        ) : !rows.length ? (
          <p>No check-ins yet.{full ? " Try different filters." : ""}</p>
        ) : (
          <table className="visits">
            <thead>
              <tr>
                {!mine && <th>Member</th>}
                <th>Date</th>
                <th>Entry</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, mode === "gate" ? 6 : 20).map((row) => (
                <tr key={row.id}>
                  {!mine && <td>{row.name}</td>}
                  <td>{date.format(new Date(row.at))}</td>
                  <td>{time.format(new Date(row.at))}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {mode === "gate" ? (
          <Link href="/attendance">View attendance →</Link>
        ) : (
          <div className="gate-row">
            {query.includes("cursor=") && (
              <button
                onClick={() => {
                  const p = new URLSearchParams(query);
                  p.delete("cursor");
                  setQuery(p.toString());
                }}
              >
                First page
              </button>
            )}
            {next && (
              <button
                disabled={loading}
                onClick={() => {
                  const p = new URLSearchParams(query);
                  p.set("cursor", next);
                  setQuery(p.toString());
                }}
              >
                Older entries
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}
