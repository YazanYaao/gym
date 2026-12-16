import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gym | Class studio",
  description: "Explore your gym schedule and manage class bookings.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return <html lang="en"><body>{children}</body></html>;
}
