"use client";
import Link from "next/link";
import { useState } from "react";
import { useWorkspace } from "@/components/layout/page-shell";
import { useClock } from "@/components/layout/local-clock";
import { useRequest, useAction } from "@/hooks/use-request";
import { Empty, Loading, Problem } from "@/components/ui";
import { Avatar } from "@/components/pictures";
import { applications, decide, type Application, type Mine } from "@/lib/api/recruitment";
import { day } from "@/lib/schedule";
import { teamChoices } from "./listing";
import { Invite } from "./forms";

export function Pages({
  page,
  move,
  more,
}: {
  page: number;
  move: (n: number) => void;
  more?: boolean;
}) {
  if (!page && !more) return null;
  return (
    <div className="between">
      <button className="secondary" disabled={!page} onClick={() => move(page - 1)}>
        Previous
      </button>
      <small>Page {page + 1}</small>
      <button className="secondary" disabled={!more} onClick={() => move(page + 1)}>
        Next
      </button>
    </div>
  );
}
export function Applications({
  data,
  inbox,
  refresh,
}: {
  data: Mine;
  inbox: number;
  refresh: () => void;
}) {
  const { teams, games, notify } = useWorkspace();
  const { time } = useClock();
  const managed = teamChoices(teams, data);
  const [selected, choose] = useState(inbox);
  const team = managed.find((t) => t.id === selected);
  const id = team?.id ?? 0;
  const [page, move] = useState(0);
  const result = useRequest(id + ":" + page, () => applications(id, page));
  const [invite, open] = useState<Application>();
  const { error, busy, run } = useAction();
  function done(s: string) {
    open(undefined);
    notify(s);
    result.refresh();
    refresh();
  }
  return (
    <div className="stack">
      <div className="between">
        <label className="inline">
          Show
          <select
            className="inbox-select"
            value={id}
            onChange={(e) => {
              choose(+e.target.value);
              move(0);
            }}
          >
            <option value={0}>My applications</option>
            {managed.map((t) => {
              const n = data.managed.find((m) => m.id === t.id)?.pending;
              return (
                <option key={t.id} value={t.id}>
                  {t.name} · {games.find((g) => g.id === t.titleId)?.name}
                  {n ? " (" + n + ")" : ""}
                </option>
              );
            })}
          </select>
        </label>
        {team ? (
          <Link className="link" href={"/teams/" + team.id}>
            Team roster
          </Link>
        ) : (
          <Link className="link" href="/teams">
            Team invitations
          </Link>
        )}
      </div>
      <Problem text={result.error} retry={result.refresh} />
      <Problem text={error} />
      {result.loading && <Loading />}
      {result.data && !result.data.items.length && (
        <Empty>
          {team
            ? "No applications for " + team.name + "."
            : "You haven’t applied to any teams yet."}
        </Empty>
      )}
      {result.data?.items.map((r) => (
        <article key={r.id} className="row application">
          <Avatar
            kind={team ? "player" : "team"}
            id={team ? r.accountId : r.teamId}
            name={team ? r.name : r.teamName}
          />
          <div className="grow">
            <div className="inline">
              {team ? (
                r.hasProfile ? (
                  <Link href={"/players/" + r.accountId} className="link">
                    {r.name}
                  </Link>
                ) : (
                  <b>{r.name}</b>
                )
              ) : (
                <b>{r.teamName}</b>
              )}
              <small>
                {games.find((g) => g.id === r.titleId)?.name}
                {r.roles ? " · " + r.roles : ""} · {day(r.createdAt)} · {time(r.createdAt)}
              </small>
            </div>
            <p className="listing-copy">{r.note}</p>
          </div>
          <div className="inline">
            {r.status === "pending" && team ? (
              <button className="primary" onClick={() => open(r)}>
                Invite
              </button>
            ) : (
              <span className="application-status">
                {r.status === "pending" ? "Awaiting review" : r.status}
              </span>
            )}
            {r.status === "pending" && (
              <button
                className="secondary"
                disabled={busy}
                onClick={() => {
                  if (
                    confirm(
                      team
                        ? "Decline " + r.name + "’s application?"
                        : "Withdraw your application to " + r.teamName + "?",
                    )
                  )
                    void run(
                      () => decide(r.id, team ? "decline" : "withdraw"),
                      () => done(team ? "Application declined." : "Application withdrawn."),
                    );
                }}
              >
                {team ? "Decline" : "Withdraw"}
              </button>
            )}
            {!team && r.status === "invited" && (
              <Link className="link" href="/teams">
                Respond to invite
              </Link>
            )}
          </div>
        </article>
      ))}
      <Pages page={page} move={move} more={result.data?.more} />
      {invite && (
        <Invite
          teams={managed}
          player={invite}
          request={invite}
          close={() => open(undefined)}
          done={done}
        />
      )}
    </div>
  );
}
