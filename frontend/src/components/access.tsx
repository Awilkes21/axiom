"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight } from "lucide-react";
import { Brand, Problem } from "@/components/ui";
import { useAction } from "@/hooks/use-request";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { GoogleButton } from "./google-button";
import { loginUser, signupUser, googleSignIn } from "@/lib/api/endpoints";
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
  const { run, busy, error } = useAction();
  useUnsavedChanges(!!(email || password || name) && !busy);
  function signedIn() {
    localStorage.removeItem("axiom.jwt");
    localStorage.setItem("axiom.sessionChanged", String(Date.now()));
    router.replace(safe);
  }
  return (
    <main className="access">
      <aside>
        <Brand />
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
            void run(
              () =>
                signup
                  ? signupUser(email.trim(), password, name.trim())
                  : loginUser(email.trim(), password),
              signedIn,
            );
          }}
        >
          <h1>{signup ? "Create account" : "Sign in"}</h1>
          <GoogleButton
            purpose="signin"
            disabled={busy}
            onCredential={(credential) => run(() => googleSignIn(credential), signedIn)}
          />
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
          <button className="primary" disabled={busy}>
            {busy ? "Please wait…" : signup ? "Create account" : "Sign in"}
            <ArrowRight />
          </button>
          <p className="muted">
            {signup ? "Already have an account?" : "New to Axiom?"}{" "}
            <Link
              className="link"
              href={
                (signup ? "/login" : "/signup") +
                (redirect ? "?redirect=" + encodeURIComponent(safe) : "")
              }
            >
              {signup ? "Sign in" : "Create account"}
            </Link>
          </p>
        </form>
      </div>
    </main>
  );
}
