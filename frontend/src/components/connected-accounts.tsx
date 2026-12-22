"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import { useProviderRedirect } from "@/hooks/use-provider-redirect";
import { useAction, useRequest } from "@/hooks/use-request";
import {
  beginProvider,
  disconnectProvider,
  getProviders,
  identityError,
  providerNames,
} from "@/lib/identities";
import { changeGoogleLink } from "@/lib/api/endpoints";
import { GoogleButton } from "./google-button";
import { Problem } from "./ui";
import type { User } from "@/types/domain";
import "./connected-accounts.css";

export function ConnectedAccounts({
  user,
  dirty,
  leave,
}: {
  user: User;
  dirty: boolean;
  leave: () => void;
}) {
  const { data, error: loadError, refresh } = useRequest("connections", getProviders);
  const { busy, error, run, fail } = useAction();
  const [chosen, setChosen] = useState("");
  const [password, setPassword] = useState("");
  const { leaving, visit } = useProviderRedirect();
  const issue = identityError(useSearchParams().get("identity"));
  const googleOnly = user.hasPassword === false;
  const methods = Array.from(
    new Set([...(data?.available ?? []), ...(user.identities ?? []).map((i) => i.provider)]),
  );
  const disabled = busy || dirty || leaving;
  function choose(id: string) {
    setPassword("");
    fail("");
    setChosen(chosen === id ? "" : id);
  }
  async function submit(provider: string, linked: boolean, credential?: string) {
    if (disabled) return;
    const proof = credential ? { credential } : { currentPassword: password };
    if (provider === "google") return run(() => changeGoogleLink(password, credential), leave);
    if (linked) return run(() => disconnectProvider(provider, proof), leave);
    return run(() => beginProvider(provider, undefined, proof), visit);
  }
  if (!methods.length && !loadError && !issue) return null;
  return (
    <section className="connections" aria-label="Connected accounts">
      <h3>Connected accounts</h3>
      <Problem text={loadError} retry={refresh} />
      {!chosen && <Problem text={issue} />}
      {methods.map((provider) => {
        const account = user.identities?.find((i) => i.provider === provider);
        const linked = !!account;
        const google = provider === "google";
        const locked = google && googleOnly;
        const active = chosen === provider;
        const label = providerNames[provider] ?? provider;
        const verb = linked ? "Disconnect" : "Connect";
        return (
          <div className="connection" key={provider}>
            <div className="between">
              <div>
                <strong>{label}</strong>
                {linked && <small>{account.label || "Connected"}</small>}
              </div>
              {locked ? (
                <small>Primary sign-in</small>
              ) : (
                <button
                  type="button"
                  className={linked ? "subtle" : "link"}
                  onClick={() => choose(provider)}
                  disabled={busy || leaving}
                  aria-expanded={active}
                  aria-label={(active ? "Cancel" : verb) + " " + label}
                >
                  {active ? "Cancel" : verb}
                </button>
              )}
            </div>
            {locked && <small>Add a password before disconnecting Google.</small>}
            {active && (
              <div className="stack connection-action">
                {dirty ? (
                  <small>Save or discard your profile changes first.</small>
                ) : (
                  <>
                    {google && !linked && (
                      <small>Choose the Google account for {user.email}.</small>
                    )}
                    {!googleOnly && (
                      <label>
                        Axiom password
                        <input
                          type="password"
                          autoComplete="current-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          disabled={busy}
                        />
                      </label>
                    )}
                    <small>
                      {googleOnly ? "Confirm with Google. " : ""}
                      {verb}ing {label} signs you out on all devices.
                    </small>
                    {(google && !linked) || googleOnly ? (
                      (password || googleOnly) && (
                        <div className="google-connect">
                          <GoogleButton
                            purpose={googleOnly ? "confirm" : "link"}
                            disabled={disabled}
                            onCredential={(token) => submit(provider, linked, token)}
                          />
                        </div>
                      )
                    ) : (
                      <button
                        type="button"
                        className="secondary"
                        disabled={disabled || !password}
                        onClick={() => void submit(provider, linked)}
                      >
                        {busy || leaving
                          ? "Please wait…"
                          : linked
                            ? "Disconnect " + label
                            : "Continue with " + label}
                      </button>
                    )}
                    <Problem text={error} />
                  </>
                )}
              </div>
            )}
          </div>
        );
      })}
    </section>
  );
}
