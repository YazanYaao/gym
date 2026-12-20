import { portalViewer, Shell } from "../ui/shell";
import { Reception } from "../ui/reception";
export default async function Admin() {
  const { user } = await portalViewer("ADMIN");
  return (
    <Shell user={user} active="portal">
      <Reception />
    </Shell>
  );
}
