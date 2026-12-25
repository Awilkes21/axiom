"use client";
import { Avatar } from "@/components/pictures";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ChevronRight, Plus, Search, Pencil, MessageSquare } from "lucide-react";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { Loading, Problem, Empty, Title, Status, Pager, Modal, Monogram } from "@/components/ui";
import { TeamSearch } from "@/components/team-search";
import { useAction, useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import {
  getTeamDetails,
  getTeamAvailability,
  getUpcomingScrims,
  cancelScrim,
  leaveLobby,
  respondToScrimInvite,
} from "@/lib/api/endpoints";
import {
  localDate,
  localPeriod,
  midnight,
  day,
  zoneSpan,
  zone,
  halfHours,
  weekOf,
  plusDays,
  manages,
  playerName,
  onDay,
  incoming,
} from "@/lib/schedule";
import type { CalendarScrim, TeamAvailability, TeamDetails } from "@/types/domain";
import { AvailabilityEditor } from "./availability-calendar";
import { OfferButton } from "@/components/negotiation";
import { ManagePractice } from "./series-editor";
import { BestTimes, LineupDetail } from "./best-times";
import {
  type Coverage,
  conflict,
  coverageFor,
  endTime,
  lineupLabel,
  lineupRole,
  formatLabel,
  matchName,
  scrimEnd,
} from "@/lib/practice";
import { ScrimForm } from "./scrim-form";
import { Invitations } from "@/components/invitations";

export function Planner({ calendar = false }: { calendar?: boolean }) {
  const { team, game } = useWorkspace();
  const params = useSearchParams(),
    router = useRouter();
  const [find, search] = useState(false);
  const id = Number(params.get("teamId")) || team?.id;
  const details = useRequest(id ? String(id) : null, () => getTeamDetails(id!));
  useRealtimeEvents((event) => {
    if (event.type === "lineup:updated" && event.teamId === id) details.refresh();
  });
  const finder = (
    <button className="secondary" onClick={() => search(true)}>
      <Search />
      Team calendar
    </button>
  );
  return (
    <>
      {find && (
        <Modal title="View a team calendar" close={() => search(false)}>
          <TeamSearch
            select={(t) => {
              search(false);
              router.push("/scrims?teamId=" + t.id);
            }}
          />
        </Modal>
      )}
      {!id ? (
        <>
          <Title title="Schedule">{finder}</Title>
          <Invitations />
          <Empty href={game ? "/games/" + game.slug : "/games"} action="Create a team">
            Join a team or create one to start scheduling.
          </Empty>
        </>
      ) : details.loading ? (
        <Loading label="Loading roster…" />
      ) : details.error ? (
        <>
          <Problem text={details.error} retry={details.refresh} />
          {finder}
        </>
      ) : (
        details.data && (
          <Schedule
            key={
              id +
              ":" +
              details.data.team.format.id +
              ":" +
              (params.get("start") ?? "") +
              ":" +
              (params.get("scrimId") ?? "") +
              ":" +
              (params.get("date") ?? "") +
              ":" +
              (params.get("view") ?? "")
            }
            details={details.data}
            calendar={calendar}
            find={() => search(true)}
          />
        )
      )}
    </>
  );
}

function Schedule({
  details,
  calendar,
  find,
}: {
  details: TeamDetails;
  calendar: boolean;
  find: () => void;
}) {
  const { team, members } = details;
  const { time, periods } = useClock();
  const { games, user, notify } = useWorkspace();
  const game = games.find((g) => g.id === team.titleId);
  const role = members.find((m) => m.accountId === user?.id)?.role;
  const params = useSearchParams();
  const instant = params.get("start");
  const initial =
    instant && Number.isFinite(Date.parse(instant)) ? localDate(instant) : params.get("date");
  const today = midnight();
  const [start, move] = useState(() =>
    initial && /^\d{4}-\d\d-\d\d$/.test(initial) && Number.isFinite(Date.parse(initial))
      ? midnight(initial + "T00:00")
      : today,
  );
  const [index, pick] = useState(0),
    [focus, select] = useState(Number(params.get("scrimId")) || 0);
  const [view, change] = useState(
    role && params.get("view") === "best"
      ? "Best times"
      : calendar && !initial
        ? "Month"
        : "Week",
  );
  const [editor, edit] = useState(false),
    [booking, book] = useState<{ date: Date; slot?: string; minutes?: number }>();
  const size = team.format.lineupSize;
  const [minutes, duration] = useState(team.format.durationMinutes);
  const [chosenPeriod, shift] = useState<number>();
  const [slot, inspect] = useState("");
  const feed = useRequest(String(team.id), () => getUpcomingScrims(team.id));
  const availability = useRequest(
    role && (view === "Week" || view === "Best times") ? team.id + localDate(start) : null,
    () => getTeamAvailability(team.id, start.toISOString(), 8),
  );
  const matches = feed.data?.scrims ?? [];
  const active = matches.filter((m) => m.status !== "canceled");
  const requests = active.filter((m) => manages(role) && incoming(m, team.id));
  const date = plusDays(start, index);
  const list = onDay(matches, date);
  const match =
    list.find((m) => m.id === focus) ?? list.find((m) => m.status !== "canceled") ?? list[0];
  const at = slot || (match?.status !== "canceled" ? match?.scheduledAt : undefined);
  const period = chosenPeriod ?? (at ? localPeriod(at) : 2);
  const count = availability.data && coverageFor(members, availability.data, size);
  const info = slot && count ? count(slot, endTime(slot, 30)) : undefined;
  const starterIds = new Set(
    members.filter((m) => lineupRole(m) === "starter").map((m) => m.accountId),
  );
  const days = weekOf(start);
  const canBook = manages(role) && !user?.demoTeamId;
  const market = "/scrims/marketplace?teamId=" + team.id;
  useRealtimeEvents((event) => {
    if (event.type.startsWith("scrim:")) feed.refresh();
    if (event.type === "availability:updated" && event.teamId === team.id) availability.refresh();
  });
  function show(d: Date, m?: CalendarScrim) {
    move(d);
    pick(0);
    select(m?.id ?? 0);
    change("Week");
    inspect("");
    shift(undefined);
  }
  function revealDetails() {
    if (window.innerWidth <= 900)
      requestAnimationFrame(() =>
        document.getElementById("day-inspector")?.scrollIntoView({ block: "nearest" }),
      );
  }
  function page(delta: number) {
    if (view === "Month")
      move(delta ? new Date(start.getFullYear(), start.getMonth() + delta, 1) : today);
    else move(delta ? plusDays(start, delta * 7) : today);
    pick(0);
    select(0);
    inspect("");
  }
  const toolbar = (
    <div className="tabs">
      {["Week", ...(role ? ["Best times"] : []), "Month", "Agenda"].map((v) => (
        <button
          key={v}
          aria-pressed={view === v}
          onClick={() => {
            inspect("");
            change(v);
          }}
        >
          {v}
        </button>
      ))}
    </div>
  );
  return (
    <>
      <Title
        title={role ? "Schedule" : team.name}
        hint={role ? team.name + " / " + game?.name : game?.name + " / Public calendar"}
      >
        <button
          className="icon"
          aria-label="Find a team calendar"
          title="Find a team calendar"
          onClick={find}
        >
          <Search />
        </button>
        {role && !user?.demoTeamId && (
          <button className="secondary" onClick={() => edit(true)}>
            <Pencil />
            My availability
          </button>
        )}
        {canBook && (
          <button
            className="primary"
            onClick={() =>
              book({
                date: view === "Week" && date >= today ? date : today,
                minutes: view === "Best times" ? minutes : undefined,
              })
            }
          >
            <Plus />
            New scrim
          </button>
        )}
      </Title>
      <div className="between plan-tools">
        {toolbar}
        {view !== "Agenda" && (
          <div className="actions">
            <b>
              {view === "Month"
                ? start.toLocaleDateString("en-US", { month: "long", year: "numeric" })
                : range(start, days[6])}
            </b>
            <Pager label={view === "Month" ? "month" : "week"} move={page} />
          </div>
        )}
      </div>
      <Problem text={feed.error} retry={feed.refresh} />
      {feed.error ? null : feed.loading ? (
        <Loading />
      ) : view === "Best times" && role ? (
        availability.loading ? (
          <Loading label="Checking player availability…" />
        ) : availability.data ? (
          <BestTimes
            days={days}
            details={details}
            data={availability.data}
            size={size}
            matches={matches}
            minutes={minutes}
            duration={duration}
            edit={user?.demoTeamId ? undefined : () => edit(true)}
            book={canBook ? (s) => book({ date: new Date(s), slot: s, minutes }) : undefined}
          />
        ) : (
          <Problem text={availability.error} retry={availability.refresh} />
        )
      ) : view === "Agenda" ? (
        <div className="stack">
          <span className="muted">
            Upcoming scrims ·{" "}
            {Intl.DateTimeFormat().resolvedOptions().timeZone.replaceAll("_", " ")}
          </span>
          <div className="rows agenda">
            {matches.map((m) => (
              <button
                key={m.id}
                className="row result"
                onClick={() => show(midnight(m.scheduledAt), m)}
              >
                <span>{day(m.scheduledAt)}</span>
                <time>{time(m.scheduledAt)}</time>
                <b className="grow">{matchName(m)}</b>
                <Status value={m.status} />
                <ChevronRight />
              </button>
            ))}
          </div>
          {!matches.length && <Empty>No upcoming scrims.</Empty>}
        </div>
      ) : view === "Month" ? (
        <Month date={start} matches={matches} choose={show} />
      ) : (
        <>
          <div className="week-strip">
            {days.map((d, i) => {
              const fixtures = onDay(active, d);
              return (
                <button
                  key={i}
                  aria-description={day(d, true) + ", " + fixtures.length + " scheduled"}
                  aria-pressed={i === index}
                  onClick={() => {
                    pick(i);
                    select(0);
                    inspect("");
                    if (fixtures.length) shift(undefined);
                  }}
                >
                  <span className="day-label">
                    <span className="overline">
                      {d.toLocaleDateString("en-US", { weekday: "short" })}
                    </span>
                    <b>{d.getDate()}</b>
                  </span>
                  {role && (
                    <div className="bars" aria-hidden="true">
                      {periodSlots(d, period).map((s) => {
                        const count =
                          availability.data?.slots
                            .find((slot) => slot.startsAt === s)
                            ?.availableAccountIds.filter((id) => starterIds.has(id)).length ?? 0;
                        return (
                          <i
                            key={s}
                            title={time(s) + " · " + count + " starters available"}
                            style={{
                              height: Math.max(6, (Math.min(size, count) * 100) / size) + "%",
                            }}
                          />
                        );
                      })}
                    </div>
                  )}
                  <span className="fixture-count">
                    {fixtures.length ? (
                      <>
                        {fixtures.length}
                        <span>{fixtures.length === 1 ? " scrim" : " scrims"}</span>
                      </>
                    ) : (
                      <>
                        –<span> Open</span>
                      </>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
          <div className="between strip-caption">
            <small>
              {role ? "Starter coverage · " + periods[period] : "Upcoming scrims"} ·{" "}
              {zoneSpan(start, plusDays(start, 7))}
            </small>
            {role && (
              <select
                aria-label="Hours shown"
                value={period}
                onChange={(e) => {
                  shift(+e.target.value);
                  inspect("");
                }}
              >
                {["Overnight", "Daytime", "Evening"].map((l, i) => (
                  <option value={i} key={i}>
                    {l}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="columns day-content">
            <section className="stack">
              <div className="between">
                <h2>{day(date, true)}</h2>
                {localDate(date) === localDate(today) && (
                  <span className="overline accent">Today</span>
                )}
              </div>
              {list.length ? (
                <div className="fixtures">
                  {list.map((m) => (
                    <button
                      key={m.id}
                      aria-pressed={!slot && m === match}
                      onClick={() => {
                        inspect("");
                        select(m.id);
                        shift(undefined);
                        revealDetails();
                      }}
                    >
                      <time>{time(m.scheduledAt)}</time>
                      {m.format.teamCount > 2 ? (
                        <Monogram name={matchName(m)} />
                      ) : (
                        <Avatar kind="team" id={m.opponent.id} name={matchName(m)} />
                      )}
                      <b className="grow">{matchName(m)}</b>
                      <Status
                        value={m.status}
                        label={
                          role && m.status === "pending"
                            ? incoming(m, team.id)
                              ? "Invite"
                              : "Sent"
                            : undefined
                        }
                      />
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              ) : (
                <Empty
                  href={role && date >= today ? market + "&date=" + localDate(date) : undefined}
                  action="Find a scrim"
                >
                  {date < today ? "Only upcoming scrims are shown." : "No scrims on this day."}
                </Empty>
              )}
              {role && (
                <>
                  <Problem text={availability.error} retry={availability.refresh} />
                  {availability.loading ? (
                    <Loading label="Loading team hours…" />
                  ) : (
                    availability.data && (
                      <Roster
                        details={details}
                        data={availability.data}
                        date={date}
                        period={period}
                        at={at}
                        inspect={(s) => {
                          inspect(s);
                          revealDetails();
                        }}
                      />
                    )
                  )}
                </>
              )}
            </section>
            <aside className="stack">
              {slot ? (
                <div id="day-inspector" className="panel stack">
                  <div className="overline">Start time · {zone(slot)}</div>
                  <h2>
                    {day(slot)} · {time(slot)}
                  </h2>
                  <div>
                    {info && (
                      <>
                        <b>{lineupLabel(info)}</b>
                        <LineupDetail lineup={info} />
                      </>
                    )}
                  </div>
                  {canBook && (
                    <button
                      className="primary"
                      onClick={() => book({ date: new Date(slot), slot })}
                      disabled={Date.parse(slot) <= Date.now()}
                    >
                      Schedule here
                    </button>
                  )}
                  <Link className="link" href={market + "&date=" + localDate(date)}>
                    Find openings <ArrowRight />
                  </Link>
                  <button className="secondary" onClick={() => inspect("")}>
                    Back to day
                  </button>
                </div>
              ) : match ? (
                <Match
                  key={match.id}
                  match={match}
                  details={details}
                  lineup={
                    availability.data
                      ? coverageFor(
                          members,
                          availability.data,
                          match.format.lineupSize,
                        )(match.scheduledAt, scrimEnd(match))
                      : undefined
                  }
                  clash={conflict(matches, match.scheduledAt, scrimEnd(match), match.id)}
                  refresh={feed.refresh}
                />
              ) : null}
              {role && requests.length > 0 && (
                <div className="queue">
                  <h3>Invites to review</h3>
                  {requests.map((m) => (
                    <button
                      className="row result"
                      key={m.id}
                      onClick={() => {
                        show(midnight(m.scheduledAt), m);
                        revealDetails();
                      }}
                    >
                      <b className="grow">{matchName(m)}</b>
                      <small>{day(m.scheduledAt)}</small>
                      <ChevronRight />
                    </button>
                  ))}
                </div>
              )}
              {!requests.length && (
                <div className="queue">
                  <h3>Coming up</h3>
                  {active
                    .filter((m) => m.scheduledAt >= plusDays(date, 1).toISOString())
                    .slice(0, 3)
                    .map((m) => (
                      <button
                        className="row result"
                        key={m.id}
                        onClick={() => show(midnight(m.scheduledAt), m)}
                      >
                        <b className="grow">{matchName(m)}</b>
                        <small>{day(m.scheduledAt)}</small>
                        <ChevronRight />
                      </button>
                    ))}
                  <button className="link" onClick={() => change("Agenda")}>
                    All scrims <ArrowRight />
                  </button>
                </div>
              )}
              {role && <Invitations />}
            </aside>
          </div>
        </>
      )}
      {editor && (
        <AvailabilityEditor
          initialPeriod={view === "Week" ? period : undefined}
          team={team}
          date={view === "Week" || view === "Best times" ? start : today}
          close={() => edit(false)}
          saved={() => {
            edit(false);
            notify("Availability saved.");
            availability.refresh();
          }}
        />
      )}
      {booking && (
        <ScrimForm
          team={team}
          initial={booking.date}
          initialMinutes={booking.minutes}
          initialSlot={booking.slot}
          matches={matches}
          close={() => book(undefined)}
          done={(d, direct, count) => {
            book(undefined);
            feed.refresh();
            show(midnight(d));
            notify(
              count > 1
                ? count + (direct ? " invites sent." : " openings posted.")
                : direct
                  ? "Invite sent."
                  : "Opening posted to Find scrims.",
            );
          }}
        />
      )}
    </>
  );
}
function range(a: Date, b: Date) {
  const label = (v: Date) => v.toLocaleDateString("en-US", { month: "short", day: "numeric" });
  return label(a) + " – " + label(b);
}
function periodSlots(date: Date, period: number) {
  return halfHours(date).filter((s) => localPeriod(s) === period);
}
function Roster({
  details,
  data,
  date,
  period,
  at,
  inspect,
}: {
  details: TeamDetails;
  data: TeamAvailability;
  date: Date;
  period: number;
  at?: string;
  inspect: (s: string) => void;
}) {
  const { time, hourLabel } = useClock();
  const slots = periodSlots(date, period);
  const counts = new Map(data.slots.map((s) => [s.startsAt, s]));
  const order = { starter: 0, sub: 1, staff: 2 };
  const roster = [...details.members].sort((a, b) => order[lineupRole(a)] - order[lineupRole(b)]);
  const starterCount = (s: string) =>
    roster.filter(
      (m) =>
        lineupRole(m) === "starter" && counts.get(s)?.availableAccountIds.includes(m.accountId),
    ).length;
  return (
    <div className="stack coverage">
      <div className="between">
        <h2>Roster availability</h2>
        <small>
          <span className="swatch" />
          Available{"\u2002"}
          <span className="swatch out" />
          Unavailable{"\u2002"}
          <span className="swatch blank" />
          No reply
        </small>
      </div>
      <div className="roster-scroll">
        <div
          className="matrix"
          style={{
            gridTemplateColumns:
              "minmax(144px,2fr) repeat(" + slots.length + ", minmax(25px,1fr))",
          }}
        >
          <span className="overline">
            {slots.length ? zoneSpan(slots[0], slots[slots.length - 1]) : zone(date)}
          </span>
          {slots.map((s, i) => {
            const d = new Date(s);
            if (i % 2) return null;
            return (
              <time
                key={s}
                dateTime={s}
                title={time(s) + " " + zone(s)}
                style={{ gridColumn: "span " + Math.min(2, slots.length - i) }}
              >
                {d.getMinutes() === 0 ? hourLabel(d.getHours()) : time(d)}
                {slots.length > 16 && <small>{zone(s)}</small>}
              </time>
            );
          })}
          {roster.map((m) => (
            <div className="member-line" key={m.accountId}>
              <span title={playerName(m)}>
                {playerName(m)}
                <small>
                  {lineupRole(m) === "staff"
                    ? m.role === "player" || m.role === "sub"
                      ? "staff"
                      : m.role
                    : lineupRole(m)}
                </small>
              </span>
              {slots.map((s) => (
                <button
                  className="cell"
                  aria-label={
                    playerName(m) +
                    " at " +
                    time(s) +
                    (counts.get(s)?.availableAccountIds.includes(m.accountId)
                      ? ", available"
                      : counts.get(s)?.unavailableAccountIds.includes(m.accountId)
                        ? ", unavailable"
                        : ", unanswered")
                  }
                  tabIndex={-1}
                  key={s}
                  onClick={() => inspect(s)}
                  title={playerName(m) + " · " + time(s)}
                  data-out={!!counts.get(s)?.unavailableAccountIds.includes(m.accountId)}
                  data-free={!!counts.get(s)?.availableAccountIds.includes(m.accountId)}
                  data-active={s === at}
                />
              ))}
            </div>
          ))}
          <small>Starters</small>
          {slots.map((s) => (
            <button
              key={s}
              aria-label={(starterCount(s) || "–") + " starters at " + time(s)}
              aria-pressed={s === at}
              onClick={() => inspect(s)}
            >
              {starterCount(s) || "–"}
            </button>
          ))}
        </div>
      </div>
      <small>Select a column to check a start time.</small>
    </div>
  );
}
function Month({
  date,
  matches,
  choose,
}: {
  date: Date;
  matches: CalendarScrim[];
  choose: (date: Date) => void;
}) {
  const { time } = useClock();
  const first = new Date(date.getFullYear(), date.getMonth(), 1);
  const length = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
  return (
    <div className="month">
      {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((s) => (
        <b className="overline" key={s}>
          {s}
        </b>
      ))}
      {Array.from({ length: first.getDay() }, (_, i) => (
        <div key={i} />
      ))}
      {Array.from({ length }, (_, i) => {
        const d = plusDays(first, i),
          list = onDay(matches, d);
        return (
          <button
            key={localDate(d)}
            data-today={localDate(d) === localDate(new Date())}
            onClick={() => choose(d)}
          >
            {i + 1}
            <em className="sr-only">{d.toLocaleDateString("en-US", { month: "long" })}</em>
            {list.map((m) => (
              <span key={m.id} className={m.status}>
                {time(m.scheduledAt)} {matchName(m)}
                <em className="sr-only"> {m.status}</em>
              </span>
            ))}
          </button>
        );
      })}
      {Array.from({ length: (7 - ((first.getDay() + length) % 7)) % 7 }, (_, i) => (
        <div key={"end" + i} />
      ))}
    </div>
  );
}

function Match({
  match: m,
  details,
  lineup,
  clash,
  refresh,
}: {
  match: CalendarScrim;
  details: TeamDetails;
  lineup?: Coverage;
  clash?: CalendarScrim;
  refresh: () => void;
}) {
  const { time, timeRange } = useClock();
  const { user, notify } = useWorkspace();
  const { team, members } = details;
  const { run, busy, error } = useAction();
  const role = members.find((p) => p.accountId === user?.id)?.role;
  const canEdit = manages(role) && !user?.demoTeamId;
  const blocked = m.opponentBusy || clash?.status === "confirmed";
  const expired = m.status === "pending" && Date.parse(m.scheduledAt) <= Date.now();
  const invite = incoming(m, team.id);
  function act(decision: "accepted" | "rejected" | "cancel") {
    const label =
      decision === "accepted" ? "Accept" : decision === "rejected" ? "Decline" : "Cancel";
    if (
      confirm(
        label +
          " scrim with " +
          m.opponent.name +
          " on " +
          day(m.scheduledAt) +
          " at " +
          time(m.scheduledAt) +
          "?",
      )
    )
      void run(
        () =>
          decision === "cancel"
            ? cancelScrim(m.id, team.id)
            : respondToScrimInvite(m.id, decision),
        () => {
          refresh();
          notify(
            decision === "accepted"
              ? "Scrim confirmed."
              : decision === "cancel"
                ? "Scrim canceled."
                : "Invite declined.",
          );
        },
      );
  }
  return (
    <div id="day-inspector" className="match panel stack">
      <div className="between">
        <div className="overline">Scrim details</div>
        <Status value={expired ? "expired" : m.status} />
      </div>
      <div>
        <h2>
          {m.format.teamCount > 2
            ? m.participants.length + " / " + m.format.teamCount + " teams"
            : "vs " + m.opponent.name}
        </h2>
        {m.format.teamCount > 2 && <p>{m.participants.map((t) => t.name).join(", ")}</p>}
        <small>{formatLabel(m.format)}</small>
        <p className="muted">
          {day(m.scheduledAt)} · {timeRange(m.scheduledAt, scrimEnd(m), true)}
        </p>
      </div>
      {lineup && (
        <div className="rule">
          <b>{lineupLabel(lineup)}</b>

          <LineupDetail lineup={lineup} />
        </div>
      )}
      {role && m.status === "pending" && (clash || m.opponentBusy) && (
        <p className="warn">
          {m.opponentBusy
            ? "Opponent already booked."
            : clash &&
              (clash.status === "confirmed" ? "Already booked" : "Pending invite") +
                " · " +
                matchName(clash) +
                " at " +
                time(clash.scheduledAt)}
        </p>
      )}
      {canEdit && invite && !expired && !m.offer && (
        <div className="actions">
          <button disabled={busy || blocked} className="primary" onClick={() => act("accepted")}>
            Accept invite
          </button>
          <button disabled={busy} className="secondary" onClick={() => act("rejected")}>
            Decline
          </button>
        </div>
      )}
      {canEdit &&
        m.hostTeamId !== team.id &&
        !m.offer &&
        (invite || m.status === "confirmed") &&
        Date.parse(m.scheduledAt) > Date.now() && (
          <OfferButton
            team={team}
            opponent={matchName(m)}
            id={m.id}
            kind="scrims"
            terms={{ start: m.scheduledAt, end: scrimEnd(m), format: m.format }}
            refresh={refresh}
            label={invite ? "Counteroffer" : "Propose change"}
          />
        )}
      {role &&
        m.offer &&
        (manages(role) ? (
          <Link
            className="link"
            href={
              "/scrims/marketplace?teamId=" +
              team.id +
              "&view=" +
              (m.offer === "sent" ? "sent" : "activity")
            }
          >
            {m.offer === "sent"
              ? "Awaiting approval · View offer →"
              : "New terms · Review offer →"}
          </Link>
        ) : (
          <small>A manager is negotiating this scrim.</small>
        ))}
      {role && !expired && !m.offer && m.status === "pending" && !invite && (
        <p className="muted">Waiting for {matchName(m)} to reply.</p>
      )}
      {role && (
        <div className="between">
          <Link className="link" href={"/messages?teamId=" + team.id + "&to=" + m.opponent.id}>
            <MessageSquare />
            Message
          </Link>
          {canEdit &&
            m.hostTeamId !== team.id &&
            m.status === "confirmed" &&
            m.format.teamCount > 2 &&
            Date.parse(m.scheduledAt) > Date.now() && (
              <button
                className="subtle"
                disabled={busy}
                onClick={() => {
                  if (confirm("Withdraw " + team.name + " from this lobby?"))
                    void run(
                      () => leaveLobby(m.id, team.id),
                      () => {
                        notify("Left lobby.");
                        refresh();
                      },
                    );
                }}
              >
                Leave lobby
              </button>
            )}
          {canEdit &&
            m.hostTeamId === team.id &&
            m.status !== "canceled" &&
            Date.parse(m.scheduledAt) > Date.now() && (
              <ManagePractice
                id={m.postId ?? m.id}
                kind={m.postId ? "posts" : "scrims"}
                series={!!m.seriesId}
                refresh={refresh}
              />
            )}
          {canEdit &&
            m.hostTeamId !== team.id &&
            m.format.teamCount === 2 &&
            !invite &&
            m.status !== "canceled" &&
            Date.parse(m.scheduledAt) > Date.now() && (
              <button className="subtle" disabled={busy} onClick={() => act("cancel")}>
                Cancel {m.status === "pending" ? "invite" : "scrim"}
              </button>
            )}
        </div>
      )}
      <Problem text={error} />
    </div>
  );
}
