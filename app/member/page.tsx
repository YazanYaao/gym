import Link from "next/link";
import { z } from "zod";
import { overview } from "@/lib/services/renewal";
import { dayInput, historyInput, history, schedule } from "@/lib/dal/schedule";
import { Shell, portalViewer } from "../ui/shell";
import { BookingPanel } from "../ui/booking-panel";
import { CalendarPanel } from "../ui/calendar";
import { Pass } from "../ui/gate";
import { Renewal } from "../ui/renewal";
import { Status } from "../ui/status";
import { format } from "../ui/dates";
const tabs = { overview: "Overview", classes: "Classes", bookings: "My bookings" };
export default async function Member({ searchParams }: PageProps<"/member">) {
  const { user, token } = await portalViewer("MEMBER");
  const params = z
    .strictObject({
      tab: z.enum(["overview", "classes", "bookings"]).default("overview"),
      day: dayInput.shape.day
        .max(10)
        .refine((d) => d < "9999-12-20")
        .optional(),
      ...historyInput.shape,
    })
    .safeParse(await searchParams);
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" }).format(new Date());
  const {
    tab,
    day = today,
    view,
    page,
  } = params.success ? params.data : { tab: "overview", view: "upcoming", page: "1" };
  const data = await overview(token);
  const { plan, remaining, code } = data;
  return (
    <Shell user={user} active="portal">
      <div className="tabs portal-tabs">
        {Object.entries(tabs).map(([id, name]) => (
          <Link
            key={id}
            scroll={false}
            href={"/member?tab=" + id}
            aria-current={tab === id ? "page" : undefined}
          >
            {name}
          </Link>
        ))}
      </div>
      {tab === "overview" ? (
        <div className="member-grid">
          <section className="panel digital membership">
            <p>Welcome back, {user.fullName}</p>
            <div className="gate-row">
              <h2>{plan?.name ?? "Membership"}</h2>
              <Status code={code} />
            </div>
            {plan ? (
              <>
                <div className="balance">
                  <strong>{remaining}</strong> days remaining
                </div>
                <progress aria-label="Membership days left" max={plan.total} value={remaining} />
                <div className="gate-row">
                  <div>
                    <small>Starts</small>
                    {format(new Date(plan.start), { dateStyle: "medium" })}
                  </div>
                  <div>
                    <small>Expires</small>
                    {format(new Date(plan.end), { dateStyle: "medium" })}
                  </div>
                </div>
              </>
            ) : (
              <p>Visit reception to start a membership.</p>
            )}
            <Renewal key={data.latest?.id + ":" + data.latest?.status} data={data} />
          </section>
          {code === "ACTIVE" ? (
            <Pass name="Digital pass" />
          ) : (
            <section className="panel digital">
              <h2>Digital pass</h2>
              <p>Active membership required for entry.</p>
            </section>
          )}
        </div>
      ) : tab === "classes" ? (
        <CalendarPanel
          day={day}
          today={today}
          role="MEMBER"
          items={await schedule(token, { day })}
          base="/member?tab=classes"
        />
      ) : (
        <BookingPanel
          portal
          params={{ view, page }}
          role="MEMBER"
          data={await history(token, { view, page })}
        />
      )}
    </Shell>
  );
}
