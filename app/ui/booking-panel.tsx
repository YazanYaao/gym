import Link from "next/link";
import type { history } from "@/lib/dal/schedule";
import { Empty } from "./shared";
import { Rows } from "./sessions";
export function BookingPanel({
  role,
  params,
  data,
  portal = false,
}: {
  role: "ADMIN" | "MEMBER";
  params: { view: string; page: string };
  data: Awaited<ReturnType<typeof history>>;
  portal?: boolean;
}) {
  const base = portal ? "/member?tab=bookings&" : "/bookings?";
  const { items, more } = data;
  const past = params.view === "history";
  const page = Number(params.page);
  const href = (index: number) => base + "view=" + params.view + "&page=" + index;
  return (
    <>
      <div className="tabs">
        <Link href={base + "view=upcoming"} aria-current={!past ? "page" : undefined}>
          Upcoming
        </Link>
        <Link href={base + "view=history"} aria-current={past ? "page" : undefined}>
          History
        </Link>
      </div>
      {items.length ? (
        <Rows items={items} role={role} />
      ) : (
        <Empty>
          <Link href={portal ? "/member?tab=classes" : "/classes"}>Browse the schedule</Link>
        </Empty>
      )}
      <div className="pages">
        {page > 1 && (
          <Link className="btn" href={href(page - 1)}>
            Previous
          </Link>
        )}
        {more && (
          <Link className="btn" href={href(page + 1)}>
            Next
          </Link>
        )}
      </div>
    </>
  );
}
