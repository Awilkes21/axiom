"use client";
import Link from "next/link";
import { ArrowUpRight, ArrowRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { Empty, Title } from "@/components/ui";
import { GameArt } from "@/components/game-art";
import "./games.css";

export default function Home() {
  const { games, teams, user } = useWorkspace();
  return (
    <>
      {!user ? (
        <section className="intro">
          <div>
            <h1>
              Find your next
              <br />
              <span>scrim.</span>
            </h1>
            <p>Line up your roster, find opponents and schedule practice across teams.</p>
            <Link className="primary" href="/signup">
              Create account <ArrowRight />
            </Link>
          </div>
          <svg aria-hidden="true" viewBox="0 0 620 320" className="poster">
            {Array.from({ length: 30 }, (_, i) => {
              const y = 290 - Math.round(235 * Math.exp(-(((i - 17) / 8) ** 2))) - i * 0.6;
              return (
                <path
                  key={i}
                  fill={i < 12 || i > 23 ? "#3e4845" : "#e0f478"}
                  d={"M" + i * 18 + " 310h13l" + (310 - y) * 0.22 + " " + (y - 310) + "h-13Z"}
                />
              );
            })}
          </svg>
        </section>
      ) : (
        <Title title="Games">
          <Link href="/dashboard" className="secondary">
            Schedule <ArrowRight />
          </Link>
        </Title>
      )}
      {!user && <h2>Choose a game</h2>}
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
                  <div>
                    <h3>{game.name}</h3>
                    {user && (
                      <small>
                        {count ? count + (count === 1 ? " team" : " teams") : "Create team"}
                      </small>
                    )}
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
