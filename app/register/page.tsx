import { AuthPanel } from "../ui/shared";
import Link from "next/link";
import { AuthForm } from "../auth-form";

export default function RegisterPage() {
  return (
    <AuthPanel>
      <h1>Create an account</h1>
      <AuthForm mode="register" />
      <p>Already a member? <Link href="/login">Sign in</Link></p>
    </AuthPanel>
  );
}
