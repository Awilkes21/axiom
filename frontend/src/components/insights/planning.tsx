"use client";
import Link from "next/link";
import { useState } from "react";
import { useClock } from "@/components/layout/local-clock";
import { useWorkspace } from "@/components/layout/page-shell";
import { ScrimForm } from "@/components/calendar/scrim-form";
import { Problem, Loading } from "@/components/ui";
import { day, localDate, midnight, plusDays } from "@/lib/schedule";
import { endTime } from "@/lib/practice";
import {
  comparePartners,
  reliable,
  supports,
  type Partner,
  type Discovery,
} from "@/lib/discovery";
import type { Session } from "@/lib/insights";
import type { CalendarScrim, Team } from "@/types/domain";

type Plan = { slot: string; partner?: Partner };
export function Planning({
  team,
  manager,
  data,
  matches,
  refresh,
  error,
  history,
}: {
  team: Team;
  manager: boolean;
  data?: Discovery | null;
  matches?: CalendarScrim[];
  refresh: () => void;
  error?: string;
  history: Session[];
}) {
  const { timeRange } = useClock();
  const { notify } = useWorkspace();
  const [edit, open] = useState<Plan>();
  const [showMore, expand] = useState(false);
  if (error) return <Problem text={error} retry={refresh} />;
  if (!data || !matches) return <Loading label="Checking lineups…" />;
  const duration = team.format.durationMinutes;
  const dates = Array.from({ length: 14 }, (_, i) => plusDays(midnight(), i));
  const booked = new Set(
    dates
      .filter((d) =>
        matches.some(
          (m) =>
            m.status === "confirmed" &&
            Date.parse(m.scheduledAt) < +plusDays(d, 1) &&
            Date.parse(m.endsAt) > +d,
        ),
      )
      .map(localDate),
  );
  const days = new Set(dates.map(localDate));
  const slots = data.openWindows.filter(
    (slot) =>
      days.has(localDate(slot)) && !booked.has(localDate(slot)) && Date.parse(slot) > Date.now(),
  );
  const valid = new Set(slots);
  const pairs = data.teams
    .filter((t) => t.history && supports(t, team.format) && t.windows.some((w) => valid.has(w)))
    .sort(comparePartners);
  const byDay = new Map<string, Plan>();
  for (const partner of pairs) {
    for (const slot of partner.windows) {
      const date = localDate(slot);
      if (valid.has(slot) && !byDay.has(date)) byDay.set(date, { slot, partner });
    }
  }
  for (const slot of slots) if (!byDay.has(localDate(slot))) byDay.set(localDate(slot), { slot });
  const plans = Array.from(byDay.values()).sort(
    (a, b) =>
      Number(!!b.partner) - Number(!!a.partner) || Date.parse(a.slot) - Date.parse(b.slot),
  );
  const lobby = team.format.teamCount > 2;
  return (
    <aside className="panel plan-panel">
      <div className="between">
        <h2>Next 14 days</h2>
        <Link className="link" href={"/dashboard?teamId=" + team.id}>
          Schedule
        </Link>
      </div>
      <div className="day-strip">
        {dates.map((d) => {
          const date = localDate(d);
          const status = booked.has(date)
            ? "Booked"
            : byDay.has(date)
              ? "Available"
              : "No open block";
          return (
            <span
              key={date}
              data-state={status}
              title={day(d) + " · " + status}
              aria-label={day(d) + " · " + status}
            >
              {d.getDate()}
            </span>
          );
        })}
      </div>
      <div className="plan-key">
        <span>
          {booked.size} booked {booked.size === 1 ? "day" : "days"}
        </span>
        <span>
          {plans.length} {plans.length === 1 ? "day" : "days"} with openings
        </span>
      </div>
      <div className="rule">
        <h3>Open practice windows</h3>
        <small>
          Lineup available for {duration} minutes including subs, on days without a booking.
        </small>
      </div>
      {!plans.length && (
        <p className="muted">
          No open blocks with enough available players. Check availability on the schedule.
        </p>
      )}
      {plans.slice(0, showMore ? 14 : 3).map(({ slot, partner }) => {
        const previous =
          partner &&
          history.filter(
            (r) =>
              r.log &&
              !["notes", "missed"].includes(r.log.outcome) &&
              r.opponents.some((o) => o.id === partner.id),
          ).length;
        return (
          <div className="plan-slot" key={slot}>
            <div className="between">
              <b>{day(slot)}</b>
              <span className="mono">{timeRange(slot, endTime(slot, duration))}</span>
            </div>
            {partner ? (
              <>
                <p>{partner.name} · Both lineups available</p>
                <small>
                  {previous
                    ? previous + " played in this range"
                    : partner.history +
                      " prior " +
                      (partner.history === 1 ? "booking" : "bookings")}
                  {reliable(partner) ? " · Strong reviews" : ""}
                </small>
              </>
            ) : (
              <small>No returning opponent sharing this time.</small>
            )}
            {manager && (
              <button className="link" onClick={() => open({ slot, partner })}>
                {partner && !lobby
                  ? "Invite " + partner.name
                  : lobby
                    ? "Post lobby opening"
                    : "Post opening"}{" "}
                →
              </button>
            )}
          </div>
        );
      })}
      {plans.length > 3 && (
        <button className="subtle" onClick={() => expand(!showMore)}>
          {showMore ? "Show fewer" : "All " + plans.length + " available days"}
        </button>
      )}
      {edit && (
        <ScrimForm
          team={team}
          initial={new Date(edit.slot)}
          initialSlot={edit.slot}
          matches={matches}
          opponent={lobby ? undefined : edit.partner}
          close={() => open(undefined)}
          done={(_, direct) => {
            open(undefined);
            refresh();
            notify(direct ? "Invitation sent." : "Opening posted.");
          }}
        />
      )}
    </aside>
  );
}
