"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, ChevronRight, Plus, Search, Pencil, MessageSquare } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { Loading, Problem, Empty, Title, Status, Pager, Modal, Monogram } from "@/components/ui";
import { TeamSearch } from "@/components/team-search";
import { useAction, useRequest } from "@/hooks/use-request";
import { useRealtimeEvents } from "@/hooks/use-realtime-events";
import {
  getTeamDetails,
  getUpcomingScrims,
  cancelScrim,
  respondToScrimInvite,
} from "@/lib/api/endpoints";
import {
  localDate,
  midnight,
  day,
  time,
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
import { AvailabilityEditor, readWeek } from "./availability-calendar";
import { ScrimForm } from "./scrim-form";
import { Invitations } from "@/components/invitations";

export function Planner({ calendar = false }: { calendar?: boolean }) {
  const { team, game } = useWorkspace();
  const params = useSearchParams(),
    router = useRouter();
  const [find, search] = useState(false);
  const id = Number(params.get("teamId")) || team?.id;
  const details = useRequest(id ? String(id) : null, () => getTeamDetails(id!));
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
          <Empty href={game ? "/games/" + game.slug : "/"} action="Create a team">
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
            key={id + ":" + (params.get("date") ?? "")}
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
  const { games, user, notify } = useWorkspace();
  const game = games.find((g) => g.id === team.titleId);
  const role = members.find((m) => m.accountId === user?.id)?.role;
  const params = useSearchParams();
  const initial = params.get("date");
  const today = midnight();
  const [start, move] = useState(() =>
    initial && /^\d{4}-\d\d-\d\d$/.test(initial) && Number.isFinite(Date.parse(initial))
      ? midnight(initial + "T00:00")
      : today,
  );
  const [index, pick] = useState(0),
    [focus, select] = useState(0);
  const [view, change] = useState(calendar && !initial ? "Month" : "Week");
  const [editor, edit] = useState(false),
    [booking, book] = useState<Date>();
  const [period, shift] = useState(2);
  const [slot, inspect] = useState("");
  const feed = useRequest(String(team.id), () => getUpcomingScrims(team.id));
  const availability = useRequest(role && view === "Week" ? team.id + localDate(start) : null, () =>
    readWeek(team.id, start),
  );
  const matches = feed.data?.scrims ?? [];
  const active = matches.filter((m) => m.status !== "canceled");
  const requests = active.filter((m) => incoming(m, team.id));
  const date = plusDays(start, index);
  const list = onDay(matches, date);
  const match =
    list.find((m) => m.id === focus) ?? list.find((m) => m.status !== "canceled") ?? list[0];
  const at = slot || (match?.status !== "canceled" ? match?.scheduledAt : undefined);
  const info = availability.data?.slots.find((s) => s.startsAt === at);
  const days = weekOf(start);
  const canBook = manages(role);
  const market = "/scrims/marketplace?teamId=" + team.id;
  useRealtimeEvents((event) => {
    if (event.type.startsWith("scrim:")) feed.refresh();
  });
  function show(d: Date, m?: CalendarScrim) {
    move(d);
    pick(0);
    select(m?.id ?? 0);
    change("Week");
    inspect("");
    const hour = new Date(m?.scheduledAt ?? onDay(active, d)[0]?.scheduledAt ?? "").getHours();
    shift(Number.isFinite(hour) ? Math.floor(hour / 8) : 2);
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
      {["Week", "Month", "Agenda"].map((v) => (
        <button key={v} aria-pressed={view === v} onClick={() => change(v)}>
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
        {role && (
          <button className="secondary" onClick={() => edit(true)}>
            <Pencil />
            My availability
          </button>
        )}
        {canBook && (
          <button
            className="primary"
            onClick={() => book(view === "Week" && date >= today ? date : today)}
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
            <Pager label={view.toLowerCase()} move={page} />
          </div>
        )}
      </div>
      <Problem text={feed.error} retry={feed.refresh} />
      {feed.error ? null : feed.loading ? (
        <Loading />
      ) : view === "Agenda" ? (
        <div className="stack">
          <span className="muted">Upcoming scrims · {zone()}</span>
          <div className="rows agenda">
            {matches.map((m) => (
              <button
                key={m.id}
                className="row result"
                onClick={() => show(midnight(m.scheduledAt), m)}
              >
                <span>{day(m.scheduledAt)}</span>
                <time>{time(m.scheduledAt)}</time>
                <b className="grow">{m.opponent.name}</b>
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
                    const first = fixtures[0];
                    if (first) shift(Math.floor(new Date(first.scheduledAt).getHours() / 8));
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
                          availability.data?.slots.find((slot) => slot.startsAt === s)
                            ?.availableCount ?? 0;
                        return (
                          <i
                            key={s}
                            title={time(s) + " · " + count + " available"}
                            style={{ height: Math.max(6, (count * 100) / members.length) + "%" }}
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
              {role
                ? "Roster coverage · " + period * 8 + ":00 – " + (period + 1) * 8 + ":00"
                : "Upcoming scrims"}{" "}
              · {zone()}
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
                        shift(Math.floor(new Date(m.scheduledAt).getHours() / 8));
                        revealDetails();
                      }}
                    >
                      <time>{time(m.scheduledAt)}</time>
                      <Monogram name={m.opponent.name} />
                      <b className="grow">{m.opponent.name}</b>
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
                  <div className="overline">Start time · {zone()}</div>
                  <h2>
                    {day(slot)} · {time(slot)}
                  </h2>
                  <div>
                    <b>
                      {info?.availableCount ?? 0} of {members.length} available
                    </b>
                    <p className="muted">
                      {members
                        .filter((m) => info?.availableAccountIds.includes(m.accountId))
                        .map(playerName)
                        .join(", ")}
                    </p>
                  </div>
                  {canBook && (
                    <button
                      className="primary"
                      onClick={() => book(new Date(slot))}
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
                  availability={availability.data}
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
                      <b className="grow">{m.opponent.name}</b>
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
                        <b className="grow">{m.opponent.name}</b>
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
          team={team}
          date={view === "Week" ? start : today}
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
          initial={booking}
          initialSlot={booking.toISOString() === slot ? slot : undefined}
          matches={matches}
          close={() => book(undefined)}
          done={(d, direct) => {
            book(undefined);
            feed.refresh();
            show(midnight(d));
            notify(direct ? "Invite sent." : "Opening posted to Find scrims.");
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
  return halfHours(date).filter((s) => Math.floor(new Date(s).getHours() / 8) === period);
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
  const slots = periodSlots(date, period);
  const counts = new Map(data.slots.map((s) => [s.startsAt, s]));
  return (
    <div className="stack coverage">
      <div className="between">
        <h2>Roster availability</h2>
        <small>
          <span className="swatch" />
          Available
        </small>
      </div>
      <div className="roster-scroll">
        <div
          className="matrix"
          style={{
            gridTemplateColumns:
              "minmax(90px,1.8fr) repeat(" + slots.length + ", minmax(25px,1fr))",
          }}
        >
          <span className="overline">{zone()}</span>
          {slots.map((s) => (
            <time key={s}>{new Date(s).getMinutes() < 30 ? time(s).slice(0, 2) : ""}</time>
          ))}
          {details.members.map((m) => (
            <div className="member-line" key={m.accountId}>
              <span title={playerName(m)}>{playerName(m)}</span>
              {slots.map((s) => (
                <button
                  className="cell"
                  aria-label={
                    playerName(m) +
                    " at " +
                    time(s) +
                    (counts.get(s)?.availableAccountIds.includes(m.accountId)
                      ? ", available"
                      : ", unmarked")
                  }
                  tabIndex={-1}
                  key={s}
                  onClick={() => inspect(s)}
                  title={playerName(m) + " · " + time(s)}
                  data-free={!!counts.get(s)?.availableAccountIds.includes(m.accountId)}
                  data-active={s === at}
                />
              ))}
            </div>
          ))}
          <small>Available</small>
          {slots.map((s) => (
            <button
              key={s}
              aria-label={(counts.get(s)?.availableCount || "–") + " available at " + time(s)}
              aria-pressed={s === at}
              onClick={() => inspect(s)}
            >
              {counts.get(s)?.availableCount || "–"}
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
                {time(m.scheduledAt)} {m.opponent.name}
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
  availability,
  refresh,
}: {
  match: CalendarScrim;
  details: TeamDetails;
  availability?: TeamAvailability | null;
  refresh: () => void;
}) {
  const { user, notify } = useWorkspace();
  const { team, members } = details;
  const { run, busy, error } = useAction();
  const role = members.find((p) => p.accountId === user?.id)?.role;
  const slot = availability?.slots.find((s) => s.startsAt === m.scheduledAt);
  const missing = members.filter((p) => !slot?.availableAccountIds.includes(p.accountId));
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
        () => (decision === "cancel" ? cancelScrim(m.id) : respondToScrimInvite(m.id, decision)),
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
        <Status value={m.status} />
      </div>
      <div>
        <h2>vs {m.opponent.name}</h2>
        <p className="muted">
          {day(m.scheduledAt)} · {time(m.scheduledAt)} {zone(m.scheduledAt)}
        </p>
      </div>
      {availability && (
        <div className="rule">
          <b>
            {slot?.availableCount ?? 0} of {members.length} available
          </b>
          {!!missing.length && (
            <p className="muted">Unmarked · {missing.map(playerName).join(", ")}</p>
          )}
        </div>
      )}
      {role && invite && (
        <div className="actions">
          <button disabled={busy} className="primary" onClick={() => act("accepted")}>
            Accept invite
          </button>
          <button disabled={busy} className="secondary" onClick={() => act("rejected")}>
            Decline
          </button>
        </div>
      )}
      {role && m.status === "pending" && !invite && (
        <p className="muted">Waiting for {m.opponent.name} to reply.</p>
      )}
      {role && (
        <div className="between">
          <Link className="link" href={"/messages?teamId=" + team.id + "&to=" + m.opponent.id}>
            <MessageSquare />
            Message
          </Link>
          {manages(role) && !invite && m.status !== "canceled" && (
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
