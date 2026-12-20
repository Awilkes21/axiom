"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { TeamSearch } from "@/components/team-search";
import { TeamList, CreateTeam } from "@/components/teams";
import { Title } from "@/components/ui";
import { Invitations } from "@/components/invitations";

export default function Teams() {
  const { games } = useWorkspace();
  const params = useSearchParams(),
    router = useRouter();
  const game = games.find((g) => g.id === Number(params.get("titleId")));
  const [creating, create] = useState(false);
  return (
    <>
      <Title title="Teams" hint={game?.name}>
        {game && (
          <Link className="secondary" href="/teams">
            All games
          </Link>
        )}
        <button className="primary" onClick={() => create(true)}>
          <Plus />
          Create team
        </button>
      </Title>
      <div className="columns">
        <div className="stack">
          <TeamList game={game} />
          <div className="panel">
            <TeamSearch title={game?.id} select={(t) => router.push("/teams/" + t.id)} />
          </div>
        </div>
        <aside className="panel">
          <Invitations showEmpty />
        </aside>
      </div>
      {creating && <CreateTeam game={game} close={() => create(false)} />}
    </>
  );
}
