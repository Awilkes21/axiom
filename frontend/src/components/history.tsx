"use client";
import { useState } from "react";
import { LogEditor } from "./insights/log-editor";
import { logLabel } from "@/lib/insights";
import Link from "next/link";
import { statuses, reasons } from "@/lib/feedback";
import { ScrimFeedback } from "./scrim-feedback";
import { useWorkspace } from "./layout/page-shell";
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
  completed: "Ended bookings",
  reports: "Team reports",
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
  updated,
  completedOnly,
}: {
  team: Team;
  rematch: (entry: HistoryEntry) => void;
  updated: () => void;
  completedOnly: boolean;
}) {
  const [filter, choose] = useState(completedOnly ? "completed" : "all"),
    [offset, move] = useState(0);
  const { timeRange } = useClock();
  const [selected, select] = useState<HistoryEntry>();
  const [logging, log] = useState<HistoryEntry>();
  const { notify } = useWorkspace();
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
      {logging && (
        <LogEditor
          team={team.id}
          item={logging}
          close={() => log(undefined)}
          done={(message) => {
            log(undefined);
            entries.refresh();
            notify(message);
          }}
        />
      )}
      {selected && (
        <ScrimFeedback
          team={team.id}
          item={selected}
          close={() => select(undefined)}
          showReport={filter === "reports" || !!selected.feedback?.some((o) => o.report)}
          done={(message) => {
            select(undefined);
            entries.refresh();
            updated();
            notify(message);
          }}
        />
      )}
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
        <Link className="link" href={"/teams/" + team.id + "/insights"}>
          Practice insights →
        </Link>
      </div>
      {entries.loading ? (
        <Loading />
      ) : entries.error ? (
        <Problem text={entries.error} retry={entries.refresh} />
      ) : !entries.data?.entries.length ? (
        <Empty>
          {filter === "reports"
            ? "Your team hasn’t filed any reports."
            : "No activity in this view yet."}
        </Empty>
      ) : (
        <div className="rows">
          {entries.data.entries.map((item) => {
            const { opponent, opponentId, start, end, kind, status, format, changes } = item;
            if (filter === "reports")
              return item.feedback?.map(
                (o) =>
                  o.report && (
                    <article className="history-row" key={o.report.id}>
                      <div>
                        <span className="overline">Report #{o.report.id}</span>
                        <Status value={o.report.status} label={statuses[o.report.status]} />
                      </div>
                      <div className="grow">
                        <h3>
                          {o.name} · {reasons[o.report.reason]}
                        </h3>
                        <small>
                          {date(start)} · {timeRange(start, end, true)} · {formatLabel(format)}
                        </small>
                      </div>
                      <div className="actions">
                        <button
                          className="link"
                          onClick={() => select({ ...item, feedback: [o] })}
                        >
                          View report
                        </button>
                      </div>
                    </article>
                  ),
              );
            const lobby = team.format.teamCount > 2;
            const completed = status === "completed";
            const reported = item.feedback?.some((o) => o.report);
            const reviewed = item.feedback?.every((o) => o.review);
            return (
              <article className="history-row" key={kind + item.id}>
                <div>
                  <span className="overline">
                    {kind === "scrims" && !completed && status !== "confirmed"
                      ? "Invitation"
                      : labels[kind]}
                  </span>
                  <Status
                    value={status}
                    label={completed ? (item.log ? logLabel(item.log) : "Ended") : undefined}
                  />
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
                  {completed && kind === "scrims" && (
                    <button className="link" onClick={() => log(item)}>
                      {item.log ? "Edit log" : "Log practice"}
                    </button>
                  )}
                  {!!item.feedback?.length && (
                    <button className="link" onClick={() => select(item)}>
                      {reported ? "View report" : reviewed ? "Edit review" : "Feedback"}
                    </button>
                  )}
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
