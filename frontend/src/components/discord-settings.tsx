"use client";
import { useState } from "react";
import { ArrowUpRight } from "lucide-react";
import { useAction, useRequest } from "@/hooks/use-request";
import { apiFetch } from "@/lib/api/client";
import { day } from "@/lib/schedule";
import { useClock } from "./layout/local-clock";
import { Loading, Problem, Status } from "./ui";
import "./discord-settings.css";

const destinations = {
  schedule: {
    title: "Team schedule",
    description: "Confirmed scrims, changes and reminders.",
    events: {
      confirmed: "Scrim confirmed",
      changed: "Time or format changed",
      canceled: "Scrim canceled",
    },
  },
  managers: {
    title: "Manager alerts",
    description: "Applications, invitations and counteroffers.",
    events: {
      application: "New application",
      invitation: "Direct invitation",
      offer: "Proposals and counteroffers",
    },
  },
};
const leads = [
  [15, "15 min"],
  [30, "30 min"],
  [60, "1 hr"],
  [120, "2 hr"],
  [1440, "1 day"],
] as const;
type Audience = keyof typeof destinations;
type Connection = {
  audience: Audience;
  name: string;
  channelId: string;
  guildId: string;
  events: string[];
  reminders: number[];
  lastError: string | null;
  lastSentAt: string | null;
  paused: boolean;
};
type Settings = { enabled: boolean; connections: Connection[] };

function request(path: string, method = "GET", body?: object) {
  return apiFetch<Settings>(path, {
    method,
    auth: true,
    redirectOnUnauthorized: true,
    body: JSON.stringify(body),
  });
}
function toggle<T>(list: T[], item: T) {
  return list.includes(item) ? list.filter((value) => value !== item) : [...list, item];
}

export function DiscordSettings({ teamId }: { teamId: number }) {
  const path = "/teams/" + teamId + "/discord";
  const { data, loading, error, refresh } = useRequest(path, () => request(path));
  const [saved, update] = useState<Settings>();
  const [editing, edit] = useState<Audience>();
  const [notice, report] = useState("");
  const { run, busy, error: failure, fail } = useAction();
  const settings = saved ?? data;
  if (loading) return <Loading label="Checking Discord…" />;
  if (!settings) return <Problem text={error} retry={refresh} />;
  return (
    <section className="discord-settings stack">
      {!settings.enabled && (
        <Problem text="Discord delivery is off. Ask your server administrator to configure DISCORD_WEBHOOK_KEY." />
      )}
      {notice && (
        <p role="status" className="accent">
          {notice}
        </p>
      )}
      {(Object.keys(destinations) as Audience[]).map((audience) => {
        const { title, description } = destinations[audience];
        const connection = settings.connections.find((item) => item.audience === audience);
        const open = editing === audience;
        const target = path + "/" + audience;
        function change(method: string, message: string, body?: object) {
          report("");
          void run(
            async () => {
              const result = await request(
                target + (method === "POST" ? "/test" : ""),
                method,
                body,
              );
              if (method === "POST" && result.error) {
                const latest = await request(path);
                if (latest.data) update(latest.data);
              }
              return result;
            },
            (next) => {
              update(next);
              report(message);
              if (method !== "POST") edit(undefined);
            },
          );
        }
        return (
          <div key={audience} className="discord-target stack" role="group" aria-label={title}>
            <div className="between">
              <div className="grow">
                <h3>{title}</h3>
                {connection ? (
                  <div className="inline">
                    <Status
                      value={
                        connection.paused || !settings.enabled
                          ? "canceled"
                          : connection.lastError
                            ? "pending"
                            : "confirmed"
                      }
                      label={
                        connection.paused || !settings.enabled
                          ? "Paused"
                          : connection.lastError
                            ? "Delivery issue"
                            : "Connected"
                      }
                    />
                    <a
                      className="link"
                      href={
                        "https://discord.com/channels/" +
                        connection.guildId +
                        "/" +
                        connection.channelId
                      }
                      target="_blank"
                      rel="noreferrer"
                    >
                      {connection.name}
                      <ArrowUpRight size={14} />
                    </a>
                  </div>
                ) : (
                  !open && <small>{description}</small>
                )}
              </div>
              <button
                className={open ? "link" : "secondary"}
                aria-expanded={open}
                disabled={busy || (!settings.enabled && !connection)}
                onClick={() => {
                  report("");
                  fail("");
                  edit(open ? undefined : audience);
                }}
              >
                {open ? "Close setup" : connection ? "Manage" : "Connect"}
              </button>
            </div>
            {open && (
              <Channel
                audience={audience}
                connection={connection}
                busy={busy}
                enabled={settings.enabled}
                error={failure}
                save={(body) =>
                  change("PUT", title + (connection ? " updated." : " connected."), body)
                }
                test={() => change("POST", "Test sent to " + connection?.name + ".")}
                disconnect={() => {
                  if (confirm("Disconnect " + title + " and discard pending notifications?"))
                    change("DELETE", title + " disconnected.");
                }}
              />
            )}
          </div>
        );
      })}
      {!editing && (
        <small>
          Use separate text channels for each audience. Discord displays times in each member’s
          local time zone.
        </small>
      )}
    </section>
  );
}

function Channel({
  audience,
  connection,
  busy,
  enabled,
  error,
  save,
  test,
  disconnect,
}: {
  audience: Audience;
  connection?: Connection;
  busy: boolean;
  enabled: boolean;
  error: string;
  save: (body: object) => void;
  test: () => void;
  disconnect: () => void;
}) {
  const { time } = useClock();
  const schedule = audience === "schedule";
  const options = destinations[audience].events;
  const [events, setEvents] = useState(connection?.events ?? Object.keys(options));
  const [reminders, setReminders] = useState(connection?.reminders ?? (schedule ? [30] : []));
  const [url, paste] = useState("");
  const [replace, replacing] = useState(!connection || !!connection.paused);
  const setup = replace || !!connection?.paused;
  const dirty =
    setup ||
    !connection ||
    events.length !== connection.events.length ||
    events.some((k) => !connection.events.includes(k)) ||
    reminders.length !== connection.reminders.length ||
    reminders.some((k) => !connection.reminders.includes(k));
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        save({ url: setup ? url.trim() : undefined, events, reminders });
      }}
    >
      {connection && (
        <div className="stack discord-delivery">
          <small>
            {connection.lastSentAt
              ? "Last sent " + day(connection.lastSentAt) + " at " + time(connection.lastSentAt)
              : "No messages sent yet."}
          </small>
          <div className="inline">
            <button
              type="button"
              className="secondary"
              disabled={busy || !enabled || dirty}
              onClick={test}
            >
              Send test
            </button>
            {enabled && !connection.paused && (
              <button
                className="link"
                type="button"
                disabled={busy}
                onClick={() => {
                  paste("");
                  replacing(!replace);
                }}
              >
                {replace ? "Keep webhook" : "Replace webhook"}
              </button>
            )}
          </div>
        </div>
      )}
      {enabled && (
        <>
          {setup && (
            <label>
              Discord webhook URL
              <input
                type="password"
                autoComplete="new-password"
                spellCheck={false}
                placeholder="Paste webhook URL"
                value={url}
                onChange={(e) => paste(e.target.value)}
                required
                disabled={busy}
              />
              <small>
                {!schedule && <strong>Choose a private manager channel. </strong>}Open Discord’s
                Server Settings → Integrations → Webhooks. Create a webhook and copy its URL.{" "}
                <a
                  className="link"
                  href="https://support.discord.com/hc/en-us/articles/228383668-Intro-to-Webhooks"
                  target="_blank"
                  rel="noreferrer"
                >
                  Setup guide <ArrowUpRight size={14} />
                </a>
              </small>
            </label>
          )}
          <div className="discord-events" role="group" aria-label="Notifications">
            {Object.entries(options).map(([key, label]) => (
              <label className="check" key={key}>
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={events.includes(key)}
                  onChange={() => setEvents(toggle(events, key))}
                />
                {label}
              </label>
            ))}
          </div>
          {schedule && (
            <div className="discord-events">
              <b>Remind before start</b>
              <div className="discord-leads" role="group" aria-label="Remind before start">
                {leads.map(([lead, label]) => (
                  <button
                    key={lead}
                    disabled={busy}
                    type="button"
                    className="secondary"
                    aria-pressed={reminders.includes(lead)}
                    onClick={() => setReminders(toggle(reminders, lead))}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          {!events.length && !reminders.length && (
            <small>Choose at least one notification.</small>
          )}
        </>
      )}
      <Problem text={error || connection?.lastError || undefined} />
      <div className="between">
        {enabled && (
          <button
            className="primary"
            disabled={
              busy || !dirty || (!events.length && !reminders.length) || (setup && !url.trim())
            }
          >
            {busy ? "Working…" : connection ? "Save changes" : "Connect channel"}
          </button>
        )}
        {connection && (
          <button className="danger" type="button" disabled={busy} onClick={disconnect}>
            Disconnect
          </button>
        )}
      </div>
    </form>
  );
}
