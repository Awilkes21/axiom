"use client";
import { useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { Apply } from "./apply";
import { Modal, Empty, Loading, Monogram, Problem } from "@/components/ui";
import { useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { listMyScrimApplications, listScrimPosts } from "@/lib/api/endpoints";
import { day, halfHours, localDate, playerName, time, zone } from "@/lib/schedule";
import {
  byFit,
  coverageFor,
  durations,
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
  edit: () => void;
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
      !teams.some((t) => t.id === p.hostTeamId) &&
      !sent.data?.applications.some(
        (a) => a.scrimPostId === p.id && a.requestingTeamId === team.id,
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
            Best unbooked time each day · {size} players · {zone(days[0].toISOString())}
          </p>
        </div>
        <label className="inline">
          Block length
          <select
            value={minutes}
            onChange={(e) => {
              choose("");
              duration(+e.target.value);
            }}
          >
            {durations.map((n) => (
              <option key={n} value={n}>
                {n} min
              </option>
            ))}
          </select>
        </label>
      </div>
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
            No free {minutes}-minute blocks with player availability. Try a shorter block or
            another week.
          </Empty>
          <div className="actions">
            <button className="secondary" onClick={edit}>
              Edit availability
            </button>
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
                    <time>
                      {time(pick.start)}–{time(pick.end)}
                    </time>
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
                      : "No available block"}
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
                <time>
                  {time(selected.start)}–{time(selected.end)}
                </time>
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
            <Monogram name={p.hostTeamName} />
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
                {day(post.startsAt)} · {time(post.startsAt)}–{time(post.endsAt)}{" "}
                {zone(post.startsAt)}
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
function fitLabel({ size, starters, subs, ready }: Coverage) {
  if (starters.length >= size) return "All starters";
  if (ready)
    return size - starters.length === 1
      ? "With 1 sub"
      : "With " + (size - starters.length) + " subs";
  return size - starters.length - subs.length + " short";
}

function LineupMeter({ lineup: c }: { lineup: Coverage }) {
  return (
    <span className="starter-meter">
      <span className="mono">
        {Math.min(c.starters.length, c.size)}/{c.size}
      </span>
      <span aria-hidden="true">
        {Array.from({ length: c.size }, (_, i) => (
          <i key={i} data-present={i < c.starters.length} />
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
          ["Missing starters", c.missing],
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
