import Link from "next/link";
import { AuthForm } from "../auth-form";

export default function LoginPage() {
  return (
    <>
      <h1>Welcome back</h1>
      <AuthForm mode="login" />
      <p>New to the gym? <Link href="/register">Create an account</Link></p>
    </>
  );
}
