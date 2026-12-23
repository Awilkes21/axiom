"use client";
import { beginProvider, getProviders, identityError, providerNames } from "@/lib/identities";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ArrowUpRight } from "lucide-react";
import { Brand, Problem } from "@/components/ui";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { useProviderRedirect } from "@/hooks/use-provider-redirect";
import { useAction, useRequest } from "@/hooks/use-request";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { GoogleButton } from "./google-button";
import { loginUser, signupUser, googleSignIn, getCurrentUser } from "@/lib/api/endpoints";
import "./access.css";

export function Access({ signup = false }: { signup?: boolean }) {
  const params = useSearchParams(),
    router = useRouter();
  const redirect = params.get("redirect") ?? "";
  const safe =
    /^\/(?![\\/])/.test(redirect) && !/[\r\n\t]/.test(redirect) ? redirect : "/dashboard";
  const [email, update] = useState(""),
    [password, write] = useState(""),
    [name, edit] = useState("");
  const result = params.get("identity");
  const enrolling = result === "enroll";
  const providers = useRequest("providers-" + result, getProviders);
  const pending = enrolling ? providers.data?.pending : null;
  const connect = pending
    ? { provider: pending.provider, reference: pending.reference }
    : undefined;
  const methods = providers.data?.available ?? [];
  const games = methods.filter((key) => key !== "google" && key !== "discord");
  const { leaving, visit } = useProviderRedirect();
  const { run, busy: working, error, fail } = useAction();
  const busy = working || leaving;
  const other = new URLSearchParams();
  if (redirect) other.set("redirect", safe);
  const cancelSearch = other.size ? "?" + other : "";
  if (enrolling) other.set("identity", "enroll");
  useEffect(() => {
    if (result === "linked") {
      localStorage.removeItem("axiom.team");
      localStorage.setItem("axiom.sessionChanged", String(Date.now()));
    }
    if (result !== "success") return;
    let active = true;
    void getCurrentUser().then(({ data }) => {
      if (!active) return;
      if (!data?.user) return fail("Please sign in again.");
      localStorage.removeItem("axiom.jwt");
      localStorage.setItem("axiom.sessionChanged", String(Date.now()));
      router.replace(safe);
    });
    return () => {
      active = false;
    };
  }, [result, safe, router, fail]);
  function providerButton(key: string) {
    return (
      <button
        key={key}
        className="secondary login-provider"
        type="button"
        disabled={busy}
        onClick={() => void run(() => beginProvider(key, safe), visit)}
      >
        Continue with {providerNames[key]}
        <ArrowUpRight size={16} />
      </button>
    );
  }
  useUnsavedChanges(!!(email || password || name) && !busy);
  function signedIn() {
    localStorage.removeItem("axiom.jwt");
    localStorage.setItem("axiom.sessionChanged", String(Date.now()));
    router.replace(safe);
  }
  return (
    <main className="access">
      <aside>
        <div className="access-brand">
          <Brand />
          <ThemeToggle />
        </div>
        <div>
          <p className="overline">Axiom / Team practice</p>
          <h2>
            Set the
            <br />
            schedule<span>.</span>
          </h2>
        </div>
        <div className="print" aria-hidden="true">
          {Array.from({ length: 24 }, (_, i) => (
            <i key={i} style={{ height: 25 + Math.sin(i / 3) * 22 + i * 2 + "%" }} />
          ))}
        </div>
      </aside>
      <div className="gateway">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            if (enrolling && !connect) return;
            void run(
              () =>
                signup
                  ? signupUser(email.trim(), password, name.trim(), connect)
                  : loginUser(email.trim(), password, connect),
              signedIn,
            );
          }}
        >
          <h1>{signup ? "Create account" : "Sign in"}</h1>
          {result === "linked" && (
            <p role="status">Account connected. Sign in again to continue.</p>
          )}
          {result === "success" && !error && <small role="status">Signing in…</small>}
          <Problem text={identityError(result)} />
          <Problem text={providers.error} retry={providers.refresh} />
          {enrolling ? (
            <div className="pending-link">
              {pending ? (
                <>
                  <strong>
                    {providerNames[pending.provider]} verified
                    {pending.label ? " · " + pending.label : ""}
                  </strong>
                  <p>
                    {signup
                      ? "Set up email and password access to finish creating your account."
                      : "Enter your Axiom email and password to connect this account."}
                  </p>
                  {!signup && methods.includes("google") && (
                    <p>
                      Usually sign in with Google?{" "}
                      <Link href={"/login" + cancelSearch} className="link">
                        Sign in with Google first
                      </Link>
                      , then connect {providerNames[pending.provider]} in Profile.
                    </p>
                  )}
                </>
              ) : (
                <p>
                  {providers.loading
                    ? "Checking connection…"
                    : providers.error
                      ? ""
                      : "This connection expired. Please start again."}
                </p>
              )}
              <Link href={"/login" + cancelSearch} className="link">
                Use another method
              </Link>
            </div>
          ) : (
            <>
              <div className="signin-options">
                <GoogleButton
                  purpose="signin"
                  disabled={busy}
                  onCredential={(credential) => run(() => googleSignIn(credential), signedIn)}
                />
                {methods.includes("discord") && providerButton("discord")}
                {games.length === 1
                  ? providerButton(games[0])
                  : games.length > 1 && (
                      <details>
                        <summary>More sign-in options</summary>
                        <div className="signin-options">{games.map(providerButton)}</div>
                      </details>
                    )}
              </div>
              {!!methods.length && <div className="google-divider">or use email</div>}
            </>
          )}
          {signup && (
            <label>
              Display name (optional)
              <input
                maxLength={50}
                autoComplete="nickname"
                value={name}
                onChange={(e) => edit(e.target.value)}
              />
            </label>
          )}
          <label>
            Email
            <input
              required
              maxLength={255}
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => update(e.target.value)}
            />
          </label>
          <label>
            Password
            <input
              required
              type="password"
              autoComplete={signup ? "new-password" : "current-password"}
              minLength={signup ? 15 : 1}
              value={password}
              onChange={(e) => write(e.target.value)}
            />
            {signup && <small>Use at least 15 characters.</small>}
          </label>
          <Problem text={error} />
          <button className="primary" disabled={busy || (enrolling && !connect)}>
            {busy
              ? "Please wait…"
              : connect
                ? signup
                  ? "Create account and connect"
                  : "Sign in and connect"
                : signup
                  ? "Create account"
                  : "Sign in"}
            <ArrowRight />
          </button>
          <p className="muted">
            {signup ? "Already have an account?" : "New to Axiom?"}{" "}
            <Link
              className="link"
              href={(signup ? "/login" : "/signup") + (other.size ? "?" + other : "")}
            >
              {signup ? "Sign in" : "Create account"}
            </Link>
          </p>
          <div className="access-links">
            <Link href="/support">Support</Link>
            <Link href="/privacy">Privacy Policy</Link>
            <Link href="/terms">Terms of Service</Link>
          </div>
        </form>
      </div>
    </main>
  );
}
