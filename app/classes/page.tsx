import { Suspense } from "react";
import Link from "next/link";
import { dayInput, schedule } from "@/lib/dal/schedule";
import { Shell, viewer } from "../ui/shell";
import { Icon, Skeleton } from "../ui/shared";
import { Schedule } from "../ui/sessions";

function shift(day: string, offset: number) {
  return new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10);
}

async function Calendar({ searchParams }: PageProps<"/classes">) {
  const { user, token } = await viewer();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" }).format(new Date());
  const result = dayInput.safeParse({ day: today, ...(await searchParams) });
  const day = result.success && result.data.day < "9999-12-20" ? result.data.day : today;
  const start = shift(day, -new Date(day).getUTCDay());
  const items = await schedule(token, { day });
  const href = (date: string) => "/classes?day=" + date;
  return (
    <Shell user={user} active="classes">
      <section className="panel calendar" aria-label="Select class date">
        <div className="month">
          <h2>
            {new Date(day).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })}
          </h2>
          <Link className="btn" href="/classes">
            Today
          </Link>
          <Link className="btn" href={href(shift(day, -7))} aria-label="Previous week">
            <Icon name="left" />
          </Link>
          <Link className="btn" href={href(shift(day, 7))} aria-label="Next week">
            <Icon name="right" />
          </Link>
        </div>
        <div className="week">
          {Array.from({ length: 7 }, (_, i) => {
            const date = shift(start, i);
            return (
              <Link
                key={date}
                href={href(date)}
                aria-current={day === date ? "date" : undefined}
                aria-label={date}
                data-today={date === today}
              >
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][i]}
                <strong>{Number(date.slice(-2))}</strong>
              </Link>
            );
          })}
        </div>
      </section>
      <Schedule key={day} items={items} role={user.role} day={day} />
    </Shell>
  );
}

export default function Page(props: PageProps<"/classes">) {
  return (
    <Suspense fallback={<Skeleton />}>
      <Calendar {...props} />
    </Suspense>
  );
}
