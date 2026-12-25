"use client";
import { Avatar } from "@/components/pictures";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Star, Plus, MessageSquare, ChevronRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { Loading, Problem, Empty, Title, Status } from "@/components/ui";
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
  endTime,
  coverageFor,
  matchName,
  formatLabel,
  lineupLabel,
} from "@/lib/practice";
import { fit, compareFit, type HistoryEntry } from "@/lib/discovery";
import { discover, getActivity } from "@/lib/api/discovery";
import { Favorite, ProfileFacts, TeamRating } from "@/components/competition";
import { ReliabilityStats } from "@/components/reliability";
import { Partners, inspect } from "@/components/partners";
import { History } from "@/components/history";
import { DiscoveryFilters, useBrowseFilters } from "@/components/discovery-filters";
import { defaults, matchesPreferences } from "@/lib/browse";
import {
  ActivityList,
  collectActivity,
  useActivityClock,
  type Queue,
} from "@/components/activity";
import { OfferButton } from "@/components/negotiation";
import "./market.css";

export default function Marketplace() {
  const { team, game, user } = useWorkspace();
  const params = useSearchParams();
  return (
    <Market
      key={
        (user?.id ?? "anon") +
        ":" +
        (team?.id ?? "none") +
        ":" +
        (game?.id ?? "all") +
        ":" +
        params.toString()
      }
      team={team}
    />
  );
}
function Market({ team }: { team?: Team }) {
  const { time, timeRange } = useClock();
  const { user, game, teams, notify } = useWorkspace();
  const params = useSearchParams();
  const view = params.get("view");
  const d = params.get("date") ?? "";
  const [tab, show] = useState(
    !team || d || params.has("fit") || view === "teams" || view === "browse"
      ? "Browse"
      : view === "host" || view === "sent" || view === "activity" || view === "history"
        ? "My activity"
        : params.has("postId")
          ? "Browse"
          : "Recommended",
  );
  const [queue, review] = useState<Queue | "My postings">(
    view === "history"
      ? "History"
      : view === "host"
        ? "My postings"
        : view === "sent"
          ? "Sent"
          : "Needs reply",
  );
  const [directory, browse] = useState(view === "teams");
  const preset = useBrowseFilters(
    ["axiom.browse", user?.id, team?.id, game?.id].join("."),
    !!d || params.has("postId") || params.has("fit"),
  );
  const { prefs, set: setPrefs } = preset;
  const { favorites } = prefs;
  const facets = [prefs.level, prefs.server, prefs.region, prefs.format].filter(Boolean).length;
  const [create, open] = useState<{
    opponent?: Pick<Team, "id" | "name">;
    slot?: string;
    minutes?: number;
  } | null>(null);
  const [id, select] = useState(Number(params.get("postId")) || 0);
  const [q, search] = useState("");
  const [fromLink, override] = useState(params.get("fit") === "1");
  const only = fromLink || prefs.full;
  function filter(enabled: boolean) {
    override(false);
    setPrefs({ ...prefs, full: enabled });
  }
  const [date, pick] = useState(
    /^\d{4}-\d\d-\d\d$/.test(d) && Number.isFinite(Date.parse(d)) ? d : "",
  );
  const details = useRequest(team ? String(team.id) : null, () => getTeamDetails(team!.id));
  const manager = manages(details.data?.members.find((m) => m.accountId === user?.id)?.role);
  const canEdit = manager && !user?.demoTeamId;
  const ranked = tab === "Recommended";
  const activity = manager && tab === "My activity";
  const mine = activity && queue === "My postings";
  const partners = !!team && tab === "Browse" && directory;
  const [inspectDate, checkDate] = useState("");
  const dayFilter = mine ? inspectDate : tab === "Browse" && !partners ? date : "";
  const from = midnight(dayFilter ? dayFilter + "T00:00" : new Date()).toISOString();
  const discovery = useRequest(team ? "discovery:" + from : null, () => discover(team!.id, from));
  const inbox = useRequest(manager ? "activity" : null, () => getActivity(team!.id));
  const posts = useRequest("open:" + game?.id, () => listScrimPosts({ titleId: game?.id }));
  const applications = useRequest(manager ? "sent" : null, listMyScrimApplications);
  const feed = useRequest(team ? "schedule" : null, () => getUpcomingScrims(team!.id));
  const hours = useRequest(team ? "hours:" + from : null, () =>
    getTeamAvailability(team!.id, from, 14),
  );
  const matches = feed.data?.scrims ?? [];
  const now = useActivityClock(inbox.data ?? undefined);
  const items = collectActivity(team?.id ?? 0, inbox.data ?? undefined, matches, now);
  const count = items.filter((i) => i.queue === "Needs reply").length;
  const clubs = new Map(discovery.data?.teams.map((t) => [t.id, t]));
  function rematch(previous: HistoryEntry) {
    if (!team) return;
    const minutes = Math.round((Date.parse(previous.end) - Date.parse(previous.start)) / 60000);
    if (team.format.teamCount > 2) {
      open({ minutes });
      return;
    }
    if (!previous.opponentId || !previous.opponent) return;
    const partner = clubs.get(previous.opponentId);
    const windows =
      minutes <= team.format.durationMinutes
        ? partner?.windows.filter((w) => Date.parse(w) > Date.now())
        : undefined;
    const slot = windows?.find((w) => !conflict(matches, w, endTime(w, minutes))) ?? windows?.[0];
    open({ minutes, slot, opponent: { id: previous.opponentId, name: previous.opponent } });
  }
  function applied(p: ScrimPost) {
    return applications.data?.applications.find(
      (a) => a.scrimPostId === p.id && a.requestingTeamId === team?.id,
    );
  }
  function refresh() {
    posts.refresh();
    applications.refresh();
    feed.refresh();
    inbox.refresh();
    discovery.refresh();
  }
  useRealtimeEvents((e) => {
    if (e.type === "message:created" || e.type.startsWith("scrim:")) refresh();
    if (e.type === "availability:updated" || e.type === "lineup:updated") {
      discovery.refresh();
      if (e.teamId === team?.id) {
        hours.refresh();
        details.refresh();
      }
    }
  });
  const coverage = new Map<number, ReturnType<typeof coverageFor>>();
  function lineupAt(start: string, end: string, size: number) {
    if (hours.data && details.data && !coverage.has(size))
      coverage.set(size, coverageFor(details.data.members, hours.data, size));
    return coverage.get(size)?.(start, end);
  }
  const list = (posts.data?.posts ?? [])
    .filter((p) => {
      if (Date.parse(p.startsAt) <= Date.now()) return false;
      if (mine) return p.hostTeamId === team?.id;
      if (teams.some((t) => t.id === p.hostTeamId)) return false;
      if (ranked) return !applied(p) || applied(p)?.status === "withdrawn";
      const club = clubs.get(p.hostTeamId);
      return (
        (!dayFilter || dayFilter === localDate(p.startsAt)) &&
        (!team || matchesPreferences(prefs, club, p.format)) &&
        [
          p.hostTeamName,
          p.notes,
          p.titleName,
          formatLabel(p.format),
          club?.level,
          club?.servers,
          club?.region,
          club?.league,
        ]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase())
      );
    })
    .map((p) => {
      const size = p.format.lineupSize;
      const lineup = lineupAt(p.startsAt, p.endsAt, size);
      const clash = conflict(
        matches,
        p.startsAt,
        p.endsAt,
        mine ? (p.scrimId ?? undefined) : undefined,
      );
      const blocked = p.hostBusy || clash?.status === "confirmed";
      const club = clubs.get(p.hostTeamId);
      const match =
        discovery.data &&
        fit(
          discovery.data.mine,
          club,
          p,
          !!lineup?.ready && !blocked,
          lineup ? Math.max(0, size - lineup.starters.length - lineup.subs.length) : undefined,
          clash?.status === "pending",
          lineup ? Math.max(0, size - lineup.starters.length) : 0,
        );
      return { p, lineup, clash, blocked, club, match };
    })
    .filter(
      (row) =>
        mine ||
        (ranked
          ? !row.blocked && row.match?.compatible
          : !only || (row.lineup?.ready && !row.blocked)),
    )
    .sort(
      (a, b) =>
        (ranked ? compareFit(a.match, b.match) : 0) || a.p.startsAt.localeCompare(b.p.startsAt),
    );
  const current = list.find((row) => row.p.id === id) ?? list[0];
  const { p: selected, lineup, clash, club, match } = current ?? {};
  const loading =
    details.loading ||
    inbox.loading ||
    feed.loading ||
    ((!activity || mine) &&
      (posts.loading || applications.loading || discovery.loading || hours.loading));
  const problem =
    details.error ||
    feed.error ||
    inbox.error ||
    (!activity || mine
      ? posts.error || applications.error || hours.error || discovery.error
      : undefined);
  const tabs = [...(team ? ["Recommended"] : []), "Browse", ...(manager ? ["My activity"] : [])];
  function switchTab(next: string) {
    show(next);
    select(0);
    if (next === "My activity") review("Needs reply");
  }
  return (
    <>
      <Title
        title="Find scrims"
        hint={(team ? team.name + " / " : "") + (game?.name ?? "All games")}
      >
        {canEdit && (
          <button className="primary" onClick={() => open({})}>
            <Plus /> Post opening
          </button>
        )}
      </Title>
      <div className="stack market-page">
        <div className="tabs">
          {tabs.map((t) => (
            <button
              key={t}
              aria-pressed={tab === t || (t === "Browse" && !tabs.includes(tab))}
              onClick={() => switchTab(t)}
            >
              {t}
              {t === "My activity" && count > 0 && <span className="mono accent">{count}</span>}
            </button>
          ))}
        </div>
        {activity ? (
          <div className="view-switch">
            {(["Needs reply", "Sent", "My postings", "History"] as const).map((t) => (
              <button
                key={t}
                aria-pressed={queue === t}
                onClick={() => {
                  review(t);
                  select(0);
                }}
              >
                {t}
              </button>
            ))}
          </div>
        ) : ranked ? (
          <div className="between">
            <small>
              Ranked by lineup coverage, competitive level, location and practice history.
            </small>
            {team && manager && (
              <Link className="link" href={"/teams/" + team.id}>
                Competitive profile →
              </Link>
            )}
          </div>
        ) : (
          <div className="filters">
            {team && (
              <div className="view-switch">
                {["Openings", "Teams"].map((t, i) => (
                  <button
                    key={t}
                    aria-pressed={!!i === directory}
                    onClick={() => {
                      browse(!!i);
                      search("");
                    }}
                  >
                    {t}
                  </button>
                ))}
              </div>
            )}
            <input
              type="search"
              placeholder={
                partners ? "Team, region, level or server" : "Team, format, server or notes"
              }
              aria-label="Search"
              value={q}
              onChange={(e) => search(e.target.value)}
            />
            {!partners && (
              <input
                type="date"
                aria-label="Filter by date"
                value={date}
                onChange={(e) => pick(e.target.value)}
              />
            )}
            {team && !partners && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={only}
                  onChange={(e) => filter(e.target.checked)}
                />
                Full lineup
              </label>
            )}
            {team && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={favorites}
                  onChange={(e) => setPrefs({ ...prefs, favorites: e.target.checked })}
                />
                Favorites
              </label>
            )}
            {team && (
              <button
                className="secondary filter-toggle"
                aria-expanded={preset.expanded}
                aria-controls="browse-options"
                onClick={() => preset.expand(!preset.expanded)}
              >
                Filters{facets ? " · " + facets : ""}
                {preset.stored && !preset.changed ? " · Saved" : ""}
              </button>
            )}
            {(q ||
              dayFilter ||
              (only && !partners) ||
              favorites ||
              facets > 0 ||
              (partners && prefs.shared)) && (
              <button
                className="link"
                onClick={() => {
                  pick("");
                  search("");
                  override(false);
                  setPrefs(defaults);
                }}
              >
                Clear
              </button>
            )}
          </div>
        )}
        {team && tab === "Browse" && preset.expanded && (
          <DiscoveryFilters
            state={preset}
            discovery={discovery.data ?? undefined}
            modes={game?.formats ?? []}
          />
        )}
        <Problem
          text={problem}
          retry={() => {
            refresh();
            details.refresh();
            hours.refresh();
          }}
        />
        {tab === "Browse" && !partners && only && !date && (
          <small>
            Next 14 days · Includes substitutes and excludes booked times. Pick a date to look
            further ahead.
          </small>
        )}
        {!team && (
          <Empty href={game ? "/games/" + game.slug : "/games"} action="Create a team">
            Join a team to request scrims.
          </Empty>
        )}
        {loading ? (
          <Loading />
        ) : problem ? null : activity && team && queue === "History" ? (
          <History
            completedOnly={view === "history"}
            team={team}
            rematch={rematch}
            updated={discovery.refresh}
          />
        ) : activity && team && queue !== "My postings" ? (
          <ActivityList
            now={now}
            lineupAt={lineupAt}
            team={team}
            items={items}
            queue={queue}
            refresh={refresh}
          />
        ) : partners && team ? (
          <Partners
            team={team}
            manager={canEdit}
            teams={(discovery.data?.teams ?? []).filter((t) =>
              matchesPreferences({ ...prefs, shared: false, favorites: false }, t),
            )}
            open={prefs.shared}
            only={(next) => setPrefs({ ...prefs, shared: next })}
            refresh={discovery.refresh}
            invite={(opponent, slot) => open({ opponent, slot })}
            query={q}
            favorites={favorites}
          />
        ) : !selected ? (
          <Empty>
            {mine ? (
              "No open postings for this team."
            ) : ranked ? (
              <>
                No unbooked openings in your supported formats.{" "}
                <button
                  className="link"
                  onClick={() => {
                    browse(true);
                    switchTab("Browse");
                  }}
                >
                  Find a team to invite
                </button>
              </>
            ) : (
              "No openings match these filters."
            )}
          </Empty>
        ) : (
          <div className="columns market">
            <div>
              <div className="listing overline">
                <span>Local start</span>
                <span>{mine ? "Posting" : "Opponent"}</span>
                <span>Lineup</span>
                <span>{ranked ? "Match details" : "Notes"}</span>
              </div>
              {list.map(({ p, club, match, lineup, blocked, clash }) => (
                <button
                  key={p.id}
                  className="listing"
                  aria-pressed={p === selected}
                  onClick={() => {
                    select(p.id);
                    inspect();
                  }}
                >
                  <span>
                    <time dateTime={p.startsAt} title={zone(p.startsAt)}>
                      {time(p.startsAt)}
                    </time>
                    <small>{day(p.startsAt)}</small>
                  </span>
                  <span>
                    <b>
                      <Avatar
                        kind="team"
                        id={p.hostTeamId}
                        name={p.hostTeamName}
                        size={20}
                        fallback={null}
                      />
                      {p.hostTeamName}
                    </b>
                    {club?.favorite && <Star className="accent" fill="currentColor" />}
                    <small>
                      {applied(p)?.status ?? p.format.name} ·{" "}
                      {p.format.teamCount > 2
                        ? p.teamCount + "/" + p.format.teamCount + " teams"
                        : p.format.lineupSize + " per team"}
                    </small>
                    {!mine && <TeamRating reviews={club?.reviews} compact />}
                  </span>
                  <span className="mono">
                    {blocked ? (
                      <small className="blocked">Booked</small>
                    ) : lineup ? (
                      <LineupCount lineup={lineup} />
                    ) : (
                      "–"
                    )}
                  </span>
                  {ranked ? (
                    <span className="match-summary">
                      {[club?.level, club?.region].filter(Boolean).join(" · ") || p.titleName}
                      <small className={clash ? "warn" : match?.both ? "accent" : ""}>
                        {clash
                          ? "Pending invite"
                          : match?.both
                            ? "Both lineups available"
                            : club?.servers?.join(", ") || p.notes || "Matching format"}
                      </small>
                    </span>
                  ) : (
                    <span className="notes">{p.notes || "—"}</span>
                  )}
                  <ChevronRight />
                </button>
              ))}
            </div>
            <aside id="request" className="panel stack" key={selected.id}>
              <div className="inline">
                <Avatar kind="team" id={selected.hostTeamId} name={selected.hostTeamName} />
                <h2 className="grow">
                  {club ? (
                    <Link href={"/teams/" + club.id}>{selected.hostTeamName}</Link>
                  ) : (
                    selected.hostTeamName
                  )}
                </h2>
                {canEdit && team && club && (
                  <Favorite team={team} other={club} refresh={discovery.refresh} />
                )}
              </div>
              <div>
                <b>
                  {day(selected.startsAt)} · {timeRange(selected.startsAt, selected.endsAt, true)}
                </b>
                <p className="muted">
                  {formatLabel(selected.format)}
                  {selected.format.teamCount > 2 ? " · " + selected.teamCount + " joined" : ""}
                </p>
              </div>
              {ranked && match && (
                <div className="rationale">
                  <h3>Why this match</h3>
                  <p>{match.reasons.join(" · ")}</p>
                  {match.concerns.length > 0 && (
                    <div className="considerations">
                      <b>Worth checking</b>
                      {match.concerns.map((note) => (
                        <span key={note}>{note}</span>
                      ))}
                    </div>
                  )}
                </div>
              )}
              {!mine && club?.reviews && <TeamRating reviews={club.reviews} />}
              {club?.reliability && <ReliabilityStats data={club.reliability} />}
              {club && (
                <details className="opponent-facts">
                  <summary>Competitive profile</summary>
                  <ProfileFacts club={club} />
                </details>
              )}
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
                  {!ranked && (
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
                  )}
                </div>
              ) : (
                team &&
                !hours.loading &&
                (dayFilter === localDate(selected.startsAt) ? (
                  <small>Full block outside the availability window.</small>
                ) : (
                  <button
                    className="link"
                    onClick={() => {
                      if (mine) checkDate(localDate(selected.startsAt));
                      else {
                        if (ranked) {
                          show("Browse");
                          browse(false);
                          search("");
                          override(false);
                          setPrefs(defaults);
                        }
                        pick(localDate(selected.startsAt));
                      }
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
              {canEdit && team ? (
                mine ? (
                  <Applicants
                    pending={
                      inbox.data?.offers
                        .filter((o) => o.status === "pending" && Date.parse(o.expiresAt) > now)
                        .flatMap((o) => o.changes.map((c) => c.applicationId)) ?? []
                    }
                    review={(id) =>
                      review(
                        inbox.data?.offers.some(
                          (o) =>
                            o.status === "pending" &&
                            o.approvals.includes(team.id) &&
                            o.changes.some((c) => c.applicationId === id),
                        )
                          ? "Sent"
                          : "Needs reply",
                      )
                    }
                    blocked={!!current.blocked || !!feed.error}
                    post={selected}
                    refresh={refresh}
                    team={team}
                  />
                ) : (
                  <Apply
                    post={selected}
                    blocked={!!current.blocked || !!feed.error}
                    team={team}
                    current={applied(selected)}
                    refresh={refresh}
                  />
                )
              ) : user?.demoTeamId ? null : (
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
          initial={
            create.slot
              ? new Date(create.slot)
              : dayFilter
                ? midnight(dayFilter + "T00:00")
                : midnight()
          }
          initialSlot={create.slot}
          initialMinutes={create.minutes}
          opponent={create.opponent}
          matches={matches}
          close={() => open(null)}
          done={(d, direct, count) => {
            open(null);
            refresh();
            show("My activity");
            review(direct ? "Sent" : "My postings");
            select(0);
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
  pending,
  review,
  post,
  team,
  refresh,
  blocked,
}: {
  blocked: boolean;
  pending: (number | undefined)[];
  review: (id: number) => void;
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
  const latest = new Map<number, NonNullable<typeof list.data>["applications"][number]>();
  for (const application of list.data?.applications ?? []) {
    if ((latest.get(application.requestingTeamId)?.id ?? 0) < application.id)
      latest.set(application.requestingTeamId, application);
  }
  return (
    <div className="stack rule">
      <h3>Applications</h3>
      <Problem text={error || list.error} retry={list.refresh} />
      {list.loading ? (
        <Loading />
      ) : !list.data?.applications.length ? (
        <p className="muted">No applications yet.</p>
      ) : (
        [...latest.values()].map((a) => (
          <div className="stack" key={a.id}>
            <div className="between">
              <b>{a.requestingTeamName}</b>
              <Status value={a.status} />
            </div>
            <p>{a.message}</p>
            {a.status === "pending" && a.requestingBusy && (
              <small className="blocked">Opponent already booked</small>
            )}
            {a.status === "pending" && pending.includes(a.id) ? (
              <button className="link" onClick={() => review(a.id)}>
                Review in My activity
              </button>
            ) : (
              a.status === "pending" && (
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
                  <OfferButton
                    team={team}
                    opponent={a.requestingTeamName}
                    id={a.id}
                    postId={post.id}
                    kind="applications"
                    terms={{ start: post.startsAt, end: post.endsAt, format: post.format }}
                    refresh={() => {
                      refresh();
                      list.refresh();
                    }}
                  />
                </div>
              )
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
