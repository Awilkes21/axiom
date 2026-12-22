"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { TeamSearch } from "@/components/team-search";
import { TeamList, CreateTeam } from "@/components/teams";
import { Title, Problem, Loading } from "@/components/ui";
import { mine } from "@/lib/api/recruitment";
import { useRequest } from "@/hooks/use-request";
import { Board } from "@/components/recruitment/board";
import { Applications } from "@/components/recruitment/applications";
import "@/components/recruitment/recruitment.css";
import { Invitations } from "@/components/invitations";

export default function Teams() {
  const { games, teams } = useWorkspace();
  const params = useSearchParams(),
    router = useRouter();
  const game = games.find((g) => g.id === Number(params.get("titleId")));
  const own = useRequest("recruitment:" + params.get("view"), mine);
  const pending = own.data?.managed.reduce((n, t) => n + t.pending, 0) ?? 0;
  const tabs = [
    ["my", "My teams"],
    ["openings", "Find a team"],
    ["players", "Find players"],
    ["applications", "Applications"],
  ];
  const view = tabs.find(([key]) => key === params.get("view"))?.[0] ?? "my";
  function href(key: string) {
    const query = new URLSearchParams();
    if (key !== "my") query.set("view", key);
    if (key === "applications" && pending)
      query.set("inbox", String(own.data?.managed.find((m) => m.pending)?.id));
    if (game && key !== "applications") query.set("titleId", String(game.id));
    return "/teams" + (query.size ? "?" + query : "");
  }
  const [creating, create] = useState(false);
  return (
    <>
      <Title title="Teams" hint={game?.name}>
        {game && (
          <Link className="secondary" href={"/teams?view=" + view}>
            All games
          </Link>
        )}
        {view === "my" && (
          <button className="primary" onClick={() => create(true)}>
            <Plus />
            Create team
          </button>
        )}
      </Title>
      <div className="stack">
        <div className="tabs recruit-tabs">
          {tabs.map(([key, label]) => (
            <Link key={key} aria-current={view === key ? "page" : undefined} href={href(key)}>
              {label}
              {key === "applications" && pending > 0 && <span className="accent">{pending}</span>}
            </Link>
          ))}
        </div>
        <Problem text={own.error} retry={own.refresh} />
        {view === "my" ? (
          <div className="columns">
            <div className="stack">
              <TeamList game={game} />
              <div className="panel">
                <TeamSearch title={game?.id} select={(t) => router.push("/teams/" + t.id)} />
              </div>
            </div>
            <aside className="panel">
              {pending > 0 && (
                <div className="stack rule">
                  <h3>Roster applications</h3>
                  {own.data?.managed
                    .filter((m) => m.pending)
                    .map((m) => (
                      <Link
                        key={m.id}
                        className="link"
                        href={"/teams?view=applications&inbox=" + m.id}
                      >
                        {teams.find((t) => t.id === m.id)?.name} · {m.pending} pending
                      </Link>
                    ))}
                </div>
              )}
              <Invitations showEmpty />
            </aside>
          </div>
        ) : own.loading ? (
          <Loading />
        ) : (
          own.data &&
          (view === "applications" ? (
            <Applications
              key={params.get("inbox")}
              data={own.data}
              inbox={Number(params.get("inbox"))}
              refresh={own.refresh}
            />
          ) : (
            <Board
              key={view + game?.id}
              players={view === "players"}
              titleId={game?.id ?? 0}
              data={own.data}
              refresh={own.refresh}
            />
          ))
        )}
      </div>
      {creating && <CreateTeam game={game} close={() => create(false)} />}
    </>
  );
}
