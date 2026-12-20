import { Suspense } from "react";
import { CalendarPanel } from "../ui/calendar";
import { dayInput, schedule } from "@/lib/dal/schedule";
import { Shell, viewer } from "../ui/shell";
import { Skeleton } from "../ui/shared";

async function Calendar({ searchParams }: PageProps<"/classes">) {
  const { user, token } = await viewer();
  const today = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Riyadh" }).format(new Date());
  const result = dayInput.safeParse({ day: today, ...(await searchParams) });
  const day = result.success && result.data.day < "9999-12-20" ? result.data.day : today;

  const items = await schedule(token, { day });
  return (
    <Shell user={user} active="classes">
      <CalendarPanel day={day} today={today} items={items} role={user.role} />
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
