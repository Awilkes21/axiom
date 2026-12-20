"use client";
import { useState } from "react";
import { useSearchParams } from "next/navigation";
import Link from "next/link";
import { Plus, MessageSquare, ChevronRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { Loading, Problem, Empty, Title, Status, Monogram } from "@/components/ui";
import { ScrimForm } from "@/components/calendar/scrim-form";
import { useAction, useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import {
  applyToScrimPost,
  decideScrimApplication,
  getTeamDetails,
  getTeamAvailability,
  getUpcomingScrims,
  listScrimPosts,
  listMyScrimApplications,
  listScrimPostApplications,
} from "@/lib/api/endpoints";
import { day, localDate, manages, midnight, time, zone } from "@/lib/schedule";
import type { ScrimPost, Team, ScrimApplication } from "@/types/domain";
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
    [id, select] = useState(0),
    [q, search] = useState(""),
    [only, filter] = useState(false);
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
  function coverage(p: ScrimPost) {
    return hours.data?.slots.find((s) => s.startsAt === p.startsAt);
  }
  function refresh() {
    posts.refresh();
    applications.refresh();
    feed.refresh();
  }
  useRealtimeEvents((e) => {
    if (e.type === "message:created" || e.type.startsWith("scrim:")) refresh();
  });
  const list = (posts.data?.posts ?? [])
    .filter((p) => {
      if (mine) return p.hostTeamId === team?.id && Date.parse(p.startsAt) > Date.now();
      if (teams.some((t) => p.hostTeamId === t.id) || Date.parse(p.startsAt) < Date.now())
        return false;
      if (sent && !applied(p)) return false;
      return (
        (!date || date === localDate(p.startsAt)) &&
        (!only || coverage(p)?.allAvailable) &&
        [p.hostTeamName, p.notes, p.titleName]
          .join(" ")
          .toLowerCase()
          .includes(q.trim().toLowerCase())
      );
    })
    .sort((a, b) => a.startsAt.localeCompare(b.startsAt));
  const selected = list.find((p) => p.id === id) ?? list[0];
  const clash =
    selected &&
    matches.find(
      (m) =>
        m.status !== "canceled" &&
        m.scheduledAt >= selected.startsAt &&
        m.scheduledAt < selected.endsAt,
    );
  const loading =
    posts.loading || details.loading || applications.loading || (only && hours.loading);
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
              placeholder="Search team or notes"
              value={q}
              onChange={(e) => search(e.target.value)}
              aria-label="Search team or notes"
            />
            <input
              type="date"
              aria-label="Filter by date"
              value={date}
              onChange={(e) => pick(e.target.value)}
            />
            {team && (
              <label className="check">
                <input type="checkbox" checked={only} onChange={(e) => filter(e.target.checked)} />
                Full roster at start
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
          <small>Checking the next 14 days. Choose a date for later openings.</small>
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
                <span>Start · {zone()}</span>
                <span>{mine ? "Posting" : "Opponent"}</span>
                <span>Available</span>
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
                    <time>{time(p.startsAt)}</time>
                    <small>{day(p.startsAt)}</small>
                  </span>
                  <span>
                    <b>{p.hostTeamName}</b>
                    <small>{applied(p)?.status ?? p.titleName}</small>
                  </span>
                  <span className="mono">
                    {hours.data &&
                    p.startsAt >= hours.data.windowStart &&
                    p.startsAt < hours.data.windowEnd
                      ? (coverage(p)?.availableCount ?? 0) +
                        " / " +
                        (details.data?.members.length ?? "–")
                      : "–"}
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
                  {time(selected.startsAt)} – {time(selected.endsAt)} {zone(selected.startsAt)} ·{" "}
                  {selected.titleName}
                </p>
              </div>
              {selected.notes && <p className="note-body">{selected.notes}</p>}
              {clash && (
                <p className="warn">
                  {clash.opponent.name} is on your calendar at {time(clash.scheduledAt)}.
                </p>
              )}
              {manager && team ? (
                mine ? (
                  <Applicants post={selected} refresh={refresh} team={team} />
                ) : (
                  <Apply
                    post={selected}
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
          done={(d, direct) => {
            open(false);
            refresh();
            if (!direct) show("My postings");
            notify(direct ? "Invite sent." : "Opening posted for " + day(d) + ".");
          }}
        />
      )}
    </>
  );
}
function Apply({
  post,
  team,
  current,
  refresh,
}: {
  post: ScrimPost;
  team: Team;
  current?: ScrimApplication;
  refresh: () => void;
}) {
  const [message, edit] = useState("");
  const { notify } = useWorkspace();
  const { busy, run, error } = useAction();
  if (current && ["pending", "accepted"].includes(current.status))
    return <Status value={current.status} label={"Request " + current.status} />;
  return (
    <form
      className="stack rule"
      onSubmit={(e) => {
        e.preventDefault();
        void run(
          () => applyToScrimPost(post.id, team.id, message.trim()),
          () => {
            notify("Request sent.");
            refresh();
          },
        );
      }}
    >
      <label>
        Message to host (optional)
        <textarea
          maxLength={500}
          placeholder="Map or server preferences…"
          value={message}
          onChange={(e) => edit(e.target.value)}
        />
      </label>
      <Problem text={error} />
      <button className="primary" disabled={busy}>
        {busy ? "Sending…" : "Apply as " + team.name}
      </button>
    </form>
  );
}
function Applicants({ post, team, refresh }: { post: ScrimPost; team: Team; refresh: () => void }) {
  const { notify } = useWorkspace();
  const list = useRequest(String(post.id), () => listScrimPostApplications(post.id));
  const { busy, run, error } = useAction();
  useRealtimeEvents((e) => {
    if (e.type === "message:created") list.refresh();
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
            {a.status === "pending" && (
              <div className="actions">
                {(["accepted", "rejected"] as const).map((d) => (
                  <button
                    key={d}
                    disabled={busy}
                    className={d === "accepted" ? "primary" : "secondary"}
                    onClick={() => {
                      if (
                        confirm(
                          d === "accepted"
                            ? "Confirm this scrim and decline other applicants?"
                            : "Decline this application?",
                        )
                      )
                        void run(
                          () => decideScrimApplication(a.id, d),
                          () => {
                            notify(d === "accepted" ? "Scrim confirmed." : "Application declined.");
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
