import type { PracticeFormat } from "@/types/domain";
import type { Review } from "./feedback";

export const outcomes = {
  played: "Played",
  win: "Win",
  draw: "Draw",
  loss: "Loss",
  placement: "Placement",
  missed: "Did not play",
  notes: "Notes only",
};
export type PracticeLog = {
  outcome: keyof typeof outcomes;
  placement: number | null;
  minutes: number | null;
  score: string;
  note: string;
  revision: string;
};
export type Session = {
  id: number;
  start: string;
  end: string;
  format: PracticeFormat;
  canceled: boolean;
  opponents: { id: number; name: string; review: Review | null }[];
  log: PracticeLog | null;
};
export type Period = "week" | "month";
export function periods(unit: Period, offset: number, now = new Date()) {
  // Local midnight boundaries keep the calendar stable across DST changes.
  const anchor = new Date(
    now.getFullYear(),
    now.getMonth(),
    unit === "month" ? 1 : now.getDate() - ((now.getDay() + 6) % 7),
  );
  const size = unit === "month" ? 6 : 8;
  function boundary(n: number) {
    const d = new Date(anchor);
    if (unit === "month") d.setMonth(d.getMonth() + n);
    else d.setDate(d.getDate() + 7 * n);
    return d;
  }
  return Array.from({ length: size + 1 }, (_, i) => {
    const n = i - size - offset;
    return { start: boundary(n), end: boundary(n + 1), current: n === 0 };
  });
}
export function summary(rows: Session[]) {
  let played = 0,
    minutes = 0,
    timed = 0,
    wins = 0,
    losses = 0,
    draws = 0,
    canceled = 0,
    missed = 0,
    placements = 0,
    rank = 0;
  for (const row of rows) {
    if (row.canceled) {
      canceled++;
      continue;
    }
    const log = row.log;
    if (!log || log.outcome === "notes") continue;
    if (log.outcome === "missed") {
      missed++;
      continue;
    }
    played++;
    if (log.minutes !== null) {
      minutes += log.minutes;
      timed++;
    }
    if (log.outcome === "win") wins++;
    if (log.outcome === "loss") losses++;
    if (log.outcome === "draw") draws++;
    if (log.outcome === "placement" && log.placement) {
      rank += log.placement;
      placements++;
    }
  }
  const decided = wins + losses + draws;
  return {
    booked: rows.length - canceled,
    unlogged: rows.filter((r) => !r.canceled && !r.log).length,
    played,
    minutes,
    timed,
    wins,
    losses,
    draws,
    canceled,
    missed,
    placements,
    average: placements ? rank / placements : null,
    winRate: decided ? (100 * wins) / decided : null,
    cancellation: rows.length ? (100 * canceled) / rows.length : null,
  };
}
export function formatKey(row: Session) {
  const f = row.format;
  return JSON.stringify([f.id, f.name, f.teamCount, f.lineupSize]);
}
export function logLabel(log: PracticeLog) {
  return log.placement ? "Place " + log.placement : outcomes[log.outcome];
}
export function durationLabel(minutes: number) {
  return (
    [
      minutes >= 60 ? Math.floor(minutes / 60) + "h" : "",
      minutes % 60 ? (minutes % 60) + "m" : "",
    ]
      .filter(Boolean)
      .join(" ") || "0m"
  );
}
export function groupBy(rows: Session[], mode: "opponent" | "format") {
  const groups = new Map<string, { key: string; label: string; rows: Session[] }>();
  for (const row of rows) {
    const f = row.format;
    const keys =
      mode === "opponent"
        ? row.opponents.map((o) => ({ key: String(o.id), label: o.name }))
        : [
            {
              key: formatKey(row),
              label: f.name + " · " + f.lineupSize + " per team · " + f.teamCount + " teams",
            },
          ];
    for (const info of keys) {
      if (!groups.has(info.key)) groups.set(info.key, { ...info, rows: [] });
      groups.get(info.key)!.rows.push(row);
    }
  }
  return [...groups.values()].sort(
    (a, b) => b.rows.length - a.rows.length || a.label.localeCompare(b.label),
  );
}
