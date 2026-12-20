import Link from "next/link";
import type { schedule } from "@/lib/dal/schedule";
import { Icon } from "./shared";
import { Schedule } from "./sessions";
function shift(day: string, offset: number) {
  return new Date(Date.parse(day) + offset * 86400000).toISOString().slice(0, 10);
}

export function CalendarPanel({
  day,
  today,
  items,
  role,
  base = "/classes",
}: {
  day: string;
  today: string;
  items: Awaited<ReturnType<typeof schedule>>;
  role: import("@/lib/db/schema").Role;
  base?: string;
}) {
  const start = shift(day, -new Date(day).getUTCDay());
  const href = (date: string) => base + (base.includes("?") ? "&" : "?") + "day=" + date;
  return (
    <>
      <section className="panel calendar" aria-label="Select class date">
        <div className="month">
          <h2>
            {new Date(day).toLocaleString("en-US", {
              month: "long",
              year: "numeric",
              timeZone: "UTC",
            })}
          </h2>
          <Link className="btn" href={base}>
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
      <Schedule key={day} items={items} role={role} day={day} />
    </>
  );
}
