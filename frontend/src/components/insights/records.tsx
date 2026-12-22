"use client";
import { useState } from "react";
import { Avatar } from "@/components/pictures";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { Empty } from "@/components/ui";
import { day } from "@/lib/schedule";
import { durationLabel, groupBy, logLabel, summary, type Session } from "@/lib/insights";
import type { Discovery } from "@/lib/discovery";
import { opponentRating } from "@/lib/reliability";
import { LogEditor } from "./log-editor";

export function Breakdown({
  items,
  opponent,
  setFilter,
  mode,
  change,
  data,
}: {
  items: Session[];
  opponent: string;
  setFilter: (key: string) => void;
  mode: "opponent" | "format";
  change: (mode: "opponent" | "format") => void;
  data?: Discovery | null;
}) {
  const [all, more] = useState(false);
  const groups = groupBy(
    items.filter((r) => !r.canceled),
    mode,
  );
  const shown = all ? groups : groups.slice(0, 5);
  const players = mode === "opponent";
  return (
    <section className="stack breakdown">
      <div className="between">
        <h2>Performance</h2>
        <div className="insight-switch">
          {(["opponent", "format"] as const).map((k) => (
            <button
              key={k}
              aria-pressed={mode === k}
              onClick={() => {
                more(false);
                change(k);
              }}
            >
              {k === "format" ? "By format" : "By opponent"}
            </button>
          ))}
        </div>
      </div>
      {!groups.length ? (
        <Empty>No ended bookings in this period.</Empty>
      ) : (
        <>
          <div>
            <div className="break-line overline" aria-hidden="true">
              <span>{players ? "Opponent" : "Format"}</span>
              <span>Booked</span>
              <span>Played</span>
              <span>W / D / L</span>
              <span>Avg place</span>
              <span>{players ? "Opponent reviews" : "Practice"}</span>
            </div>
            {shown.map(({ key, label, rows }) => {
              const stats = summary(rows);
              const rival = players && data?.teams.find((t) => t.id === Number(key));
              const reviews = rival ? rival.reviews : null;
              const rating = opponentRating(reviews);
              return (
                <button
                  key={key}
                  className="break-line"
                  aria-label={
                    label +
                    ", " +
                    stats.booked +
                    " bookings, " +
                    stats.played +
                    " played, " +
                    stats.wins +
                    " wins, " +
                    stats.draws +
                    " draws, " +
                    stats.losses +
                    " losses" +
                    (stats.average ? ", average place " + stats.average.toFixed(1) : "") +
                    (reviews && rating
                      ? ", rated " +
                        rating +
                        " out of 5, " +
                        reviews.recommend +
                        " of " +
                        reviews.total +
                        " recommend, " +
                        reviews.punctual +
                        " on time, " +
                        reviews.communication +
                        " communicate clearly"
                      : "")
                  }
                  aria-pressed={key === opponent}
                  onClick={() => setFilter(opponent === key ? "" : key)}
                >
                  <span className="inline">
                    {players && <Avatar kind="team" id={Number(key)} name={label} />}
                    <b className="grow">{label}</b>
                  </span>
                  <span data-label="Booked">{stats.booked}</span>
                  <span data-label="Played">{stats.played}</span>
                  <span data-label="W / D / L">
                    {stats.wins + stats.losses + stats.draws
                      ? [stats.wins, stats.draws, stats.losses].join(" / ")
                      : "—"}
                  </span>
                  <span data-label="Avg place">{stats.average?.toFixed(1) ?? "—"}</span>
                  <span>
                    {players ? (
                      reviews && rating ? (
                        <>
                          <b>
                            {rating}/5 · {reviews.total} reviews
                          </b>
                          <small>
                            {reviews.recommend}/{reviews.total} recommend · {reviews.punctual}/
                            {reviews.total} on time · {reviews.communication}/{reviews.total}{" "}
                            communicate clearly
                          </small>
                        </>
                      ) : (
                        <small>{data ? "No public rating" : "Ratings unavailable"}</small>
                      )
                    ) : stats.timed ? (
                      durationLabel(stats.minutes)
                    ) : (
                      "—"
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="between">
            <small>
              {players
                ? "Select a row to filter your chart and log. Lobby results reflect your team’s finish. Ratings need three independent reviews."
                : "Grouped by the format and lineup at booking."}
            </small>
            {groups.length > 5 && (
              <button className="link" onClick={() => more(!all)}>
                {all ? "Show fewer" : "Show all " + groups.length}
              </button>
            )}
          </div>
        </>
      )}
    </section>
  );
}

export function Records({
  items,
  team,
  refresh,
  label,
  clear,
}: {
  items: Session[];
  team: number;
  refresh: () => void;
  label?: string;
  clear: () => void;
}) {
  const [edit, open] = useState<Session>();
  const [limit, set] = useState(8);
  const [only, filter] = useState(false);
  const { notify } = useWorkspace(),
    { timeRange } = useClock();
  const rows = only ? items.filter((s) => !s.canceled && !s.log) : items;
  return (
    <section id="practice-log" className="stack insight-records">
      <div className="between">
        <h2>Practice log{label ? " · " + label : ""}</h2>
        <div className="inline">
          {label && (
            <button className="link" onClick={clear}>
              Clear filter
            </button>
          )}
          <label className="check">
            <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
            Unlogged only
          </label>
        </div>
      </div>
      {!rows.length ? (
        <Empty>{only ? "No unlogged sessions here." : "No sessions in this period."}</Empty>
      ) : (
        <div className="rows">
          {rows.slice(0, limit).map((row) => {
            const log = row.log;
            const reviews = row.opponents.filter((o) => o.review);
            return (
              <article key={row.id} className="log-line">
                <div>
                  <b>{day(row.start)}</b>
                  <small>{timeRange(row.start, row.end)}</small>
                </div>
                <div>
                  <h3>{row.opponents.map((o) => o.name).join(", ") || "Former team"}</h3>
                  <small>
                    {row.format.name} · {row.format.lineupSize} per team
                  </small>
                  {log?.note && (
                    <details>
                      <summary>Coaching notes</summary>
                      <p>{log.note}</p>
                    </details>
                  )}
                  {reviews.length > 0 && (
                    <details>
                      <summary>Your team’s feedback</summary>
                      {reviews.map((o) => (
                        <div key={o.id}>
                          <b>{o.name}</b>
                          <p>
                            {o.review?.recommend ? "Would scrim again" : "Would not repeat"} ·{" "}
                            {o.review?.punctual ? "On time" : "Late"} ·{" "}
                            {o.review?.communication
                              ? "Clear communication"
                              : "Communication issue"}
                          </p>
                          {o.review?.note && <p>{o.review.note}</p>}
                        </div>
                      ))}
                    </details>
                  )}
                </div>
                <div>
                  {row.canceled ? (
                    "Canceled"
                  ) : log ? (
                    <>
                      <b>{logLabel(log)}</b>
                      {log.score && <span> · {log.score}</span>}
                      {log.minutes && <small>{durationLabel(log.minutes)}</small>}
                    </>
                  ) : (
                    <small>Unlogged</small>
                  )}
                </div>
                {!row.canceled && (
                  <button className="link" onClick={() => open(row)}>
                    {log ? "Edit log" : "Log practice"}
                  </button>
                )}
              </article>
            );
          })}
        </div>
      )}
      {limit < rows.length && (
        <button className="secondary" onClick={() => set(limit + 12)}>
          Show older sessions
        </button>
      )}
      {edit && (
        <LogEditor
          team={team}
          item={{ ...edit, opponent: edit.opponents.map((o) => o.name).join(", ") }}
          close={() => open(undefined)}
          done={(message) => {
            open(undefined);
            notify(message);
            refresh();
          }}
        />
      )}
    </section>
  );
}
