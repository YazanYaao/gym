import { redirect } from "next/navigation";
import { viewer } from "../ui/shell";
import { portalPath } from "@/lib/authorization/portal";
export default async function Portal() {
  const { user } = await viewer();
  redirect(portalPath[user.role]);
}
