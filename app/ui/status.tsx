export function Status({ code }: { code: string }) {
  const label = code === "FROZEN" ? "SUSPENDED" : code === "NONE" ? "NO_MEMBERSHIP" : code;
  return (
    <span className={"state " + label}>
      {label.charAt(0) + label.slice(1).toLowerCase().replaceAll("_", " ")}
    </span>
  );
}
