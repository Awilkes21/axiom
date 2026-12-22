"use client";
import Link from "next/link";
import { useState } from "react";
import { useWorkspace } from "@/components/layout/page-shell";
import { Avatar } from "@/components/pictures";
import { useRequest } from "@/hooks/use-request";
import { Problem } from "@/components/ui";
import { opening, type Listing, type Mine } from "@/lib/api/recruitment";
import { day } from "@/lib/schedule";
import type { Team } from "@/types/domain";
import { Apply, Invite, Editor } from "./forms";

export function teamChoices(teams: Team[], data?: Mine) {
  return teams.filter((t) => data?.managed.some((m) => m.id === t.id));
}
export function Details({
  listing: item,
  teams,
  refresh,
  own,
  compact = false,
}: {
  listing: Listing;
  teams: Team[];
  refresh: (removed?: boolean) => void;
  own?: Mine;
  compact?: boolean;
}) {
  const { games, user, notify } = useWorkspace();
  const [action, show] = useState("");
  const team = teams.find((t) => t.id === item.teamId);
  const choices = teams.filter(
    (t) => t.titleId === item.titleId && item.invitable?.includes(t.id),
  );
  const self = item.accountId === user?.id;
  const manage = team || self;
  const dialogs = {
    close: () => show(""),
    done: (message: string, removed?: boolean) => {
      show("");
      notify(message);
      refresh(removed);
    },
  };
  const title = games.find((g) => g.id === item.titleId)?.name;
  const href = item.teamId ? "/teams/" + item.teamId : "/players/" + item.accountId;
  return (
    <section className="stack listing-details">
      <div className="between">
        <div className="overline">
          {item.accountId
            ? item.looking
              ? "Looking for a team"
              : "Player profile"
            : "Recruiting"}
        </div>
        <small>Updated {day(item.updatedAt)}</small>
      </div>
      {!compact ? (
        <Link href={href} className="inline">
          <Avatar
            kind={item.teamId ? "team" : "player"}
            id={item.teamId ?? item.accountId!}
            name={item.name}
            size={48}
          />
          <div className="grow">
            <h2>{item.name}</h2>
            <small>{title}</small>
          </div>
        </Link>
      ) : (
        <h2>{title}</h2>
      )}
      <dl>
        <dt>{item.teamId ? "Needed" : "Plays"}</dt>
        <dd>{item.roles}</dd>
        <dt>Region</dt>
        <dd>{item.region}</dd>
        {item.level && (
          <>
            <dt>Level</dt>
            <dd>{item.level}</dd>
          </>
        )}
        {item.schedule && (
          <>
            <dt>Practice</dt>
            <dd>{item.schedule}</dd>
          </>
        )}
      </dl>
      <div>
        <h3>{item.teamId ? "Expectations and tryouts" : "Competitive experience"}</h3>
        <p className="listing-copy">{item.description}</p>
      </div>
      <div className="inline">
        {manage ? (
          <button className="secondary" onClick={() => show("edit")}>
            {team ? "Edit opening" : "Edit profile"}
          </button>
        ) : item.teamId ? (
          item.application ? (
            item.application === "member" ? (
              <small>On this roster</small>
            ) : (
              <Link
                className="link"
                href={
                  item.application === "invited" ? "/teams" : "/teams?view=applications&inbox=0"
                }
              >
                {item.application === "invited"
                  ? "View invitations"
                  : item.application === "pending"
                    ? "Application sent"
                    : "Application " + item.application}
              </Link>
            )
          ) : (
            <button className="primary" onClick={() => show("apply")}>
              Apply to team
            </button>
          )
        ) : (
          item.looking &&
          choices.length > 0 && (
            <button className="primary" onClick={() => show("invite")}>
              Invite to team
            </button>
          )
        )}
        {team && (
          <Link className="link" href={"/teams?view=applications&inbox=" + team.id}>
            Review applications
          </Link>
        )}
        {!compact && (
          <Link className="link" href={href}>
            {item.teamId ? "View team" : "Full profile"}
          </Link>
        )}
      </div>
      {action === "apply" && <Apply listing={item} {...dialogs} />}
      {action === "invite" && item.accountId && (
        <Invite
          player={{ name: item.name, accountId: item.accountId }}
          teams={choices}
          {...dialogs}
        />
      )}
      {action === "edit" && (
        <Editor
          team={team}
          profiles={own?.listings.filter((p) => p.accountId)}
          initial={item}
          {...dialogs}
        />
      )}
    </section>
  );
}

export function TeamOpening({ team, manager }: { team: Team; manager: boolean }) {
  const { notify } = useWorkspace();
  const [edit, open] = useState(false);
  const result = useRequest(team.visibility === "public" ? "open" + team.id : null, () =>
    opening(team.id),
  );
  if (team.visibility !== "public") return null;
  if (result.error) return <Problem text={result.error} retry={result.refresh} />;
  if (result.data?.listing)
    return (
      <div className="panel team-opening">
        <Details
          compact
          listing={result.data.listing}
          teams={manager ? [team] : []}
          refresh={result.refresh}
        />
      </div>
    );
  if (!manager || !result.data) return null;
  return (
    <div className="between team-opening rule">
      <h3>Recruitment</h3>
      <button className="link" onClick={() => open(true)}>
        Post opening
      </button>
      {edit && (
        <Editor
          team={team}
          close={() => open(false)}
          done={(message) => {
            open(false);
            notify(message);
            result.refresh();
          }}
        />
      )}
    </div>
  );
}
