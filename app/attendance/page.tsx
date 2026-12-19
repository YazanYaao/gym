import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { durableUser, cookieName } from "@/lib/auth/session";
import { Shell } from "@/app/ui/shell";
import { GateView } from "@/app/ui/gate";

export default async function Page() {
  const user = await durableUser((await cookies()).get(cookieName)?.value);
  if (!user) redirect("/login");
  if (user.role !== "ADMIN") redirect("/account");
  return (
    <Shell user={user} active="attendance">
      <GateView mode="attendance" name={user.fullName} />
    </Shell>
  );
}
