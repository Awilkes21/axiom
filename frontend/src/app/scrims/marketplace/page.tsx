"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Plus, MessageSquare, ChevronRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { Loading, Problem, Empty, Title, Status, Monogram } from "@/components/ui";
import { Apply } from "@/components/calendar/apply";
import { ScrimForm } from "@/components/calendar/scrim-form";
import { useAction, useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import {
  decideScrimApplication,
  getTeamDetails,
  getTeamAvailability,
  getUpcomingScrims,
  listScrimPosts,
  listMyScrimApplications,
  listScrimPostApplications,
} from "@/lib/api/endpoints";
import { useClock } from "@/components/layout/local-clock";
import { day, localDate, manages, midnight, zone } from "@/lib/schedule";
import type { ScrimPost, Team } from "@/types/domain";
import { ManagePractice } from "@/components/calendar/series-editor";
import { LineupDetail } from "@/components/calendar/best-times";
import {
  type Coverage,
  conflict,
  coverageFor,
  matchName,
  formatLabel,
  lineupLabel,
} from "@/lib/practice";
import "./market.css";

export default function Marketplace() {
  const { team, game } = useWorkspace();
  const params = useSearchParams();
  return (
    <Market
      key={(team?.id ?? "none") + ":" + (game?.id ?? "all") + ":" + params.toString()}
      team={team}
    />
  );
}
function Market({ team }: { team?: Team }) {
  const { time, timeRange } = useClock();
  const { user, game, teams, notify } = useWorkspace();
  const params = useSearchParams();
  const [tab, show] = useState(
    params.get("view") === "host"
      ? "My postings"
      : params.get("view") === "sent"
        ? "Applied"
        : "Open scrims",
  );
  const [create, open] = useState(false),
    [id, select] = useState(Number(params.get("postId")) || 0),
    [q, search] = useState(""),
    [only, filter] = useState(params.get("fit") === "1");
  const d = params.get("date") ?? "";
  const [date, pick] = useState(
    /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) ? d : "",
  );
  const details = useRequest(team ? String(team.id) : null, () => getTeamDetails(team!.id));
  const manager = manages(details.data?.members.find((m) => m.accountId === user?.id)?.role);
  const posts = useRequest("open:" + game?.id, () => listScrimPosts({ titleId: game?.id }));
  const applications = useRequest(manager ? "sent" : null, listMyScrimApplications);
  const feed = useRequest(team ? "schedule" : null, () => getUpcomingScrims(team!.id));
  const hours = useRequest(team ? "hours:" + date : null, () =>
    getTeamAvailability(
      team!.id,
      (date && Number.isFinite(Date.parse(date))
        ? midnight(date + "T00:00")
        : midnight()
      ).toISOString(),
      14,
    ),
  );
  const matches = feed.data?.scrims ?? [];
  const mine = manager && tab === "My postings";
  const sent = manager && tab === "Applied";
  function applied(p: ScrimPost) {
    return applications.data?.applications.find(
      (a) => a.scrimPostId === p.id && a.requestingTeamId === team?.id,
    );
  }
  const coverage = new Map<number, ReturnType<typeof coverageFor>>();
  const lineups = new Map(
    posts.data?.posts.map((p) => {
      const size = p.format.lineupSize;
      if (hours.data && details.data && !coverage.has(size))
        coverage.set(size, coverageFor(details.data.members, hours.data, size));
      return [p.id, coverage.get(size)?.(p.startsAt, p.endsAt)];
    }),
  );
  function blocked(p: ScrimPost) {
    return (
      p.hostBusy ||
      conflict(matches, p.startsAt, p.endsAt, mine ? (p.scrimId ?? undefined) : undefined)
        ?.status === "confirmed"
    );
  }
  function refresh() {
    posts.refresh();
    applications.refresh();
    feed.refresh();
  }
  useRealtimeEvents((e) => {
    if (e.type === "message:created" || e.type.startsWith("scrim:")) refresh();
    if (e.teamId === team?.id && e.type === "availability:updated") hours.refresh();
    if (e.teamId === team?.id && e.type === "lineup:updated") details.refresh();
  });
  const list = (posts.data?.posts ?? [])
    .filter((p) => {
      if (mine) return p.hostTeamId === team?.id && Date.parse(p.startsAt) > Date.now();
      if (teams.some((t) => p.hostTeamId === t.id) || Date.parse(p.startsAt) < Date.now())
        return false;
      if (sent && !applied(p)) return false;
      return (
        (!date || date === localDate(p.startsAt)) &&
        (!only || (lineups.get(p.id)?.ready && !blocked(p))) &&
        [p.hostTeamName, p.notes, p.titleName, formatLabel(p.format)]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase())
      );
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const selected = list.find((p) => p.id === id) ?? list[0];
  const clash =
    selected &&
    conflict(
      matches,
      selected.startsAt,
      selected.endsAt,
      mine ? (selected.scrimId ?? undefined) : undefined,
    );
  const lineup = selected && lineups.get(selected.id);
  const loading =
    posts.loading ||
    details.loading ||
    applications.loading ||
    feed.loading ||
    (only && hours.loading);
  return (
    <>
      <Title
        title="Find scrims"
        hint={(team ? team.name + " / " : "") + (game?.name ?? "All games")}
      >
        {manager && (
          <button className="primary" onClick={() => open(true)}>
            <Plus />
            Post opening
          </button>
        )}
      </Title>
      <div className="stack">
        <div className="tabs">
          {(manager ? ["Open scrims", "Applied", "My postings"] : ["Open scrims"]).map((t) => (
            <button
              key={t}
              aria-pressed={manager ? tab === t : t === "Open scrims"}
              onClick={() => {
                show(t);
                select(0);
              }}
            >
              {t}
            </button>
          ))}
        </div>
        {!mine && (
          <div className="filters">
            <input
              type="search"
              placeholder="Search team, format or notes"
              value={q}
              onChange={(e) => search(e.target.value)}
              aria-label="Search team, format or notes"
            />
            <input
              type="date"
              aria-label="Filter by date"
              value={date}
              onChange={(e) => pick(e.target.value)}
            />
            {team && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={only}
                  onChange={(e) => filter(e.target.checked)}
                />
                Lineup available throughout
              </label>
            )}
            {(q || date || only) && (
              <button
                className="link"
                onClick={() => {
                  pick("");
                  search("");
                  filter(false);
                }}
              >
                Clear
              </button>
            )}
          </div>
        )}
        <Problem
          text={posts.error || applications.error || details.error || hours.error || feed.error}
          retry={() => {
            refresh();
            details.refresh();
            hours.refresh();
          }}
        />
        {only && !date && (
          <small>
            Next 14 days · Includes substitutes and excludes booked times. Pick a date to look
            further ahead.
          </small>
        )}
        {!team && (
          <Empty href={game ? "/games/" + game.slug : "/"} action="Create a team">
            Join a team to request scrims.
          </Empty>
        )}
        {posts.error ? null : loading ? (
          <Loading />
        ) : !selected ? (
          <Empty>
            {mine
              ? "No open postings for this team."
              : sent
                ? "No applications on matching open scrims."
                : "No openings match these filters."}
          </Empty>
        ) : (
          <div className="columns market">
            <div>
              <div className="listing overline">
                <span>Local start</span>
                <span>{mine ? "Posting" : "Opponent"}</span>
                <span>Lineup</span>
                <span>Notes</span>
              </div>
              {list.map((p) => (
                <button
                  key={p.id}
                  className="listing"
                  aria-pressed={p === selected}
                  onClick={() => {
                    select(p.id);
                    if (window.innerWidth <= 900)
                      requestAnimationFrame(() =>
                        document.getElementById("request")?.scrollIntoView({ block: "start" }),
                      );
                  }}
                >
                  <span>
                    <time dateTime={p.startsAt} title={zone(p.startsAt)}>
                      {time(p.startsAt)}
                    </time>
                    <small>{day(p.startsAt)}</small>
                  </span>
                  <span>
                    <b>{p.hostTeamName}</b>
                    <small>
                      {applied(p)?.status ?? p.format.name} ·{" "}
                      {p.format.teamCount > 2
                        ? p.teamCount + "/" + p.format.teamCount + " teams"
                        : p.format.lineupSize + " per team"}
                    </small>
                  </span>
                  <span className="mono">
                    {blocked(p) ? (
                      <small className="blocked">Booked</small>
                    ) : lineups.get(p.id) ? (
                      <LineupCount lineup={lineups.get(p.id)!} />
                    ) : (
                      "–"
                    )}
                  </span>
                  <span className="notes">{p.notes || "—"}</span>
                  <ChevronRight />
                </button>
              ))}
            </div>
            <aside id="request" className="panel stack" key={selected.id}>
              <div className="inline">
                <Monogram name={selected.hostTeamName} />
                <h2 className="grow">{selected.hostTeamName}</h2>
              </div>
              <div>
                <b>{day(selected.startsAt)}</b>
                <p className="muted">
                  {timeRange(selected.startsAt, selected.endsAt, true)} · {selected.titleName}
                </p>
              </div>
              <small>
                {formatLabel(selected.format)}
                {selected.format.teamCount > 2 ? " · " + selected.teamCount + " joined" : ""}
              </small>
              {mine && (
                <ManagePractice
                  id={selected.id}
                  kind="posts"
                  series={!!selected.seriesId}
                  refresh={refresh}
                />
              )}
              {selected.notes && <p className="note-body">{selected.notes}</p>}
              {lineup ? (
                <div className="rule">
                  <b className={lineup.ready ? "accent" : ""}>{lineupLabel(lineup)}</b>
                  {!lineup.ready && <LineupDetail lineup={lineup} />}
                  <p className="muted">
                    {lineup.ready
                      ? lineup.starters.length >= lineup.size
                        ? "Starters cover the full block."
                        : "Full block with substitutes."
                      : lineup.unanswered.length
                        ? "Still waiting on player availability."
                        : "Short " +
                          (lineup.size - lineup.starters.length - lineup.subs.length) +
                          " for the full block."}
                  </p>
                </div>
              ) : (
                team &&
                !hours.loading &&
                (date === localDate(selected.startsAt) ? (
                  <small>Full block outside the availability window.</small>
                ) : (
                  <button
                    className="link"
                    onClick={() => {
                      pick(localDate(selected.startsAt));
                      select(selected.id);
                    }}
                  >
                    Check this date’s lineup
                  </button>
                ))
              )}
              {selected.hostBusy && !mine && clash?.status !== "confirmed" && (
                <p className="warn">The host is already booked.</p>
              )}
              {clash && (
                <p className="warn">
                  {clash.status === "confirmed" ? "Already booked" : "Pending invite"} ·{" "}
                  {matchName(clash)} at {time(clash.scheduledAt)}.
                </p>
              )}
              {manager && team ? (
                mine ? (
                  <Applicants
                    blocked={!!blocked(selected) || !!feed.error}
                    post={selected}
                    refresh={refresh}
                    team={team}
                  />
                ) : (
                  <Apply
                    post={selected}
                    blocked={!!blocked(selected) || !!feed.error}
                    team={team}
                    current={applied(selected)}
                    refresh={refresh}
                  />
                )
              ) : (
                <p className="muted">Only managers and admins can request scrims.</p>
              )}
              {team && !mine && (
                <Link
                  className="link"
                  href={"/messages?teamId=" + team.id + "&to=" + selected.hostTeamId}
                >
                  <MessageSquare />
                  Message host
                </Link>
              )}
            </aside>
          </div>
        )}
      </div>
      {create && team && (
        <ScrimForm
          team={team}
          initial={date ? midnight(date + "T00:00") : midnight()}
          matches={matches}
          close={() => open(false)}
          done={(d, direct, count) => {
            open(false);
            refresh();
            if (!direct) show("My postings");
            notify(
              count > 1
                ? count + (direct ? " invites sent." : " openings posted.")
                : direct
                  ? "Invite sent."
                  : "Opening posted for " + day(d) + ".",
            );
          }}
        />
      )}
    </>
  );
}
function LineupCount({ lineup }: { lineup: Coverage }) {
  return (
    <>
      <span className={lineup.ready ? "accent" : ""}>
        {Math.min(lineup.starters.length, lineup.size)}/{lineup.size}
      </span>
      <small>{lineup.subs.length === 1 ? "+1 sub" : "+" + lineup.subs.length + " subs"}</small>
    </>
  );
}
function Applicants({
  post,
  team,
  refresh,
  blocked,
}: {
  blocked: boolean;
  post: ScrimPost;
  team: Team;
  refresh: () => void;
}) {
  const { notify } = useWorkspace();
  const list = useRequest(String(post.id), () => listScrimPostApplications(post.id));
  const { busy, run, error } = useAction();
  useRealtimeEvents((e) => {
    if (e.type === "message:created" || e.type.startsWith("scrim:")) list.refresh();
  });
  return (
    <div className="stack rule">
      <h3>Applications</h3>
      <Problem text={error || list.error} retry={list.refresh} />
      {list.loading ? (
        <Loading />
      ) : !list.data?.applications.length ? (
        <p className="muted">No applications yet.</p>
      ) : (
        list.data.applications.map((a) => (
          <div className="stack" key={a.id}>
            <div className="between">
              <b>{a.requestingTeamName}</b>
              <Status value={a.status} />
            </div>
            <p>{a.message}</p>
            {a.status === "pending" && a.requestingBusy && (
              <small className="blocked">Opponent already booked</small>
            )}
            {a.status === "pending" && (
              <div className="actions">
                {(["accepted", "rejected"] as const).map((d) => (
                  <button
                    key={d}
                    disabled={busy || (d === "accepted" && (blocked || a.requestingBusy))}
                    className={d === "accepted" ? "primary" : "secondary"}
                    onClick={() => {
                      if (
                        confirm(
                          d === "accepted"
                            ? post.teamCount + 1 < post.format.teamCount
                              ? "Add this team and keep the lobby open?"
                              : "Confirm this scrim and decline other applicants?"
                            : "Decline this application?",
                        )
                      )
                        void run(
                          () => decideScrimApplication(a.id, d),
                          () => {
                            notify(
                              d === "accepted" ? "Scrim confirmed." : "Application declined.",
                            );
                            refresh();
                            list.refresh();
                          },
                        );
                    }}
                  >
                    {d === "accepted" ? "Accept" : "Decline"}
                  </button>
                ))}
              </div>
            )}
            <Link
              className="link"
              href={"/messages?teamId=" + team.id + "&to=" + a.requestingTeamId}
            >
              Message team
            </Link>
          </div>
        ))
      )}
    </div>
  );
}
