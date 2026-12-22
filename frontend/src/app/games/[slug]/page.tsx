"use client";
import { useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import { Plus, ArrowRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { CreateTeam, TeamList } from "@/components/teams";
import { Empty } from "@/components/ui";
import { GameArt } from "@/components/game-art";
import "../../games.css";
export default function GamePage() {
  const { games } = useWorkspace(),
    { slug } = useParams();
  const game = games.find((g) => g.slug === slug);
  const [create, open] = useState(false);
  if (!game)
    return (
      <Empty href="/games" action="Browse games">
        Game not found.
      </Empty>
    );
  return (
    <>
      <div className="game-head">
        <div>
          <Link href="/games" className="overline">
            Games / {game.shortName || game.name}
          </Link>
          <h1>{game.name}</h1>
          {game.formats.length > 1 && (
            <p className="muted">
              {game.formats.map((f) => f.name + " · " + f.lineupSize + " per team").join(" / ")}
            </p>
          )}
          <div className="actions">
            <button className="primary" onClick={() => open(true)}>
              <Plus />
              Create team
            </button>
            <Link className="secondary" href={"/scrims/marketplace?titleId=" + game.id}>
              Find scrims
            </Link>
            <Link className="secondary" href={"/scrims?titleId=" + game.id}>
              Calendar
            </Link>
          </div>
        </div>
        <GameArt game={game} />
      </div>
      <div className="columns">
        <TeamList game={game} />
        <Link className="between panel" href={"/teams?titleId=" + game.id}>
          Browse teams <ArrowRight />
        </Link>
      </div>
      {create && <CreateTeam game={game} close={() => open(false)} />}
    </>
  );
}
