"use client";
import { Avatar } from "@/components/pictures";
import { BlockLength } from "./block-length";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { Apply } from "./apply";
import { Modal, Empty, Loading, Problem } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { listMyScrimApplications, listScrimPosts } from "@/lib/api/endpoints";
import { plusDays, day, halfHours, localDate, playerName, zone, zoneSpan } from "@/lib/schedule";
import {
  byFit,
  coverageFor,
  lineupRole,
  practiceWindows,
  type Coverage,
  type PracticeWindow,
} from "@/lib/practice";
import type { Team, CalendarScrim, TeamAvailability, TeamDetails } from "@/types/domain";

type Props = {
  days: Date[];
  details: TeamDetails;
  data: TeamAvailability;
  size: number;
  matches: CalendarScrim[];
  minutes: number;
  duration: (minutes: number) => void;
  book?: (slot: string) => void;
  edit?: () => void;
};

export function BestTimes({
  days,
  details,
  data,
  size,
  matches,
  minutes,
  duration,
  book,
  edit,
}: Props) {
  const { time, timeRange } = useClock();
  const { teams } = useWorkspace();
  const { team, members } = details;
  const [choice, choose] = useState("");
  const posts = useRequest(String(team.titleId), () => listScrimPosts({ titleId: team.titleId }));
  const sent = useRequest(book ? "applied" : null, listMyScrimApplications);
  useRealtimeEvents((e) => {
    if (e.type.startsWith("scrim:") || e.type === "message:created") {
      posts.refresh();
      sent.refresh();
    }
  });
  const market = "/scrims/marketplace?teamId=" + team.id;
  const openings = (posts.data?.posts ?? []).filter(
    (p) =>
      p.format.id === team.format.id &&
      p.format.lineupSize === size &&
      p.format.teamCount === team.format.teamCount &&
      !teams.some((t) => t.id === p.hostTeamId) &&
      !sent.data?.applications.some(
        (a) =>
          a.status !== "withdrawn" && a.scrimPostId === p.id && a.requestingTeamId === team.id,
      ),
  );
  const coverage = coverageFor(members, data, size);
  const now = Date.now();
  const daily = days.map((d) =>
    practiceWindows(halfHours(d), minutes, coverage, matches, openings, now),
  );
  const best = daily.flatMap((options) => options.slice(0, 1)).sort(byFit)[0];
  const selected = daily.flat().find((b) => b.start === choice) ?? best;
  const alternatives = daily.find((list) => list.includes(selected)) ?? [];
  const replied = new Set(
    data.slots
      .filter((s) => Date.parse(s.startsAt) < +plusDays(days[0], 7))
      .flatMap((s) => [...s.availableAccountIds, ...s.unavailableAccountIds]),
  );
  const players = members.filter((m) => lineupRole(m) !== "staff");
  const missing = players.filter((m) => !replied.has(m.accountId));
  function emptyDay(d: Date) {
    const ids = new Set(players.map((m) => m.accountId));
    const replies = data.slots.filter((s) => localDate(s.startsAt) === localDate(d));
    if (replies.some((s) => s.availableAccountIds.some((id) => ids.has(id))))
      return "No full block";
    if (replies.some((s) => s.unavailableAccountIds.some((id) => ids.has(id))))
      return "No available players";
    return "No replies";
  }
  const waiting = posts.loading || sent.loading;
  const problem = posts.error || sent.error;
  function select(start: string) {
    choose(start);
    if (window.innerWidth <= 900)
      requestAnimationFrame(() => {
        document.getElementById("window-details")?.scrollIntoView({ block: "start" });
      });
  }
  return (
    <div className="stack">
      <div className="between practice-tools">
        <div>
          <h2>Recommended practice</h2>
          <p className="muted">
            {team.format.name} · {size} per team · {team.format.teamCount} teams ·{" "}
            {zoneSpan(days[0], plusDays(days[0], 7))}
          </p>
        </div>
        <BlockLength
          compact
          format={team.format}
          minutes={minutes}
          change={(n) => {
            choose("");
            duration(n);
          }}
        />
      </div>
      {!!missing.length && (
        <small className="muted">
          No hours submitted this week · {missing.map(playerName).join(", ")}
        </small>
      )}
      <Problem
        text={problem}
        retry={() => {
          posts.refresh();
          sent.refresh();
        }}
      />
      {waiting ? (
        <Loading label="Checking openings…" />
      ) : !selected ? (
        <div className="stack">
          <Empty>
            {!players.length
              ? "Assign starters or substitutes to check lineup coverage."
              : missing.length === players.length
                ? "Waiting for player availability this week."
                : "No free " +
                  minutes +
                  "-minute blocks with player availability. Try a shorter block or another week."}
          </Empty>
          <div className="actions">
            {edit && (
              <button className="secondary" onClick={edit}>
                Edit availability
              </button>
            )}
            <Link className="link" href={"/teams/" + team.id}>
              Check roster <ArrowRight />
            </Link>
          </div>
        </div>
      ) : (
        <div className="columns practice">
          <section>
            <div className="window-row overline">
              <span>Day</span>
              <span>Time</span>
              <span>Starters</span>
              <span>Subs</span>
              <span>Openings</span>
              <span />
            </div>
            {daily.map((options, i) => {
              const pick = options.includes(selected) ? selected : options[0];
              const date = days[i].toISOString();
              return pick ? (
                <button
                  key={date}
                  className="window-row"
                  aria-pressed={pick === selected}
                  onClick={() => select(pick.start)}
                >
                  <b>{day(date)}</b>
                  <span>
                    <time>{timeRange(pick.start, pick.end)}</time>
                    <small>{pick.pending ? "Invite pending" : fitLabel(pick.lineup)}</small>
                  </span>
                  <LineupMeter lineup={pick.lineup} />
                  <span className="mono">{pick.lineup.subs.length}</span>
                  <span className="mono">{problem ? "–" : pick.openings.length}</span>
                  <ChevronRight />
                </button>
              ) : (
                <div key={date} className="window-row unavailable">
                  <b>{day(date)}</b>
                  <span>
                    {+days[i] < now && localDate(days[i]) !== localDate(new Date(now))
                      ? "Past date"
                      : emptyDay(days[i])}
                  </span>
                </div>
              );
            })}
            <p className="muted practice-key">
              Counts include people available for the entire block. Starters take priority, then
              clear times and matching openings.
            </p>
          </section>
          <aside className="panel stack" id="window-details">
            <div>
              <div className="overline">
                {day(selected.start, true)} · {zone(selected.start)}
              </div>
              <h2>
                <time>{timeRange(selected.start, selected.end)}</time>
              </h2>
              <p className={selected.lineup.ready ? "accent" : "muted"}>
                {fitLabel(selected.lineup)} · {minutes} min
              </p>
            </div>
            {alternatives.length > 1 && (
              <label>
                Start time
                <select value={selected.start} onChange={(e) => choose(e.target.value)}>
                  {[...alternatives]
                    .sort((a, b) => a.start.localeCompare(b.start))
                    .map((w) => (
                      <option key={w.start} value={w.start}>
                        {time(w.start)} {zone(w.start)} ·{" "}
                        {Math.min(w.lineup.starters.length, size)}/{size}
                        {w.lineup.subs.length
                          ? " + " +
                            w.lineup.subs.length +
                            (w.lineup.subs.length === 1 ? " sub" : " subs")
                          : ""}
                        {w.openings.length ? " · " + w.openings.length + " open" : ""}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {selected.pending && (
              <p className="warn">
                Overlaps a pending invite with {selected.pending.opponent.name} at{" "}
                {time(selected.pending.scheduledAt)}.
              </p>
            )}
            {!problem && (
              <Opponents
                key={selected.start}
                window={selected}
                team={team}
                market={market}
                refresh={book ? sent.refresh : undefined}
              />
            )}
            {book && (
              <button
                className={selected.openings.length ? "secondary" : "primary"}
                onClick={() => book(selected.start)}
              >
                Schedule here <ArrowRight />
              </button>
            )}
            <Link className="link" href={market + "&date=" + localDate(selected.start)}>
              All openings that day <ArrowRight />
            </Link>
            <LineupDetail lineup={selected.lineup} />
          </aside>
        </div>
      )}
    </div>
  );
}
function Opponents({
  window: w,
  team,
  market,
  refresh,
}: {
  window: PracticeWindow;
  team: Team;
  market: string;
  refresh?: () => void;
}) {
  const { timeRange } = useClock();
  const [id, inspect] = useState<number>();
  const post = w.openings.find((p) => p.id === id);
  return (
    <div className="rule">
      <h3>Matching openings</h3>
      {!w.openings.length && <p className="muted">No new listings for this exact block.</p>}
      {w.openings.map((p) => (
        <div className="partner" key={p.id}>
          <Link
            className="inline grow"
            href={market + "&date=" + localDate(w.start) + "&postId=" + p.id}
          >
            <Avatar kind="team" id={p.hostTeamId} name={p.hostTeamName} />
            <b className="grow">{p.hostTeamName}</b>
            {!refresh && <ChevronRight />}
          </Link>
          {refresh && (
            <button className="primary" onClick={() => inspect(p.id)}>
              Request
            </button>
          )}
        </div>
      ))}
      {post && refresh && (
        <Modal title={"Request " + post.hostTeamName} close={() => inspect(undefined)}>
          <div className="stack">
            <div>
              <b>
                {day(post.startsAt)} · {timeRange(post.startsAt, post.endsAt, true)}
              </b>
              <p className="muted">
                {post.titleName} · {fitLabel(w.lineup)}
              </p>
            </div>
            {post.notes && <p>{post.notes}</p>}
            {w.pending && (
              <p className="warn">Overlaps a pending invite with {w.pending.opponent.name}.</p>
            )}
            <Apply
              team={team}
              post={post}
              blocked={false}
              refresh={() => {
                inspect(undefined);
                refresh();
              }}
            />
          </div>
        </Modal>
      )}
    </div>
  );
}
function fitLabel({ size, starters, subs, ready, unanswered }: Coverage) {
  if (starters.length >= size) return "All starters";
  if (ready)
    return size - starters.length === 1
      ? "With 1 sub"
      : "With " + (size - starters.length) + " subs";
  const short = size - starters.length - subs.length;
  return unanswered.length >= short
    ? "Need " + short + (short === 1 ? " reply" : " replies")
    : short + " short";
}

function LineupMeter({ lineup: c }: { lineup: Coverage }) {
  return (
    <span className="starter-meter">
      <span className="mono">
        {Math.min(c.starters.length, c.size)}/{c.size}
      </span>
      <span aria-hidden="true">
        {Array.from({ length: Math.min(c.size, 10) }, (_, i) => (
          <i
            key={i}
            data-present={i + 1 <= (c.starters.length * Math.min(c.size, 10)) / c.size}
          />
        ))}
      </span>
    </span>
  );
}

export function LineupDetail({ lineup: c }: { lineup: Coverage }) {
  return (
    <dl className="lineup-detail">
      {(
        [
          ["Starters", c.starters],
          ["Subs", c.subs],
          ["Staff", c.staff],
          ["Unavailable", c.unavailable],
          ["Partial reply", c.partial],
          ["No reply", c.unanswered.filter((m) => !c.partial.includes(m))],
        ] as const
      ).map(
        ([label, list]) =>
          !!list.length && (
            <div key={label}>
              <dt>
                {label} · {list.length}
              </dt>
              <dd>{list.map(playerName).join(", ")}</dd>
            </div>
          ),
      )}
    </dl>
  );
}
