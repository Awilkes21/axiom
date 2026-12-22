"use client";
import Link from "next/link";
import { GameIcon } from "@/components/game-icon";
import { ArrowUpRight, ArrowRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { Empty, Title } from "@/components/ui";
import { GameArt } from "@/components/game-art";
import "../games.css";

export default function Games() {
  const { games, teams } = useWorkspace();
  return (
    <>
      <Title title="Games">
        <Link href="/dashboard" className="secondary">
          Schedule <ArrowRight />
        </Link>
      </Title>
      {!games.length ? (
        <Empty>No games are available.</Empty>
      ) : (
        <div className="catalog">
          {games.map((game) => {
            const count = teams.filter((t) => t.titleId === game.id).length;
            return (
              <Link key={game.id} href={"/games/" + game.slug}>
                <GameArt game={game} />
                <div className="between">
                  <div className="game-label">
                    <GameIcon game={game} />
                    <div>
                      <h3>{game.name}</h3>
                      <small>
                        {count ? count + (count === 1 ? " team" : " teams") : "Create team"}
                      </small>
                    </div>
                  </div>
                  <ArrowUpRight />
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </>
  );
}
