import { Suspense } from "react";
import { AuthForm } from "../auth-form";
import { Skeleton } from "../ui/shared";
import { Shell, viewer } from "../ui/shell";

async function Profile() {
  const { user } = await viewer();
  return (
    <Shell user={user} active="account">
      <section className="panel account">
        <dl>
          <dt>Full name</dt>
          <dd>{user.fullName}</dd>
          <dt>Email</dt>
          <dd>{user.email}</dd>
          <dt>Role</dt>
          <dd>{user.role}</dd>
        </dl>
        <AuthForm mode="logout" />
      </section>
    </Shell>
  );
}

export default function AccountPage() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Profile />
    </Suspense>
  );
}
