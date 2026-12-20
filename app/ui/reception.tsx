"use client";
import { useState, useCallback, useEffect } from "react";
import type { DirectoryRow } from "@/lib/dal/directory";
import { GateView } from "./gate";
import { Skeleton } from "./shared";
import { format } from "./dates";
import { Status } from "./status";
const labels = {
  ACTIVE: "Active",
  EXPIRED: "Expired",
  SUSPENDED: "Suspended",
  CANCELLED: "Cancelled",
  UPCOMING: "Upcoming",
  NONE: "No membership",
};
export function Reception() {
  const [version, setVersion] = useState(0);
  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  const [filters, setFilters] = useState("");
  const [page, setPage] = useState(1);
  const [data, setData] = useState<{ items: DirectoryRow[]; more: boolean }>();
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      setError(false);
      setLoading(true);
      try {
        const params = new URLSearchParams(filters);
        params.set("page", String(page));
        const response = await fetch("/api/admin/members?" + params, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error();
        const result = await response.json();
        if (!controller.signal.aborted) setData(result);
      } catch {
        if (!controller.signal.aborted) setError(true);
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }
    void load();
    return () => controller.abort();
  }, [version, page, filters]);
  return (
    <div className="reception">
      <section className="directory">
        <div className="gate-row">
          <h2>Members</h2>
          <a href="#scanner" className="mobile-scan">
            Go to scanner ↓
          </a>
        </div>
        <form
          className="tools"
          onSubmit={(e) => {
            e.preventDefault();
            const values = new URLSearchParams();
            new FormData(e.currentTarget).forEach((v, k) => values.set(k, String(v)));
            setFilters(values.toString());
            setPage(1);
            refresh();
          }}
          onReset={() => {
            setFilters("");
            setPage(1);
          }}
        >
          <input
            name="q"
            type="search"
            aria-label="Find member"
            maxLength={100}
            placeholder="Name or email"
          />
          <select name="status" aria-label="Membership status">
            <option value="">All plans</option>
            {Object.entries(labels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select name="sort" aria-label="Sort members">
            <option value="name">Name A–Z</option>
            <option value="expiry">Expiry date</option>
            <option value="recent">Last visit</option>
          </select>
          <button className="primary">Search</button>
          <button type="reset">Clear</button>
        </form>
        {error ? (
          <p role="alert">
            Directory unavailable. <button onClick={refresh}>Retry</button>
          </p>
        ) : loading || !data ? (
          <Skeleton />
        ) : !data.items.length ? (
          <p>No members found. Clear filters to search again.</p>
        ) : (
          <div className="panel directory-list">
            {data.items.map((m) => (
              <article key={m.id}>
                <div>
                  <h3>{m.name}</h3>
                  <small>{m.email}</small>
                </div>
                <Status code={m.status} />
                <div>
                  {m.plan ?? "No plan"}
                  <small>
                    {m.expiry
                      ? "Ends " +
                        format(new Date(m.expiry), { dateStyle: "medium" }) +
                        " · " +
                        m.remaining +
                        " days left"
                      : "No expiration date"}
                  </small>
                </div>
                <div>
                  <small>Last visit</small>
                  {m.last
                    ? format(new Date(m.last), { dateStyle: "short", timeStyle: "short" })
                    : "No visits"}
                </div>
              </article>
            ))}
          </div>
        )}
        <div className="pages">
          <button disabled={loading || page === 1} onClick={() => setPage(page - 1)}>
            Previous
          </button>
          Page {page}
          <button disabled={loading || !data?.more} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      </section>
      <div id="scanner">
        <GateView name="" mode="gate" onApproval={refresh} />
      </div>
    </div>
  );
}
