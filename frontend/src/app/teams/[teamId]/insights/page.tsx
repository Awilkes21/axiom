"use client";
import Link from "next/link";
import { useParams, useSearchParams } from "next/navigation";
import { useState } from "react";
import { useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { useWorkspace } from "@/components/layout/page-shell";
import { Loading, Problem, Title, Empty } from "@/components/ui";
import { Breakdown, Records } from "@/components/insights/records";
import { PeriodChart } from "@/components/insights/activity";
import { Planning } from "@/components/insights/planning";
import { getTeamDetails, getUpcomingScrims } from "@/lib/api/endpoints";
import { getInsights } from "@/lib/api/insights";
import { discover } from "@/lib/api/discovery";
import { formatKey, groupBy, periods, type Period } from "@/lib/insights";
import { manages, midnight, plusDays, zone } from "@/lib/schedule";
import type { Team } from "@/types/domain";
import "./insights.css";

export default function TeamInsights() {
  const id = Number(useParams<{ teamId: string }>().teamId);
  const { user, teams } = useWorkspace();
  const team = teams.find((t) => t.id === id);
  const details = useRequest(team ? "team:" + id : null, () => getTeamDetails(id));
  const role = details.data?.members.find((m) => m.accountId === user?.id)?.role;
  if (details.loading) return <Loading />;
  if (details.error) return <Problem text={details.error} retry={details.refresh} />;
  if (!team || !(manages(role) || role === "coach"))
    return (
      <Empty href="/teams" action="My teams">
        Practice insights are private to the team’s coaches, managers and admins.
      </Empty>
    );
  return <Insights key={id} team={team} manager={manages(role)} />;
}
function Insights({ team, manager }: { team: Team; manager: boolean }) {
  const params = useSearchParams();
  const [period, choose] = useState<Period>("week");
  const [offset, move] = useState(0);
  const [index, select] = useState(0);
  const [mode, group] = useState<"format" | "opponent">("opponent");
  const [key, filter] = useState(params.get("opponent") ?? "");
  const ranges = periods(period, offset);
  const start = ranges[0].start,
    end = ranges[ranges.length - 1].end;
  const stats = useRequest([team.id, +start, +end].join(":"), () =>
    getInsights(team.id, start, end),
  );
  const options = useRequest("discover:" + team.id, () =>
    discover(team.id, midnight().toISOString()),
  );
  const feed = useRequest("upcoming:" + team.id, () => getUpcomingScrims(team.id));
  function refresh() {
    options.refresh();
    feed.refresh();
  }
  useRealtimeEvents((e) => {
    if (e.type.startsWith("scrim:") || e.type === "lineup:updated") {
      refresh();
      stats.refresh();
    }
  });
  function shift(delta: number) {
    move(Math.max(0, offset + delta));
    select(0);
  }
  const items = stats.data?.sessions ?? [];
  const visible = items.filter((row) => Date.parse(row.start) >= +ranges[1].start);
  const selected = index
    ? visible.filter(
        (s) =>
          Date.parse(s.start) >= +ranges[index].start && Date.parse(s.start) < +ranges[index].end,
      )
    : visible;
  const groups = groupBy(visible, mode);
  const active = groups.find((g) => g.key === key);
  const matches = (s: (typeof items)[number]) =>
    !key ||
    (mode === "opponent" ? s.opponents.some((o) => String(o.id) === key) : formatKey(s) === key);
  const rows = selected.filter(matches);
  const date = (d: Date) =>
    d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" });
  const last = offset ? plusDays(end, -1) : new Date();
  return (
    <>
      <Title
        title="Practice insights"
        hint={<Link href={"/teams/" + team.id}>{team.name} / Private</Link>}
      >
        {manager && (
          <Link className="secondary" href={"/scrims/marketplace?view=history&teamId=" + team.id}>
            History & feedback
          </Link>
        )}
        <Link href={"/teams/" + team.id} className="secondary">
          Team overview
        </Link>
      </Title>
      <div className="insights">
        <div className="between insight-range">
          <div className="insight-switch">
            {(["week", "month"] as const).map((unit) => (
              <button
                key={unit}
                aria-pressed={period === unit}
                onClick={() => {
                  choose(unit);
                  move(0);
                  select(0);
                }}
              >
                {unit === "week" ? "Weekly" : "Monthly"}
              </button>
            ))}
          </div>
          <div className="inline">
            <button className="link" onClick={() => shift(ranges.length - 1)}>
              Earlier
            </button>
            <span>
              {date(ranges[1].start)} – {date(last)} · {zone()}
            </span>
            <button className="link" disabled={!offset} onClick={() => shift(1 - ranges.length)}>
              Later
            </button>
            {offset > 0 && (
              <button className="link" onClick={() => shift(-offset)}>
                Today
              </button>
            )}
          </div>
        </div>
        {stats.loading ? (
          <Loading />
        ) : stats.error ? (
          <Problem text={stats.error} retry={stats.refresh} />
        ) : (
          <>
            <div className="insight-layout">
              <div className="stack">
                {key && (
                  <div className="between">
                    <b>{active ? active.label : "No encounters in this range"}</b>
                    <button className="link" onClick={() => filter("")}>
                      Clear filter
                    </button>
                  </div>
                )}
                <PeriodChart
                  period={period}
                  ranges={ranges}
                  items={items.filter(matches)}
                  index={index}
                  select={select}
                />
              </div>
              <Planning
                team={team}
                manager={manager}
                data={options.data}
                matches={feed.data?.scrims}
                history={visible}
                refresh={refresh}
                error={options.error || feed.error}
              />
            </div>
            <Breakdown
              items={selected}
              mode={mode}
              opponent={key}
              data={options.data}
              change={(v) => {
                group(v);
                filter("");
              }}
              setFilter={filter}
            />
            <Records
              key={[key, index, mode].join(":")}
              items={rows}
              team={team.id}
              refresh={stats.refresh}
              label={active?.label}
              clear={() => filter("")}
            />
          </>
        )}
      </div>
    </>
  );
}
