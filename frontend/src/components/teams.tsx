"use client";
import { Avatar } from "@/components/pictures";
import Link from "next/link";
import { GameIcon } from "@/components/game-icon";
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
          {list.map((t) => {
            const teamGame = games.find((g) => g.id === t.titleId);
            return (
              <div className="row team-row" key={t.id}>
                <Link className="inline grow" href={"/teams/" + t.id}>
                  <Avatar
                    kind="team"
                    id={t.id}
                    name={t.name}
                    fallback={game ? <Monogram name={t.name} /> : <GameIcon game={teamGame} />}
                  />
                  <div className="grow">
                    <h3>{t.name}</h3>
                    <small>
                      {teamGame?.name} · {t.format.name} · {t.format.lineupSize} per team ·{" "}
                      {t.visibility}
                    </small>
                  </div>
                  <ChevronRight />
                </Link>
                <Link className="secondary" href={"/dashboard?teamId=" + t.id}>
                  Schedule <ArrowUpRight />
                </Link>
              </div>
            );
          })}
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
export type FormatChoice = Pick<Team, "lineupSize" | "formatId">;
export function FormatFields({
  game,
  value,
  change,
}: {
  game?: Game;
  value: FormatChoice;
  change: (v: FormatChoice) => void;
}) {
  const formats = game?.formats ?? [];
  const selected = formats.find((f) => f.id === value.formatId) ?? formats[0];
  return (
    <div>
      <div className="pair">
        <label>
          Practice format
          <select
            value={value.formatId ?? ""}
            disabled={!formats.length}
            onChange={(e) => change({ ...value, formatId: Number(e.target.value) || null })}
          >
            <option value="">{selected ? formats[0].name + " (default)" : "Open format"}</option>
            {formats.map((f) => (
              <option key={f.id} value={f.id!}>
                {f.name} · {f.lineupSize} per team
              </option>
            ))}
          </select>
        </label>
        <label>
          Lineup size
          <input
            type="number"
            min={1}
            max={2147483647}
            placeholder={selected ? String(selected.lineupSize) : "Starter count"}
            value={value.lineupSize ?? ""}
            onChange={(e) =>
              change({ ...value, lineupSize: e.target.value ? Number(e.target.value) : null })
            }
          />
        </label>
      </div>
      <small>
        {selected?.teamCount ?? 2} teams · {selected?.durationMinutes ?? 120} min · Leave size
        blank to use {selected ? "the format default" : "your starters"}.
      </small>
    </div>
  );
}
export function CreateTeam({ game, close }: { game?: Game; close: () => void }) {
  const { games, refresh, remember, notify } = useWorkspace();
  const [practice, configure] = useState<FormatChoice>({});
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
            () => createTeam(name.trim(), id, visibility, practice),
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
        <fieldset className="game-choice">
          <legend>Game</legend>
          <div>
            {games.map((g) => (
              <label key={g.id}>
                <GameIcon game={g} />
                <span>{g.name}</span>
                <input
                  type="radio"
                  name="game"
                  required
                  value={g.id}
                  checked={id === g.id}
                  onChange={() => {
                    choose(g.id);
                    configure({});
                  }}
                />
              </label>
            ))}
          </div>
        </fieldset>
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
        <FormatFields game={games.find((g) => g.id === id)} value={practice} change={configure} />
        <Visibility value={visibility} change={set} />
        <Problem text={error} />
        <button disabled={busy || !name.trim() || !id} className="primary">
          {busy ? "Creating…" : "Create team"}
        </button>
      </form>
    </Modal>
  );
}
