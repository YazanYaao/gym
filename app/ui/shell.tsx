import { Notifications } from "./feedback";
import Link from "next/link";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cookieName, currentUser, type CurrentUser } from "@/lib/auth/session";
import { AuthForm } from "../auth-form";
import { Brand, Icon } from "./shared";

export async function viewer() {
  const token = (await cookies()).get(cookieName)?.value;
  const user = await currentUser(token);
  if (!user) redirect("/login");
  return { user, token };
}

export function Shell({
  user,
  active,
  children,
}: {
  user: CurrentUser;
  active: "classes" | "bookings" | "account";
  children: React.ReactNode;
}) {
  const role = user.role;
  const schedule = role === "TRAINER" ? "Assigned classes" : "Class schedule";
  const bookings = role === "ADMIN" ? "All bookings" : "My bookings";
  const title = active === "account" ? "My account" : active === "classes" ? schedule : bookings;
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
