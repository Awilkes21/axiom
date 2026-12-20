import { Suspense } from "react";
import { PageShell } from "@/components/layout/page-shell";
import { Loading } from "@/components/ui";
import type { Metadata } from "next";
import "@fontsource-variable/public-sans/index.css";
import "@fontsource/barlow-condensed/latin-700.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Axiom • Scrim scheduling",
  description: "Plan practice, find opponents and manage your competitive roster.",
};
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>
        <Suspense fallback={<Loading />}>
          <PageShell>{children}</PageShell>
        </Suspense>
      </body>
    </html>
  );
}
