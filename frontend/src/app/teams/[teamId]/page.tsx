"use client";
import { TeamOpening } from "@/components/recruitment/listing";
import "@/components/recruitment/recruitment.css";
import { PictureEditor } from "@/components/picture-editor";
import { Avatar } from "@/components/pictures";
import { useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { ArrowUpRight, UserPlus, Pencil, Settings2 } from "lucide-react";
import { DiscordSettings } from "@/components/discord-settings";
import { Competition } from "@/components/competition";
import { useWorkspace } from "@/components/layout/page-shell";
import { Visibility, FormatFields, type FormatChoice } from "@/components/teams";
import { AvailabilityEditor } from "@/components/calendar/availability-calendar";
import { ScrimForm } from "@/components/calendar/scrim-form";
import { useRequest, useAction } from "@/hooks/use-request";
import { matchName } from "@/lib/practice";
import { useClock } from "@/components/layout/local-clock";
import { day, manages, playerName, midnight, localDate } from "@/lib/schedule";
import {
  getTeamDetails,
  getUpcomingScrims,
  searchAccounts,
  createTeamInvitation,
  updateTeam,
  updateTeamMemberRole,
  leaveTeam,
  removeTeamMember,
} from "@/lib/api/endpoints";
import { Title, Modal, Problem, Loading, Empty, Status } from "@/components/ui";
import type { AccountSearchResult, TeamDetails, TeamMember, Team } from "@/types/domain";

export default function TeamPage() {
  const id = Number(useParams().teamId);
  const result = useRequest(String(id), () => getTeamDetails(id));
  return result.data ? (
    <Club key={id} details={result.data} reload={result.refresh} />
  ) : result.loading ? (
    <Loading />
  ) : (
    <>
      <Problem text={result.error} retry={result.refresh} />
      <Link className="link" href="/teams">
        Back to teams
      </Link>
    </>
  );
}
function Club({ details, reload }: { details: TeamDetails; reload: () => void }) {
  const { time } = useClock();
  const { team, members } = details;
  const { user, team: active, games, refresh, notify } = useWorkspace();
  const me = members.find((m) => m.accountId === user?.id);
  const manager = manages(me?.role),
    admin = me?.role === "admin";
  const [modal, open] = useState("");
  const [person, edit] = useState<TeamMember>();
  const { run, busy, error } = useAction();
  const router = useRouter();
  const upcoming = useRequest(me ? "matches:" + team.id : null, () => getUpcomingScrims(team.id));
  const activeDetails = useRequest(!me && active ? "team" + active.id : null, () =>
    getTeamDetails(active!.id),
  );
  const canInvite =
    active &&
    active.format.teamCount === 2 &&
    active.titleId === team.titleId &&
    manages(activeDetails.data?.members.find((m) => m.accountId === user?.id)?.role);
  const ownSchedule = useRequest(canInvite && active ? "mine:" + active.id : null, () =>
    getUpcomingScrims(active!.id),
  );
  function close() {
    open("");
    edit(undefined);
  }
  function done(text: string) {
    close();
    notify(text);
    reload();
    refresh();
  }
  return (
    <>
      <Title
        title={
          <span className="inline">
            <Avatar kind="team" id={team.id} name={team.name} size={44} fallback={null} />
            {team.name}
          </span>
        }
        hint={
          <>
            <Link href="/teams">Teams</Link> / {games.find((g) => g.id === team.titleId)?.name} /{" "}
            {team.format.name} · {team.format.lineupSize} per team · {team.visibility}
          </>
        }
      >
        {manager && (
          <button
            className="icon"
            title="Team settings"
            aria-label="Team settings"
            onClick={() => open("settings")}
          >
            <Settings2 />
          </button>
        )}
        {(manager || me?.role === "coach") && (
          <Link className="secondary" href={"/teams/" + team.id + "/insights"}>
            Insights
          </Link>
        )}
        {me && (
          <button className="secondary" onClick={() => open("availability")}>
            My availability
          </button>
        )}
        {!me && active && (
          <Link href={"/messages?teamId=" + active.id + "&to=" + team.id} className="secondary">
            Message team
          </Link>
        )}
        {canInvite && (
          <button className="secondary" onClick={() => open("invite")}>
            Invite to scrim
          </button>
        )}
        {me && (
          <Link href={"/dashboard?teamId=" + team.id} className="primary">
            Schedule <ArrowUpRight />
          </Link>
        )}
      </Title>
      <Competition team={team} manager={manager} />
      <TeamOpening team={team} manager={manager} />
      <div className={me ? "columns" : undefined}>
        <section className="stack">
          <div className="between">
            <h2>Roster · {members.length}</h2>
            {manager && (
              <button className="secondary" onClick={() => open("member")}>
                <UserPlus />
                Invite member
              </button>
            )}
          </div>
          <div className="rows">
            {members.map((p) => (
              <div className="row" key={p.accountId}>
                <Avatar kind="player" id={p.accountId} name={playerName(p)} />
                <div className="grow">
                  {p.hasProfile ? (
                    <Link className="link" href={"/players/" + p.accountId}>
                      {playerName(p)}
                    </Link>
                  ) : (
                    <b>{playerName(p)}</b>
                  )}
                  {me === p && <small> · You</small>}
                </div>
                <span className="role">
                  {p.role}
                  {p.lineupRole && <small> · {p.lineupRole}</small>}
                </span>
                {manager && (admin || !manages(p.role)) && (
                  <button
                    className="icon"
                    aria-label={"Edit " + playerName(p)}
                    onClick={() => edit(p)}
                  >
                    <Pencil />
                  </button>
                )}
              </div>
            ))}
          </div>
          {me && (
            <div>
              <button
                className="subtle"
                disabled={busy}
                onClick={() => {
                  if (confirm("Leave " + team.name + "? You’ll need a new invitation to return."))
                    void run(
                      () => leaveTeam(team.id),
                      () => {
                        refresh();
                        router.replace("/teams");
                        notify("You left " + team.name + ".");
                      },
                    );
                }}
              >
                Leave team
              </button>
            </div>
          )}
          <Problem text={error} />
        </section>
        {me && (
          <aside className="panel stack">
            <h3>Upcoming scrims</h3>
            <Problem text={upcoming.error} retry={upcoming.refresh} />
            {upcoming.loading ? (
              <Loading />
            ) : upcoming.data?.scrims.some((m) => m.status !== "canceled") ? (
              upcoming.data.scrims
                .filter((m) => m.status !== "canceled")
                .slice(0, 5)
                .map((m) => (
                  <Link
                    className="between rule"
                    href={"/dashboard?teamId=" + team.id + "&date=" + localDate(m.scheduledAt)}
                    key={m.id}
                  >
                    <div>
                      <b>{matchName(m)}</b>
                      <p className="muted">
                        {day(m.scheduledAt)} · {time(m.scheduledAt)}
                      </p>
                    </div>
                    <Status value={m.status} />
                  </Link>
                ))
            ) : (
              <Empty>No upcoming scrims.</Empty>
            )}
          </aside>
        )}
      </div>
      {modal === "availability" && (
        <AvailabilityEditor
          team={team}
          date={midnight()}
          close={close}
          saved={() => done("Availability saved.")}
        />
      )}
      {modal === "settings" && <Settings team={team} close={close} done={done} />}
      {modal === "invite" && active && (
        <ScrimForm
          initial={midnight()}
          team={active}
          opponent={team}
          matches={ownSchedule.data?.scrims ?? []}
          close={close}
          done={(_date, _direct, count) =>
            done(count > 1 ? count + " invites sent." : "Scrim invite sent.")
          }
        />
      )}
      {(person || modal === "member") && (
        <Member details={details} person={person} admin={admin} close={close} done={done} />
      )}
    </>
  );
}
type EditorProps = { close: () => void; done: (text: string) => void };
function Settings({ team, close, done }: { team: Team } & EditorProps) {
  const [discord, showDiscord] = useState(false);
  const { games } = useWorkspace();
  const [practice, configure] = useState<FormatChoice>({
    formatId: team.formatId,
    lineupSize: team.lineupSize,
  });
  const [name, edit] = useState(team.name),
    [visibility, set] = useState(team.visibility);
  const { busy, run, error } = useAction();
  return (
    <Modal title="Team settings" close={close}>
      <div className="stack">
        <div className="tabs">
          <button aria-pressed={!discord} onClick={() => showDiscord(false)}>
            General
          </button>
          <button aria-pressed={discord} disabled={busy} onClick={() => showDiscord(true)}>
            Discord
          </button>
        </div>
        {discord ? (
          <DiscordSettings teamId={team.id} />
        ) : (
          <form
            className="stack"
            onSubmit={(e) => {
              e.preventDefault();
              void run(
                () => updateTeam(team.id, { name: name.trim(), visibility, ...practice }),
                () => done("Team updated."),
              );
            }}
          >
            <PictureEditor kind="team" id={team.id} name={team.name} />
            <label>
              Team name
              <input
                maxLength={100}
                value={name}
                onChange={(e) => edit(e.target.value)}
                required
              />
            </label>
            <FormatFields
              game={games.find((g) => g.id === team.titleId)}
              value={practice}
              change={configure}
            />
            <Visibility value={visibility} change={set} />
            {visibility === "private" && team.visibility === "public" && (
              <small>
                Making this team private closes its recruitment opening and pending applications.
              </small>
            )}
            <Problem text={error} />
            <button className="primary" disabled={busy || !name.trim()}>
              Save changes
            </button>
          </form>
        )}
      </div>
    </Modal>
  );
}
function Member({
  details,
  person,
  admin,
  close,
  done,
}: { details: TeamDetails; person?: TeamMember; admin: boolean } & EditorProps) {
  const { team, members } = details,
    { user } = useWorkspace();
  const [lineup, setLineup] = useState(person?.lineupRole ?? "");
  const [role, assign] = useState<TeamMember["role"]>(person?.role ?? "player");
  const [q, search] = useState(""),
    [selected, pick] = useState<AccountSearchResult>();
  const results = useRequest(
    q.trim().length >= 2 && !selected ? q : null,
    () => searchAccounts(q.trim()),
    240,
  );
  const options = results.data?.accounts.filter(
    (a) => !members.some((m) => m.accountId === a.id),
  );
  const { busy, run, error } = useAction();
  return (
    <Modal title={person ? "Edit member" : "Invite member"} close={close}>
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          if (person)
            void run(
              () =>
                updateTeamMemberRole(
                  team.id,
                  person.accountId,
                  role,
                  (lineup || null) as TeamMember["lineupRole"],
                ),
              () => done("Role updated."),
            );
          else if (selected)
            void run(
              () => createTeamInvitation(team.id, selected.id, role),
              () => done("Invitation sent."),
            );
        }}
      >
        {person ? (
          <h3>{playerName(person)}</h3>
        ) : selected ? (
          <div className="between">
            <b>
              {selected.displayName || "Player"} #{selected.id}
            </b>
            <button className="link" type="button" onClick={() => pick(undefined)}>
              Change
            </button>
          </div>
        ) : (
          <div>
            <label>
              Player name or full email
              <input
                type="search"
                value={q}
                placeholder="Enter at least two characters"
                onChange={(e) => search(e.target.value)}
              />
            </label>
            {results.loading && <small>Searching…</small>}
            {options?.map((a) => (
              <button className="result" key={a.id} type="button" onClick={() => pick(a)}>
                <b>{a.displayName || "Player"}</b>
                <small>#{a.id}</small>
              </button>
            ))}
            {options?.length === 0 && <small>No new members found.</small>}
          </div>
        )}
        <label>
          Role
          <select value={role} onChange={(e) => assign(e.target.value as TeamMember["role"])}>
            {["player", "sub", "coach", ...(admin ? ["manager", "admin"] : [])].map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        {person && (
          <label>
            Practice lineup
            <select value={lineup} onChange={(e) => setLineup(e.target.value)}>
              <option value="">
                Follow role ·{" "}
                {role === "player" ? "Starter" : role === "sub" ? "Substitute" : "Staff"}
              </option>
              <option value="starter">Starter</option>
              <option value="sub">Substitute</option>
              <option value="staff">Staff</option>
            </select>
            <small>Changes availability counts without changing permissions.</small>
          </label>
        )}
        <Problem text={error || results.error} />
        <div className="between">
          <button
            disabled={
              busy ||
              (person ? role === person.role && lineup === (person.lineupRole ?? "") : !selected)
            }
            className="primary"
          >
            {person ? "Update role" : "Send invite"}
          </button>
          {person && person.accountId !== user?.id && (
            <button
              className="danger"
              disabled={busy}
              type="button"
              onClick={() => {
                if (confirm("Remove " + playerName(person) + " from " + team.name + "?"))
                  void run(
                    () => removeTeamMember(team.id, person.accountId),
                    () => done("Member removed."),
                  );
              }}
            >
              Remove member
            </button>
          )}
        </div>
      </form>
    </Modal>
  );
}
