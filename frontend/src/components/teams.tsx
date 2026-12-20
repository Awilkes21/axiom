"use client";
import Link from "next/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { ArrowUpRight, ChevronRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { createTeam } from "@/lib/api/endpoints";
import { useAction } from "@/hooks/use-request";
import { useUnsavedChanges } from "@/hooks/use-unsaved-changes";
import { Modal, Problem, Empty, Monogram } from "@/components/ui";
import type { Team, Game } from "@/types/domain";

export function TeamList({ game }: { game?: Game }) {
  const { teams, games } = useWorkspace();
  const list = teams.filter((t) => !game || game.id === t.titleId);
  return (
    <div className="stack">
      <h2>My teams</h2>
      {!list.length ? (
        <Empty>No teams {game ? "for " + game.name : ""} yet.</Empty>
      ) : (
        <div className="rows">
          {list.map((t) => (
            <div className="row team-row" key={t.id}>
              <Link className="inline grow" href={"/teams/" + t.id}>
                <Monogram name={t.name} />
                <div className="grow">
                  <h3>{t.name}</h3>
                  <small>
                    {games.find((g) => g.id === t.titleId)?.name} · {t.visibility}
                  </small>
                </div>
                <ChevronRight />
              </Link>
              <Link className="secondary" href={"/dashboard?teamId=" + t.id}>
                Schedule <ArrowUpRight />
              </Link>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
export function Visibility({
  value,
  change,
}: {
  value: Team["visibility"];
  change: (s: Team["visibility"]) => void;
}) {
  return (
    <label>
      Visibility
      <select value={value} onChange={(e) => change(e.target.value as Team["visibility"])}>
        <option value="private">Private</option>
        <option value="public">Public</option>
      </select>
      <small>
        {value === "private"
          ? "Only members can view the roster and schedule."
          : "Other teams can find your roster and schedule."}
      </small>
    </label>
  );
}
export function CreateTeam({ game, close }: { game?: Game; close: () => void }) {
  const { games, refresh, remember, notify } = useWorkspace();
  const [id, choose] = useState(game?.id ?? games[0]?.id),
    [name, edit] = useState(""),
    [visibility, set] = useState<Team["visibility"]>("private");
  const { run, error, busy } = useAction();
  const router = useRouter();
  useUnsavedChanges(!!name && !busy);
  return (
    <Modal
      title="Create team"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault();
          void run(
            () => createTeam(name.trim(), id, visibility),
            ({ team }) => {
              remember(team.id);
              refresh();
              close();
              notify("Team created.");
              router.push("/teams/" + team.id);
            },
          );
        }}
      >
        <label>
          Game
          <select required value={id} onChange={(e) => choose(+e.target.value)}>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Team name
          <input
            required
            placeholder="Team name"
            maxLength={100}
            value={name}
            onChange={(e) => edit(e.target.value)}
          />
        </label>
        <Visibility value={visibility} change={set} />
        <Problem text={error} />
        <button disabled={busy || !name.trim() || !id} className="primary">
          {busy ? "Creating…" : "Create team"}
        </button>
      </form>
    </Modal>
  );
}
