"use client";

import { createContext, useContext, type ReactNode } from "react";
import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import { usePathname } from "next/navigation";
import { Brand } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import type { User } from "@/types/domain";
import { getCurrentUser } from "@/lib/api/endpoints";
import { ThemeToggle } from "./theme-toggle";
import "./public-shell.css";

const SignedIn = createContext(false);
export const usePublicSession = () => useContext(SignedIn);

export function PublicShell({ children }: { children: ReactNode }) {
  const route = usePathname();
  // Public content stays readable even when the workspace API is unavailable.
  const { data } = useRequest<{ user?: User }>("public-session", getCurrentUser);
  const signed = !!data?.user;
  return (
    <SignedIn.Provider value={signed}>
      <div className="public-site">
        <a href="#content" className="skip">
          Skip to content
        </a>
        <header className="public-header">
          <div className="shell">
            <Brand />
            <nav aria-label="Primary">
              <Link href="/#how-it-works">How it works</Link>
              <Link href="/#games">Games</Link>
              <Link href="/support" aria-current={route === "/support" ? "page" : undefined}>
                Support
              </Link>
            </nav>
            <div className="public-actions">
              <ThemeToggle />
              <Link href={signed ? "/profile" : "/login"}>{signed ? "Profile" : "Sign in"}</Link>
              <Link className="primary" href={signed ? "/dashboard" : "/signup"}>
                {signed ? "Open schedule" : "Create account"} <ArrowUpRight />
              </Link>
            </div>
          </div>
        </header>
        <main id="content">{children}</main>
        <footer className="public-footer">
          <div className="shell">
            <Brand />
            <div>
              <Link href="/support">Support</Link>
              <Link href="/privacy">Privacy Policy</Link>
              <Link href="/terms">Terms of Service</Link>
            </div>
          </div>
        </footer>
      </div>
    </SignedIn.Provider>
  );
}
