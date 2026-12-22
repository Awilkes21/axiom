"use client";
import { useState } from "react";
import { day, plusDays } from "@/lib/schedule";
import { durationLabel, summary, type Session, type Period, periods } from "@/lib/insights";

export type Buckets = ReturnType<typeof periods>;
const percent = (value: number | null) => (value === null ? "—" : Math.round(value) + "%");
function date(d: Date, month = false) {
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: month ? undefined : "numeric",
    year: month ? "numeric" : undefined,
  });
}
export function PeriodChart({
  period,
  ranges,
  items,
  index,
  select,
}: {
  period: Period;
  ranges: Buckets;
  items: Session[];
  index: number;
  select: (i: number) => void;
}) {
  const [metric, change] = useState<"booked" | "minutes" | "played" | "winRate">("booked");
  const groups = ranges.map((r) => {
    const sessions = items.filter(
      (row) => Date.parse(row.start) >= +r.start && Date.parse(row.start) < +r.end,
    );
    const totals = summary(sessions);
    return { ...r, ...totals, minutes: totals.timed ? totals.minutes : null };
  });
  const highest =
    metric === "winRate" ? 100 : Math.max(1, ...groups.slice(1).map((g) => g[metric] ?? 0));
  const all = summary(items.filter((row) => Date.parse(row.start) >= +ranges[1].start));
  const current = index ? groups[index] : all;
  const missing = current.unlogged;
  const a = index || groups.length - 1,
    b = a - 1;
  const value = (n: number | null) =>
    metric === "winRate"
      ? percent(n)
      : n === null
        ? "—"
        : metric === "minutes"
          ? durationLabel(n)
          : String(n);
  const monthly = period === "month";
  const metrics = [
    ["Ended bookings", current.booked, current.canceled + " canceled separately"],
    ["Played", current.played, current.missed + " marked not played"],
    [
      "Practice time",
      current.minutes ? durationLabel(current.minutes) : "—",
      current.timed + " with minutes logged",
    ],
    [
      "Win rate",
      percent(current.winRate),
      [current.wins, current.draws, current.losses].join(" / ") + " W / D / L",
    ],
    ["Cancellation rate", percent(current.cancellation), "Confirmed bookings only"],
  ];
  return (
    <section className="stack insight-activity">
      <div className="between">
        <h2>
          {index
            ? monthly
              ? date(ranges[index].start, true)
              : day(ranges[index].start) + " – " + day(plusDays(ranges[index].end, -1))
            : "Practice activity"}
        </h2>
        {missing > 0 && (
          <a className="link" href="#practice-log">
            {missing} unlogged ↓
          </a>
        )}
        {index > 0 && (
          <button className="link" onClick={() => select(0)}>
            Show all {monthly ? "months" : "weeks"}
          </button>
        )}
      </div>
      <dl className="insight-totals">
        {metrics.map(([name, n, caption]) => (
          <div key={name}>
            <dt>{name}</dt>
            <dd>{n}</dd>
            <small>{caption}</small>
          </div>
        ))}
      </dl>
      <div className="between">
        <select
          aria-label="Chart measure"
          value={metric}
          onChange={(e) => change(e.target.value as typeof metric)}
        >
          <option value="booked">Ended bookings</option>
          <option value="played">Played sessions</option>
          <option value="minutes">Logged minutes</option>
          <option value="winRate">Win rate</option>
        </select>
        <small>
          {groups[a].current
            ? "This " + period + " so far"
            : (index ? "Selected " : "Last ") + period}{" "}
          <b>{value(groups[a][metric])}</b> · Previous {period} <b>{value(groups[b][metric])}</b>
        </small>
      </div>
      <div className="insight-chart">
        {groups.slice(1).map((g, i) => {
          const n = g[metric],
            label = date(g.start, monthly);
          return (
            <button
              key={i}
              aria-label={label + " · " + value(n)}
              aria-pressed={index === i + 1}
              onClick={() => select(index === i + 1 ? 0 : i + 1)}
            >
              <span className="bar-area">
                <span className="bar-number">
                  {metric === "minutes" && n !== null ? n + "m" : value(n)}
                </span>
                <span
                  className="volume"
                  style={{
                    height: Math.max(n ? 3 : 0, Math.round((110 * (n ?? 0)) / highest)) + "px",
                  }}
                />
              </span>
              <small>
                {g.start.toLocaleDateString("en-US", {
                  month: "short",
                  day: monthly ? undefined : "numeric",
                })}
              </small>
            </button>
          );
        })}
      </div>
      <div className="between">
        <small>
          Choose a bar to filter by {period}. {groups.slice(1).filter((g) => g.played > 0).length}{" "}
          of {groups.length - 1} {period}s with practice logged.
        </small>
        <details className="insight-method">
          <summary>How this is counted</summary>
          <p>
            Only bookings whose end time has passed are counted. Played sessions, minutes and
            outcomes come from your team’s private logs. Win rate uses wins, draws and losses
            only. Placements are tracked separately.
          </p>
          <p>
            Cancellation rate is canceled bookings divided by ended and canceled bookings. Only
            cancellations recorded after confirmation since tracking began are included. Declines
            and withdrawn invitations are excluded.
          </p>
        </details>
      </div>
      {current.average !== null && (
        <p>
          Average placement <b>{current.average.toFixed(1)}</b> across {current.placements} logged
          finishes.
        </p>
      )}
    </section>
  );
}
