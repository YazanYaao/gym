import { Suspense } from "react";
import { BookingPanel } from "../ui/booking-panel";
import { redirect } from "next/navigation";
import { historyInput, history } from "@/lib/dal/schedule";
import { Shell, viewer } from "../ui/shell";
import { Skeleton } from "../ui/shared";

async function Bookings({ searchParams }: PageProps<"/bookings">) {
  const { user, token } = await viewer();
  if (user.role === "TRAINER") redirect("/classes");
  const result = historyInput.safeParse(await searchParams);
  const params = result.success ? result.data : historyInput.parse({});
  return (
    <Shell active="bookings" user={user}>
      <BookingPanel role={user.role} params={params} data={await history(token, params)} />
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
