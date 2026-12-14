import { Suspense } from "react";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { cookieName, currentUser } from "@/lib/auth/session";
import { AuthForm } from "../auth-form";

async function Profile() {
  const token = (await cookies()).get(cookieName)?.value;
  const user = await currentUser(token).catch(() => {
    console.error("Account lookup unavailable");
    return undefined;
  });
  if (user === undefined) {
    return <p role="alert">Account temporarily unavailable. Please reload to try again.</p>;
  }
  if (!user) redirect("/login");

  return (
    <>
      <h1>My account</h1>
      <dl>
        <dt>Full name</dt><dd>{user.fullName}</dd>
        <dt>Email</dt><dd>{user.email}</dd>
        <dt>Role</dt><dd>{user.role}</dd>
      </dl>
      <AuthForm mode="logout" />
    </>
  );
}

export default function AccountPage() {
  return <Suspense fallback={<p>Loading account…</p>}><Profile /></Suspense>;
}
