"use client";
import { useState } from "react";
import Link from "next/link";
import { useClock } from "@/components/layout/local-clock";
import { Empty, Problem, Loading, Status } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { getHistory } from "@/lib/api/discovery";
import { endTime, formatLabel } from "@/lib/practice";
import type { HistoryEntry } from "@/lib/discovery";
import type { Team } from "@/types/domain";

const labels = { scrims: "Scrim", offers: "Offer", applications: "Application" };
const views = {
  all: "All activity",
  completed: "Completed scrims",
  scrims: "Bookings & invites",
  applications: "Applications",
  offers: "Offers",
};
function date(iso: string) {
  return new Date(iso).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

export function History({
  team,
  rematch,
}: {
  team: Team;
  rematch: (entry: HistoryEntry) => void;
}) {
  const [filter, choose] = useState("all"),
    [offset, move] = useState(0);
  const { timeRange } = useClock();
  const entries = useRequest(team.id + "-" + filter + "-" + offset, () =>
    getHistory(team.id, filter, offset),
  );
  useRealtimeEvents((e) => {
    if (e.type.startsWith("scrim:") || e.type === "message:created") entries.refresh();
  });
  function page(n: number) {
    move(n);
    document.getElementById("history")?.scrollIntoView({ block: "start" });
  }
  return (
    <section id="history" className="stack">
      <div className="between">
        <select
          aria-label="History filter"
          value={filter}
          onChange={(e) => {
            choose(e.target.value);
            move(0);
          }}
        >
          {Object.entries(views).map(([key, v]) => (
            <option key={key} value={key}>
              {v}
            </option>
          ))}
        </select>
        <small>Most recent first</small>
      </div>
      {entries.loading ? (
        <Loading />
      ) : entries.error ? (
        <Problem text={entries.error} retry={entries.refresh} />
      ) : !entries.data?.entries.length ? (
        <Empty>No activity in this view yet.</Empty>
      ) : (
        <div className="rows">
          {entries.data.entries.map((item) => {
            const { opponent, opponentId, start, end, kind, status, format, changes } = item;
            const lobby = team.format.teamCount > 2;
            const completed = status === "completed";
            return (
              <article className="history-row" key={kind + item.id}>
                <div>
                  <span className="overline">
                    {kind === "scrims" && !completed && status !== "confirmed"
                      ? "Invitation"
                      : labels[kind]}
                  </span>
                  <Status value={status} />
                </div>
                <div className="grow">
                  <h3>{opponent || "Former team"}</h3>
                  <small>
                    {date(start)} · {timeRange(start, end, true)} · {formatLabel(format)}
                  </small>
                  {changes && (
                    <details>
                      <summary>
                        {changes.length === 1
                          ? "Original terms"
                          : changes.length + " proposed dates"}
                      </summary>
                      {changes.map((c, i) => (
                        <p key={i}>
                          {date(c.from)} · {timeRange(c.from, endTime(c.from, c.duration), true)}{" "}
                          · {c.original.name}
                          {changes.length > 1 &&
                            " → " +
                              date(c.start) +
                              " · " +
                              timeRange(c.start, c.end, true) +
                              " · " +
                              c.format.name}
                        </p>
                      ))}
                    </details>
                  )}
                  {item.note && <p className="note-body">{item.note}</p>}
                </div>
                <div className="actions">
                  {completed && (lobby || (opponentId && opponent)) && (
                    <button className="secondary" onClick={() => rematch(item)}>
                      {lobby ? "Post another lobby" : "Rematch"}
                    </button>
                  )}
                  {opponentId && (
                    <Link
                      className="link"
                      href={"/messages?teamId=" + team.id + "&to=" + opponentId}
                    >
                      Message
                    </Link>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {(offset > 0 || entries.data?.more) && (
        <div className="between">
          <button
            className="secondary"
            disabled={!offset}
            onClick={() => page(Math.max(0, offset - 24))}
          >
            Newer
          </button>
          <small>Page {1 + offset / 24}</small>
          <button
            className="secondary"
            disabled={!entries.data?.more}
            onClick={() => page(offset + 24)}
          >
            Older
          </button>
        </div>
      )}
    </section>
  );
}
