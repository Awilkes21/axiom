"use client";
import Link from "next/link";
import { useState } from "react";
import { useWorkspace } from "@/components/layout/page-shell";
import { useClock } from "@/components/layout/local-clock";
import { useAction } from "@/hooks/use-request";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useBackendHealth } from "@/hooks/use-backend-health";
import { GoogleButton } from "@/components/google-button";
import { updateCurrentUser, logout, changeGoogleLink } from "@/lib/api/endpoints";
import { Title, Problem } from "@/components/ui";
import type { User } from "@/types/domain";

export default function Profile() {
  const { user } = useWorkspace();
  return user && <Settings user={user} />;
}
function Settings({ user }: { user: User }) {
  const { refresh, notify } = useWorkspace();
  const { format, setFormat } = useClock();
  const deviceZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const { status, loading, errorMessage } = useBackendHealth();
  const fields = ["email", "displayName", "discordHandle", "timezone", "bio"] as const;
  const [values, set] = useState({
    email: user.email,
    displayName: user.displayName ?? "",
    discordHandle: user.discordHandle ?? "",
    timezone: user.timezone ?? "",
    bio: user.bio ?? "",
  });
  const [currentPassword, confirmWith] = useState("");
  const [password, write] = useState(""),
    [confirmation, retype] = useState("");
  const [linkPassword, setLinkPassword] = useState("");
  const googleOnly = user.hasPassword === false;
  const link = useAction();
  const { busy: saving, error, run, fail } = useAction();
  const busy = saving || link.busy;
  const changed = fields.filter((k) => values[k] !== (user[k] ?? ""));
  const sensitive = changed.includes("email") || !!password;
  function leave() {
    localStorage.removeItem("axiom.team");
    localStorage.setItem("axiom.sessionChanged", String(Date.now()));
    location.replace("/login");
  }
  async function save(credential?: string) {
    if (password !== confirmation) return fail("Passwords do not match.");
    if (sensitive && googleOnly && !credential)
      return fail("Confirm your new password with Google.");
    const patch = Object.fromEntries(changed.map((k) => [k, values[k].trim()]));
    return run(
      () =>
        updateCurrentUser({
          ...patch,
          ...(sensitive ? (googleOnly ? { credential } : { currentPassword }) : {}),
          ...(password ? { password } : {}),
        }),
      ({ user: updated }) => {
        if (sensitive) return leave();
        set({ ...values, ...Object.fromEntries(fields.map((k) => [k, updated[k] ?? ""])) });
        refresh();
        notify("Profile saved.");
      },
    );
  }
  const dirty = !!(changed.length || password || confirmation);
  useUnsavedChanges(dirty && !busy);
  return (
    <>
      <Title title="Profile">
        {user.moderator && (
          <Link className="secondary" href="/moderation">
            Report queue
          </Link>
        )}
        <button
          className="secondary"
          disabled={busy}
          onClick={() => {
            if (dirty && !confirm("Discard changes and sign out?")) return;
            void run(logout, leave);
          }}
        >
          Sign out
        </button>
      </Title>
      <div className="columns">
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <div className="pair">
            {fields.slice(0, 4).map((k, i) => (
              <label key={k}>
                {["Email", "Display name", "Discord handle", "Home time zone (reference)"][i]}
                <input
                  type={i === 0 ? "email" : "text"}
                  required={i === 0}
                  readOnly={i === 0 && googleOnly}
                  autoComplete={["email", "nickname", "off", "off"][i]}
                  maxLength={i > 1 ? 64 : i === 1 ? 50 : 255}
                  placeholder={i === 3 ? deviceZone : undefined}
                  value={values[k]}
                  onChange={(e) => set({ ...values, [k]: e.target.value })}
                />
              </label>
            ))}
          </div>
          <label>
            Bio
            <textarea
              value={values.bio}
              rows={4}
              maxLength={500}
              onChange={(e) => set({ ...values, bio: e.target.value })}
            />
          </label>
          <details className="rule">
            <summary>{googleOnly ? "Add a password" : "Change password"}</summary>
            <div className="pair">
              <label>
                New password
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={15}
                  placeholder="At least 15 characters"
                  value={password}
                  onChange={(e) => write(e.target.value)}
                />
              </label>
              <label>
                Confirm password
                <input
                  type="password"
                  autoComplete="new-password"
                  required={!!password}
                  value={confirmation}
                  onChange={(e) => retype(e.target.value)}
                />
              </label>
            </div>
          </details>
          {sensitive && !googleOnly && (
            <label>
              Current password
              <input
                type="password"
                autoComplete="current-password"
                required
                value={currentPassword}
                onChange={(e) => confirmWith(e.target.value)}
              />
              <small>Changing your email or password signs you out on all devices.</small>
            </label>
          )}
          <Problem text={error} />
          {googleOnly && password ? (
            <div className="google-connect stack">
              <small>
                Confirm with Google to add your password. This signs you out on all devices.
              </small>
              {password === confirmation && password.length >= 15 ? (
                <GoogleButton purpose="confirm" disabled={busy} onCredential={save} />
              ) : (
                <small>Enter matching passwords of at least 15 characters.</small>
              )}
            </div>
          ) : (
            <div>
              <button disabled={!dirty || busy} className="primary">
                {busy ? "Saving…" : "Save changes"}
              </button>
            </div>
          )}
        </form>
        <aside className="panel stack">
          {(user.googleEnabled || user.googleLinked) && (
            <div className="stack">
              <h3>{user.googleLinked ? "Google connected" : "Connect Google"}</h3>
              {googleOnly ? (
                <p className="muted">
                  You sign in with Google. Add a password to change your email or disconnect
                  Google.
                </p>
              ) : (
                <details>
                  <summary>
                    {user.googleLinked ? "Disconnect Google" : "Use Google to sign in"}
                  </summary>
                  <div className="stack">
                    {!user.googleLinked && <p>Choose the Google account for {user.email}.</p>}
                    <label>
                      Axiom password
                      <input
                        type="password"
                        autoComplete="current-password"
                        value={linkPassword}
                        onChange={(e) => setLinkPassword(e.target.value)}
                      />
                    </label>
                    <small>
                      This change signs you out on all devices.
                      {dirty && " Save your profile changes first."}
                    </small>
                    {user.googleLinked ? (
                      <button
                        type="button"
                        className="secondary"
                        disabled={!linkPassword || dirty || busy}
                        onClick={() => void link.run(() => changeGoogleLink(linkPassword), leave)}
                      >
                        Disconnect Google
                      </button>
                    ) : (
                      linkPassword &&
                      !dirty && (
                        <div className="google-connect">
                          <GoogleButton
                            purpose="link"
                            disabled={busy}
                            onCredential={(credential) =>
                              link.run(() => changeGoogleLink(linkPassword, credential), leave)
                            }
                          />
                        </div>
                      )
                    )}
                    <Problem text={link.error} />
                  </div>
                </details>
              )}
            </div>
          )}
          <div>
            <h3>Local time</h3>
            <p className="muted">Times follow this device’s time zone.</p>
            <p>{deviceZone.replaceAll("_", " ")}</p>
          </div>
          <div>
            <div className="tabs" role="group" aria-label="Time format">
              {(["12h", "24h"] as const).map((f) => (
                <button
                  type="button"
                  key={f}
                  aria-pressed={format === f}
                  onClick={() => setFormat(f)}
                >
                  {f === "12h" ? "12-hour · 7:00 PM" : "24-hour · 19:00"}
                </button>
              ))}
            </div>
            <small>Saved automatically on this device.</small>
          </div>
          <div className="rule between">
            Backend status{" "}
            <span className="mono">
              {loading ? "Checking…" : errorMessage ? "Unavailable" : status}
            </span>
          </div>
        </aside>
      </div>
    </>
  );
}
