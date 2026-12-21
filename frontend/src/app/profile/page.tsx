"use client";
import Link from "next/link";
import { useState } from "react";
import { useWorkspace } from "@/components/layout/page-shell";
import { useClock } from "@/components/layout/local-clock";
import { useAction } from "@/hooks/use-request";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { useBackendHealth } from "@/hooks/use-backend-health";
import { updateCurrentUser } from "@/lib/api/endpoints";
import { clearAuthToken } from "@/lib/auth/token";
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
  const [password, write] = useState(""),
    [confirmation, retype] = useState("");
  const { busy, error, run, fail } = useAction();
  const changed = fields.filter((k) => values[k] !== (user[k] ?? ""));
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
            clearAuthToken();
            localStorage.removeItem("axiom.team");
            location.assign("/login");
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
            if (password !== confirmation) return fail("Passwords do not match.");
            const patch = Object.fromEntries(changed.map((k) => [k, values[k].trim()]));
            void run(
              () => updateCurrentUser({ ...patch, ...(password ? { password } : {}) }),
              ({ user: updated }) => {
                set({
                  ...values,
                  ...Object.fromEntries(fields.map((k) => [k, updated[k] ?? ""])),
                });
                write("");
                retype("");
                refresh();
                notify("Profile saved.");
              },
            );
          }}
        >
          <div className="pair">
            {fields.slice(0, 4).map((k, i) => (
              <label key={k}>
                {["Email", "Display name", "Discord handle", "Home time zone (reference)"][i]}
                <input
                  type={i === 0 ? "email" : "text"}
                  required={i === 0}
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
            <summary>Change password</summary>
            <div className="pair">
              <label>
                New password
                <input
                  type="password"
                  autoComplete="new-password"
                  minLength={8}
                  placeholder="At least 8 characters"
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
          <Problem text={error} />
          <div>
            <button disabled={!dirty || busy} className="primary">
              {busy ? "Saving…" : "Save changes"}
            </button>
          </div>
        </form>
        <aside className="panel stack">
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
