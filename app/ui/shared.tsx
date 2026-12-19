import type { ReactNode } from "react";

const paths = {
 qr:"M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h3v3h4v4h-4m-3 0v-2m7-5h-1",
 scan:"M3 9V4h5m8 0h5v5M3 15v5h5m8 0h5v-5M3 12h18",
  calendar:
    "M5 5h14q2 0 2 2v12q0 2-2 2H5q-2 0-2-2V7q0-2 2-2M7 3v4m10-4v4M3 10h18M8 14h1m3 0h1m3 0h1m-9 3h1m3 0h1",
  ticket: "M5 3h14v18l-7-4-7 4zM9 10l2 2 4-4",
  user: "M4 21v-2a8 6 0 0 1 16 0v2M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0",
  left: "M15 6l-6 6 6 6",
  right: "M9 6l6 6-6 6",
  down: "M6 9l6 6 6-6",
  clock: "M21 12a9 9 0 1 1-18 0 9 9 0 1 1 18 0M12 7v5l3 2",
  search: "M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6",
  strength: "M7 17l10-10M2 14l8 8M1 18l5 5m8-21 8 8m-4-9 5 5M5 11l8 8M11 5l8 8",
  flow: "M12 20C4 20 2 15 2 9c6 0 10 5 10 11Zm0 0c8 0 10-5 10-11-6 0-10 5-10 11ZM7 10q0-4 5-8 5 4 5 8",
  cycle: "M9 16a4 4 0 1 1-8 0 4 4 0 1 1 8 0m14 0a4 4 0 1 1-8 0 4 4 0 1 1 8 0M5 16l5-8h6l3 8M8 5h4m3 0h3",
  energy: "M14 2 4 14h7l-1 8 10-13h-7z",
  close: "M6 6l12 12M6 18 18 6",
  check: "M4 12l5 5L20 6",
};

export function Icon({ name }: { name: keyof typeof paths }) {
  return (
    <svg
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d={paths[name]} />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <span aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      GYM
    </div>
  );
}

export function AuthPanel({ children }: { children: ReactNode }) {
  return (
    <main className="auth">
      <Brand />
      {children}
    </main>
  );
}

export function Skeleton() {
  return (
    <div className="skeleton" role="status">
      Loading…
      <div />
      <div />
      <div />
    </div>
  );
}

export function Empty({ children }: { children: ReactNode }) {
  return (
    <section className="panel empty">
      <Icon name="calendar" />
      <h2>No classes to show</h2>
      {children}
    </section>
  );
}

export function Badge({ children }: { children: ReactNode }) {
  return <span className="badge">{children}</span>;
}
