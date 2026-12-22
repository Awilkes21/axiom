"use client";
import { Avatar } from "@/components/pictures";
import { useState } from "react";
import Link from "next/link";
import { ChevronRight, Star } from "lucide-react";
import { useClock } from "@/components/layout/local-clock";
import { Empty } from "@/components/ui";
import { Favorite, ProfileFacts, TeamRating } from "./competition";
import { ReliabilityStats } from "./reliability";
import { reliabilityLine } from "@/lib/reliability";
import { day } from "@/lib/schedule";
import { endTime } from "@/lib/practice";
import { comparePartners, supports, type Partner } from "@/lib/discovery";
import type { Team } from "@/types/domain";

export function inspect() {
  if (window.innerWidth <= 900)
    requestAnimationFrame(() =>
      document.getElementById("request")?.scrollIntoView({ block: "start" }),
    );
}

type Props = {
  team: Team;
  manager: boolean;
  refresh: () => void;
  invite: (partner: Partner, slot?: string) => void;
};
export function Partners({
  teams,
  query,
  favorites,
  open,
  only,
  ...props
}: Props & {
  teams: Partner[];
  query: string;
  favorites: boolean;
  open: boolean;
  only: (next: boolean) => void;
}) {
  const [id, select] = useState(0);
  const { time } = useClock();
  const list = teams
    .filter(
      (t) =>
        (!favorites || t.favorite) &&
        (!open || t.windows.length) &&
        [
          t.name,
          t.level,
          t.league,
          t.region,
          t.format.name,
          t.languages,
          t.servers,
          t.objectives,
          t.preferences,
        ]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort(comparePartners);
  const current = list.find((t) => t.id === id) ?? list[0];
  return (
    <div className="stack">
      <div className="between">
        <small>
          {list.length} {list.length === 1 ? "team" : "teams"} · Next 14 days ·{" "}
          {props.team.format.durationMinutes} min blocks
        </small>
        <label className="check">
          <input type="checkbox" checked={open} onChange={(e) => only(e.target.checked)} />
          Shared times only
        </label>
      </div>
      {!current ? (
        <Empty>
          {favorites
            ? "No favorites match. Save teams using the star on their profile."
            : "No teams match these filters."}
        </Empty>
      ) : (
        <div className="columns market">
          <div>
            <div className="directory overline">
              <span>Team</span>
              <span>Competition</span>
              <span>Next shared time</span>
            </div>
            {list.map((t) => (
              <button
                key={t.id}
                className="directory"
                aria-pressed={current.id === t.id}
                onClick={() => {
                  select(t.id);
                  inspect();
                }}
              >
                <span>
                  <b>{t.name}</b>
                  {t.favorite && <Star className="accent" fill="currentColor" />}
                  <small>
                    {[t.region, t.servers?.[0]].filter(Boolean).join(" · ") || t.format.name}
                  </small>
                  <TeamRating reviews={t.reviews} compact />
                  {t.reliability && <small>{reliabilityLine(t.reliability)}</small>}
                </span>
                <span>
                  {t.level || "—"}
                  <small>{t.league || t.format.name}</small>
                </span>
                <span>
                  {t.windows.length ? (
                    <>
                      <b>{time(t.windows[0])}</b>
                      <small>
                        {day(t.windows[0])}{" "}
                        {t.windows.length > 1 ? "· +" + (t.windows.length - 1) : ""}
                      </small>
                    </>
                  ) : (
                    <small>{t.shareWindows ? "No overlap" : "Private"}</small>
                  )}
                </span>
                <ChevronRight />
              </button>
            ))}
          </div>
          <PartnerDetail key={current.id} club={current} {...props} />
        </div>
      )}
    </div>
  );
}

function PartnerDetail({ team, club, manager, refresh, invite }: Props & { club: Partner }) {
  const { timeRange } = useClock();
  const [choice, set] = useState("");
  const slot = club.windows.find((w) => w === choice) ?? club.windows[0];
  const lobby = team.format.teamCount > 2;
  return (
    <aside className="panel stack" id="request">
      <div className="inline">
        <Avatar kind="team" id={club.id} name={club.name} />
        <h2 className="grow">{club.name}</h2>
        {manager && <Favorite team={team} other={club} refresh={refresh} />}
      </div>
      <TeamRating reviews={club.reviews} />
      <ReliabilityStats data={club.reliability} />
      <ProfileFacts club={club} />
      {club.history > 0 && (
        <small>
          {club.history} previous {club.history === 1 ? "booking" : "bookings"} together{" "}
          {manager && (
            <Link className="link" href={"/teams/" + team.id + "/insights?opponent=" + club.id}>
              View encounters
            </Link>
          )}
        </small>
      )}
      <div className="rule stack">
        <div>
          <h3>Shared times</h3>
          <small>
            {team.format.name} · {team.format.lineupSize} per side · {team.format.durationMinutes}{" "}
            min
          </small>
        </div>
        {slot ? (
          <label>
            Both lineups available
            <select value={slot} onChange={(e) => set(e.target.value)}>
              {club.windows.map((s) => (
                <option key={s} value={s}>
                  {day(s)} · {timeRange(s, endTime(s, team.format.durationMinutes), true)}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <small>
            {club.shareWindows
              ? "No shared blocks with both lineups available in the next 14 days."
              : "This team keeps availability private."}
          </small>
        )}
        {!supports(club, team.format) && (
          <small className="warn">Check format with this team before scheduling.</small>
        )}
        {manager && (
          <button className="primary" onClick={() => invite(club, slot)}>
            {lobby
              ? "Post lobby opening"
              : slot
                ? "Invite for this time"
                : "Choose time & invite"}
          </button>
        )}
      </div>
      <div className="between">
        <Link className="link" href={"/teams/" + club.id}>
          Full profile
        </Link>
        <Link className="link" href={"/messages?teamId=" + team.id + "&to=" + club.id}>
          Message team
        </Link>
      </div>
    </aside>
  );
}
