import { portalPath } from "@/lib/authorization/portal";
import { Notifications } from "./feedback";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cookieName, durableUser, currentUser, type CurrentUser } from "@/lib/auth/session";
import { AuthForm } from "../auth-form";
import { Brand, Icon } from "./shared";

export async function viewer() {
  const token = (await cookies()).get(cookieName)?.value;
  const user = await currentUser(token);
  if (!user) redirect("/login");
  return { user, token };
}

export async function portalViewer(role: CurrentUser["role"]) {
  const token = (await cookies()).get(cookieName)?.value;
  const user = await durableUser(token);
  if (!user) redirect("/login");
  if (user.role !== role) redirect(portalPath[user.role]);
  return { user, token };
}
export function Shell({
  user,
  active,
  children,
}: {
  user: CurrentUser;
  active: "portal" | "classes" | "bookings" | "account" | "pass" | "gate" | "attendance";
  children: React.ReactNode;
}) {
  const role = user.role;
  const schedule = role === "TRAINER" ? "Assigned classes" : "Class schedule";
  const bookings = role === "ADMIN" ? "All bookings" : "My bookings";
  const title = {
    portal: { MEMBER: "Member dashboard", TRAINER: "Trainer dashboard", ADMIN: "Reception" }[role],
    account: "My account",
    classes: schedule,
    bookings,
    pass: "My QR pass",
    gate: "Gate scanner",
    attendance: "Attendance",
  }[active];
  const initials = user.fullName
    .split(/\s+/)
    .slice(0, 2)
    .map((word) => word[0])
    .join("")
    .toUpperCase();
  return (
    <div className="shell">
      <aside>
        <Brand />
        <nav aria-label="Workspace">
          <Link href={portalPath[role]} aria-current={active === "portal" ? "page" : undefined}>
            <Icon name="user" /> Dashboard
          </Link>
          {role === "MEMBER" && (
            <Link aria-current={active === "pass" ? "page" : undefined} href="/pass">
              <Icon name="qr" />
              My QR pass
            </Link>
          )}
          {role === "ADMIN" && (
            <>
              <Link aria-current={active === "gate" ? "page" : undefined} href="/gate">
                <Icon name="scan" />
                Gate scanner
              </Link>
              <Link aria-current={active === "attendance" ? "page" : undefined} href="/attendance">
                <Icon name="clock" />
                Attendance
              </Link>
            </>
          )}
          <Link aria-current={active === "classes" ? "page" : undefined} href="/classes">
            <Icon name="calendar" />
            {schedule}
          </Link>
          {role !== "TRAINER" && (
            <Link aria-current={active === "bookings" ? "page" : undefined} href="/bookings">
              <Icon name="ticket" />
              {bookings}
            </Link>
          )}
          <Link aria-current={active === "account" ? "page" : undefined} href="/account">
            <Icon name="user" />
            My account
          </Link>
        </nav>
        <details className="profile">
          <summary aria-label="Account menu">
            <span className="avatar">{initials}</span>
            <span>
              {user.fullName}
              <small>{role.toLowerCase()}</small>
            </span>
            <Icon name="down" />
          </summary>
          <div className="panel">
            <Link href="/account">My account</Link>
            <AuthForm mode="logout" />
          </div>
        </details>
      </aside>
      <main className="workspace">
        <header>
          <h1>{title}</h1>
          {active !== "account" && (
            <span>
              <Icon name="clock" />
              Riyadh time
            </span>
          )}
        </header>
        <Notifications>{children}</Notifications>
      </main>
    </div>
  );
}
