"use client";
import "./practice.css";
import { BlockLength } from "./block-length";
import { useState } from "react";
import {
  conflict,
  coverageFor,
  endTime,
  lineupLabel,
  formatLabel,
  regularOpponents,
  weeklyDates,
} from "@/lib/practice";
import {
  createScrim,
  createScrimPost,
  getTeamAvailability,
  getTeamDetails,
  getUpcomingScrims,
} from "@/lib/api/endpoints";
import { TeamSearch } from "@/components/team-search";
import { Modal, Problem } from "@/components/ui";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import { useAction, useRequest } from "@/hooks/use-request";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { day, halfHours, localDate, midnight, startSlot, zone, plusDays } from "@/lib/schedule";
import type { Team, TeamMember, CalendarScrim } from "@/types/domain";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";

export function ScrimForm({
  team,
  initial,
  initialSlot,
  initialMinutes,
  close,
  done,
  matches,
  opponent,
}: {
  team: Team;
  initial: Date;
  initialSlot?: string;
  initialMinutes?: number;
  close: () => void;
  done: (date: Date, direct: boolean, count: number) => void;
  matches: CalendarScrim[];
  opponent?: Pick<Team, "id" | "name">;
}) {
  const { time, timeRange } = useClock();
  const { games, teams } = useWorkspace();
  const lobby = team.format.teamCount > 2;
  const [direct, mode] = useState(!!opponent && !lobby),
    [target, select] = useState<Pick<Team, "id" | "name"> | undefined>(opponent);
  const [weeks, repeat] = useState(1);
  const history = useRequest(direct && !target ? "opponents:" + team.id : null, () =>
    getUpcomingScrims(team.id, false),
  );
  const opponentFeed = useRequest(direct && target ? "schedule:" + target.id : null, () =>
    getUpcomingScrims(target!.id),
  );
  const regulars = regularOpponents(history.data?.scrims ?? matches).filter(
    (o) => !teams.some((t) => t.id === o.id),
  );
  const roster = useRequest("roster:" + team.id, () => getTeamDetails(team.id));
  useRealtimeEvents((event) => {
    if (event.type === "lineup:updated" && event.teamId === team.id) roster.refresh();
  });
  const game = games.find((g) => g.id === team.titleId);
  const [date, setDate] = useState(
      localDate(
        halfHours(initial).some((s) => Date.parse(s) > Date.now())
          ? initial
          : plusDays(midnight(), 1),
      ),
    ),
    [start, setStart] = useState(initialSlot ?? "19:00");
  const [notes, edit] = useState(""),
    [minutes, duration] = useState(initialMinutes ?? team.format.durationMinutes);
  const { run, busy, error, fail } = useAction();
  useUnsavedChanges(!!notes && !busy);
  const slots = date
    ? halfHours(midnight(date + "T00:00")).filter(
        (s) => Date.parse(s) > Date.now() && new Date(s).getUTCMinutes() % 30 === 0,
      )
    : [];
  const iso = startSlot(slots, start);
  const changesOffset =
    slots.length > 1 &&
    new Date(slots[0]).getTimezoneOffset() !==
      new Date(slots[slots.length - 1]).getTimezoneOffset();
  const dates = iso ? weeklyDates(iso, weeks) : [];
  const blocks = dates.map((start) => {
    const end = endTime(start, minutes);
    const opponentMatch = direct && conflict(opponentFeed.data?.scrims ?? [], start, end);
    return {
      start,
      end,
      clash: conflict(matches, start, end),
      opponentBusy: opponentMatch && opponentMatch.status === "confirmed",
    };
  });
  const blocked = blocks.some((b) => b.opponentBusy || b.clash?.status === "confirmed");
  function dismiss() {
    if (!busy && (!notes || confirm("Discard your notes?"))) close();
  }
  return (
    <Modal title="New scrim" close={dismiss}>
      <form
        className="stack practice-form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!iso || Date.parse(iso) <= Date.now()) return fail("Choose a future time.");
          if (!dates.length || blocked) return;
          if (direct) {
            if (!target) return fail("Select an opponent.");
            void run(
              () => createScrim(team.id, target.id, iso, minutes, dates.slice(1)),
              () => done(new Date(iso), true, weeks),
            );
          } else
            void run(
              () =>
                createScrimPost(
                  team.id,
                  iso,
                  endTime(iso, minutes),
                  notes.trim(),
                  dates.slice(1),
                ),
              () => done(new Date(iso), false, weeks),
            );
        }}
      >
        <div className="tabs">
          {["Post an opening", "Invite a team"].map((s, i) => (
            <button
              type="button"
              key={s}
              disabled={lobby && i === 1}
              aria-pressed={direct === !!i}
              onClick={() => {
                mode(!!i);
                fail("");
              }}
            >
              {s}
            </button>
          ))}
        </div>
        <p>
          <b>{team.name}</b> · {game?.name}
          <br />
          <small>
            {formatLabel(team.format)}
            {lobby ? " · Fill your lobby through an opening." : ""}
          </small>
        </p>
        {direct &&
          (target ? (
            <div className="between">
              <b>vs {target.name}</b>
              <button className="link" type="button" onClick={() => select(undefined)}>
                Change
              </button>
            </div>
          ) : (
            <>
              {regulars.length > 0 && (
                <label>
                  Regular opponents
                  <select
                    value=""
                    onChange={(e) =>
                      select(regulars.find((o) => o.id === Number(e.target.value)))
                    }
                  >
                    <option value="">Choose a practice partner</option>
                    {regulars.map((o) => (
                      <option value={o.id} key={o.id}>
                        {o.name} · {o.count} confirmed
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <TeamSearch
                label="Opponent"
                title={team.titleId}
                exclude={teams.map((t) => t.id)}
                select={select}
              />
            </>
          ))}
        <div className="pair">
          <label>
            Date
            <input
              type="date"
              required
              value={date}
              min={localDate(new Date())}
              onChange={(e) => setDate(e.target.value)}
            />
          </label>
          <label>
            Start · {zone(iso)}
            <select required value={iso ?? ""} onChange={(e) => setStart(e.target.value)}>
              {!slots.length && <option value="">No times left</option>}
              {slots.map((s) => (
                <option value={s} key={s}>
                  {time(s)}
                  {changesOffset ? " " + zone(s) : ""}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="pair">
          <BlockLength format={team.format} minutes={minutes} change={duration} />
          <label>
            Repeat
            <select value={weeks} onChange={(e) => repeat(+e.target.value)}>
              <option value={1}>Once</option>
              {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                <option key={n} value={n}>
                  Weekly · {n} dates
                </option>
              ))}
            </select>
          </label>
        </div>
        {!direct && (
          <label>
            Notes (optional)
            <textarea
              placeholder="Maps, server, format…"
              maxLength={500}
              value={notes}
              onChange={(e) => edit(e.target.value)}
            />
          </label>
        )}
        {iso && !dates.length && (
          <p className="warn">A clock change skips this time. Choose another start.</p>
        )}
        <div className="practice-preview" aria-live="polite">
          {blocks.map(({ start, end, clash, opponentBusy }) => (
            <div key={start}>
              <div className="between">
                <b>
                  {day(start)} · {timeRange(start, end, weeks > 1)}
                </b>
                {roster.data && (
                  <BlockCoverage
                    members={roster.data.members}
                    team={team}
                    size={team.format.lineupSize}
                    start={start}
                    end={end}
                  />
                )}
              </div>
              {opponentBusy && (
                <p className="warn">{target?.name} already has a confirmed scrim.</p>
              )}
              {clash && (
                <p className="warn">
                  {clash.status === "confirmed" ? "Already booked" : "Pending invite"} ·{" "}
                  {clash.opponent.name} at {time(clash.scheduledAt)}
                </p>
              )}
            </div>
          ))}
          {weeks > 1 && (
            <small>
              Each date can be answered separately. Manage one date or all upcoming dates
              together. {blocked && "Resolve conflicts before saving."}
            </small>
          )}
        </div>
        {direct && opponentFeed.error && (
          <small>Opponent conflicts will be checked when you send.</small>
        )}
        <Problem text={error || roster.error} />
        <button
          className="primary"
          disabled={
            !dates.length || blocked || busy || (direct && (!target || opponentFeed.loading))
          }
        >
          {busy
            ? "Saving…"
            : weeks > 1
              ? direct
                ? "Send " + weeks + " invites"
                : "Post " + weeks + " openings"
              : direct
                ? "Send invite"
                : "Post opening"}
        </button>
      </form>
    </Modal>
  );
}

function BlockCoverage({
  members,
  team,
  size,
  start,
  end,
}: {
  members: TeamMember[];
  team: Team;
  size: number;
  start: string;
  end: string;
}) {
  const data = useRequest(team.id + ":" + localDate(start), () =>
    getTeamAvailability(team.id, midnight(start).toISOString(), 2),
  );
  useRealtimeEvents((event) => {
    if (event.type === "availability:updated" && event.teamId === team.id) data.refresh();
  });
  const lineup = data.data && coverageFor(members, data.data, size)(start, end);
  return (
    <small className={lineup?.ready ? "accent" : undefined}>
      {lineup ? lineupLabel(lineup) : data.loading ? "Checking…" : "Availability unavailable"}
    </small>
  );
}
