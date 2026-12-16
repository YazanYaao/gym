import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { historyInput, history } from "@/lib/dal/schedule";
import { Shell, viewer } from "../ui/shell";
import { Skeleton, Empty } from "../ui/shared";
import { Rows } from "../ui/sessions";

async function Bookings({ searchParams }: PageProps<"/bookings">) {
  const { user, token } = await viewer();
  if (user.role === "TRAINER") redirect("/classes");
  const result = historyInput.safeParse(await searchParams);
  const params = result.success ? result.data : historyInput.parse({});
  const { items, more } = await history(token, params);
  const past = params.view === "history";
  const page = Number(params.page);
  const href = (index: number) => "/bookings?view=" + params.view + "&page=" + index;
  return (
    <Shell active="bookings" user={user}>
      <div className="tabs">
        <Link href="/bookings" aria-current={!past ? "page" : undefined}>
          Upcoming
        </Link>
        <Link href="/bookings?view=history" aria-current={past ? "page" : undefined}>
          History
        </Link>
      </div>
      {items.length ? (
        <Rows items={items} role={user.role} />
      ) : (
        <Empty>
          <Link href="/classes">Browse the schedule</Link>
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
    </Shell>
  );
}

export default function Page(props: PageProps<"/bookings">) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Bookings {...props} />
    </Suspense>
  );
}
