"use client";
import { Avatar } from "@/components/pictures";
import type { Team } from "@/types/domain";
import { useState } from "react";
import { searchPublicTeams } from "@/lib/api/endpoints";
import { useRequest } from "@/hooks/use-request";
import { useWorkspace } from "@/components/layout/page-shell";
import { GameIcon } from "./game-icon";
import { Problem, Monogram } from "@/components/ui";
import { ArrowRight } from "lucide-react";

export function TeamSearch({
  title,
  exclude = [],
  select,
  label = "Find a public team",
}: {
  title?: number;
  exclude?: number[];
  select: (team: Team) => void;
  label?: string;
}) {
  const { games } = useWorkspace();
  const [query, set] = useState("");
  const q = query.trim();
  const result = useRequest(q.length >= 2 ? q : null, () => searchPublicTeams(q), 220);
  const teams = result.data?.teams.filter(
    (t) => (!title || title === t.titleId) && !exclude.includes(t.id),
  );
  return (
    <div>
      <label>
        {label}
        <input
          type="search"
          placeholder="Search by name"
          value={query}
          onChange={(e) => set(e.target.value)}
        />
      </label>
      <Problem text={result.error} retry={result.refresh} />
      <small role="status">
        {result.loading
          ? "Searching…"
          : teams?.length === 0
            ? "No matching public teams."
            : q.length === 1
              ? "Enter at least two characters."
              : ""}
      </small>
      {teams?.slice(0, 8).map((t) => {
        const teamGame = games.find((g) => g.id === t.titleId);
        return (
          <button className="result" key={t.id} type="button" onClick={() => select(t)}>
            <Avatar
              kind="team"
              id={t.id}
              name={t.name}
              fallback={title ? <Monogram name={t.name} /> : <GameIcon game={teamGame} />}
            />
            <b className="grow">{t.name}</b>
            <small>{teamGame?.name}</small>
            <ArrowRight />
          </button>
        );
      })}
    </div>
  );
}
