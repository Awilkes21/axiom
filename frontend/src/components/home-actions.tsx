"use client";

import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight } from "lucide-react";
import { getGames } from "@/lib/api/endpoints";
import { useRequest } from "@/hooks/use-request";
import { usePublicDemo, usePublicSession } from "./layout/public-shell";
import { GameArt } from "./game-art";
import { Problem, Empty } from "./ui";

export function StartPractice() {
  const signed = usePublicSession();
  const demoTeam = usePublicDemo();
  return (
    <div className="home-actions">
      <Link
        className="primary"
        href={demoTeam ? "/dashboard?teamId=" + demoTeam : signed ? "/scrims/marketplace" : "/signup"}
      >
        {demoTeam ? "Try demo" : signed ? "Find scrims" : "Get started"} <ArrowRight />
      </Link>
      <a href="#how-it-works">
        How it works <ArrowDown />
      </a>
    </div>
  );
}

export function PublicGames() {
  const { data, loading, error, refresh } = useRequest("games", getGames);
  const signed = usePublicSession();
  if (error)
    return (
      <Problem text="Games couldn’t load. Check your connection and try again." retry={refresh} />
    );
  if (!loading && !data?.games.length) return <Empty>No games are listed yet.</Empty>;
  return (
    <div className="public-games" aria-busy={loading}>
      {loading && (
        <span className="sr-only" role="status">
          Loading games…
        </span>
      )}
      {loading
        ? Array.from({ length: 6 }, (_, i) => (
            <div className="game-placeholder" aria-hidden key={i} />
          ))
        : data?.games.map((game) => {
            const url = "/games/" + game.slug;
            return (
              <Link
                key={game.id}
                href={signed ? url : "/signup?redirect=" + encodeURIComponent(url)}
              >
                <GameArt game={game} />
                <span>
                  {game.name}
                  <ArrowUpRight />
                </span>
              </Link>
            );
          })}
    </div>
  );
}
