import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gym | Account",
  description: "Sign in or create your gym account.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en">
      <body>
        <main>
          <div className="brand" aria-label="Gym">
            <span aria-hidden="true"><i /><i /><i /></span>GYM
          </div>
          {children}
        </main>
      </body>
    </html>
  );
}
