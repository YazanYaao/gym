import Link from "next/link";
import { z } from "zod";
import { trainerOverview } from "@/lib/dal/schedule";
import { portalViewer, Shell } from "../ui/shell";
import { Rows } from "../ui/sessions";
import { dateLabel } from "../ui/dates";
import { Empty } from "../ui/shared";
export default async function Trainer({ searchParams }: PageProps<"/trainer">) {
  const { user, token } = await portalViewer("TRAINER");
  const filters = z
    .strictObject({
      q: z.string().max(100).optional(),
      view: z.enum(["today", "upcoming", "all"]).optional(),
    })
    .safeParse(await searchParams);
  const params = filters.success ? filters.data : {};
  const classes = await trainerOverview(token, params);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" }).format(new Date());
  const groups = Object.groupBy(classes, (item) => item.day);
  return (
    <Shell user={user} active="portal">
      <section className="panel coach">
        <div>
          <small>Trainer</small>
          <h2>{user.fullName}</h2>
          <p>{user.email}</p>
        </div>
        <div>
          <strong>{classes.filter((i) => i.day === today).length}</strong> today
        </div>
        <div>
          <strong>{classes.length}</strong> classes in view
        </div>
      </section>
      <form className="tools">
        <h2>Assigned classes</h2>
        <input
          type="search"
          aria-label="Search classes"
          placeholder="Search classes"
          name="q"
          maxLength={100}
          defaultValue={params.q}
        />
        <select name="view" aria-label="Schedule" defaultValue={params.view}>
          <option value="all">All dates</option>
          <option value="today">Today</option>
          <option value="upcoming">After today</option>
        </select>
        <button>Filter</button>
      </form>
      {!classes.length && (
        <Empty>
          <Link href="/trainer">Clear filters</Link>
        </Empty>
      )}
      {Object.entries(groups).map(([day, items]) => (
        <section key={day}>
          <h3 className="day">
            {day === today ? "Today · " : ""}
            {dateLabel(new Date(day))}
          </h3>
          <Rows items={items!} role="TRAINER" />
        </section>
      ))}
    </Shell>
  );
}
