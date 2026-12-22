"use client";
import Link from "next/link";
import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useWorkspace } from "@/components/layout/page-shell";
import { useRequest } from "@/hooks/use-request";
import { Empty, Loading, Modal, Problem } from "@/components/ui";
import { Avatar } from "@/components/pictures";
import { board, type Mine } from "@/lib/api/recruitment";
import { Editor } from "./forms";
import { Details, teamChoices } from "./listing";
import { Pages } from "./applications";

export function Board({
  players,
  titleId,
  data,
  refresh,
}: {
  players: boolean;
  titleId: number;
  data: Mine;
  refresh: () => void;
}) {
  const { games, teams, team, notify, user } = useWorkspace();
  const [filters, change] = useState({
    titleId: String(titleId || 0),
    roles: "",
    region: "",
    q: "",
  });
  const [page, move] = useState(0);
  const [choice, select] = useState(0);
  const [mobile, expand] = useState(false);
  const [edit, open] = useState<"profile" | "team">();
  const [target, setTarget] = useState(0);
  const params = new URLSearchParams({
    ...filters,
    page: String(page),
    kind: players ? "players" : "teams",
  }).toString();
  const result = useRequest(params, () => board(params), 180);
  const rows = result.data?.items;
  const current = rows?.find((l) => l.id === choice) ?? rows?.[0];
  const managed = teamChoices(teams, data);
  const eligible = managed.filter((t) => t.visibility === "public");
  const profiles = data.listings.filter((l) => l.accountId);
  const filter = (patch: Partial<typeof filters>) => {
    change({ ...filters, ...patch });
    move(0);
    select(0);
    expand(false);
  };
  function reload() {
    expand(false);
    refresh();
    result.refresh();
  }
  function dismiss() {
    open(undefined);
    setTarget(0);
  }
  function done(message: string) {
    dismiss();
    notify(message);
    reload();
  }
  const chosen = eligible.find((t) => t.id === target);
  const details = current && (
    <Details key={current.id} listing={current} teams={managed} own={data} refresh={reload} />
  );
  return (
    <div className="stack recruit">
      <div className="recruit-filters">
        <label>
          Game
          <select value={filters.titleId} onChange={(e) => filter({ titleId: e.target.value })}>
            <option value="0">All games</option>
            {games.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          Role
          <input
            type="search"
            placeholder="Any role"
            maxLength={100}
            value={filters.roles}
            onChange={(e) => filter({ roles: e.target.value })}
          />
        </label>
        <label>
          Region
          <input
            type="search"
            placeholder="Anywhere"
            maxLength={100}
            value={filters.region}
            onChange={(e) => filter({ region: e.target.value })}
          />
        </label>
        <label>
          Search
          <input
            type="search"
            placeholder="Name or rank"
            maxLength={100}
            value={filters.q}
            onChange={(e) => filter({ q: e.target.value })}
          />
        </label>
      </div>
      <div className="between">
        <h2>{players ? "Looking for a team" : "Teams recruiting"}</h2>
        <div className="inline">
          {profiles.length > 0 && (
            <Link href={"/players/" + user?.id} className="link">
              My profile
            </Link>
          )}
          <button className={players ? "secondary" : "primary"} onClick={() => open("profile")}>
            {profiles.length ? "Edit profile" : "Publish player profile"}
          </button>
          {managed.length > 0 && (
            <button className={players ? "primary" : "secondary"} onClick={() => open("team")}>
              Manage openings
            </button>
          )}
        </div>
      </div>
      <Problem text={result.error} retry={result.refresh} />
      {result.loading ? (
        <Loading label="Finding matches…" />
      ) : rows?.length === 0 ? (
        <Empty>
          {page > 0 && (
            <button className="link" onClick={() => move(0)}>
              Back to first page
            </button>
          )}
          {players ? "No players found." : "No open roles found."}
          {Object.values(filters).some((v) => v && v !== "0") && (
            <button
              className="link"
              onClick={() => filter({ titleId: "0", q: "", region: "", roles: "" })}
            >
              Clear filters
            </button>
          )}
        </Empty>
      ) : (
        rows && (
          <div className="recruit-layout">
            <div className="stack">
              <div>
                <div className="recruit-line overline" aria-hidden="true">
                  <span>{players ? "Player" : "Team"} / game</span>
                  <span>Role / level</span>
                  <span>Region</span>
                </div>
                {rows.map((l) => (
                  <button
                    key={l.id}
                    className="recruit-line"
                    aria-pressed={current?.id === l.id}
                    onClick={() => {
                      select(l.id);
                      if (window.matchMedia("(max-width: 850px)").matches) expand(true);
                    }}
                  >
                    <span className="recruit-name">
                      <Avatar
                        kind={players ? "player" : "team"}
                        id={l.accountId ?? l.teamId!}
                        name={l.name}
                      />
                      <span>
                        <b>{l.name}</b>
                        <small>{games.find((g) => g.id === l.titleId)?.name}</small>
                      </span>
                    </span>
                    <span>
                      <b>{l.roles}</b>
                      {l.level && <small>{l.level}</small>}
                    </span>
                    <span>{l.region}</span>
                    <ChevronRight size={16} />
                  </button>
                ))}
              </div>
              <Pages
                page={page}
                move={(p) => {
                  move(p);
                  select(0);
                }}
                more={result.data?.more}
              />
            </div>
            {!mobile && <aside className="panel recruit-selected">{details}</aside>}
            {mobile && current && (
              <Modal title={current.name} close={() => expand(false)}>
                <Details
                  compact
                  key={current.id}
                  listing={current}
                  teams={managed}
                  own={data}
                  refresh={reload}
                />
                <Link
                  className="link detail-link"
                  href={
                    current.teamId ? "/teams/" + current.teamId : "/players/" + current.accountId
                  }
                >
                  {players ? "Full profile" : "View team"}
                </Link>
              </Modal>
            )}
          </div>
        )
      )}
      {edit === "profile" && (
        <Editor
          titleId={+filters.titleId || profiles[0]?.titleId || team?.titleId}
          profiles={profiles}
          close={dismiss}
          done={done}
        />
      )}
      {edit === "team" &&
        (chosen ? (
          <Editor
            team={chosen}
            initial={data.listings.find((l) => l.teamId === target)}
            close={dismiss}
            done={done}
          />
        ) : (
          <Modal title="Manage openings" close={dismiss}>
            <div className="stack">
              {managed.map((t) => {
                const current = data.listings.find((l) => l.teamId === t.id);
                return (
                  <div className="between rule" key={t.id}>
                    <div>
                      <b>{t.name}</b>
                      <p className="muted">{games.find((g) => g.id === t.titleId)?.name}</p>
                    </div>
                    {t.visibility === "private" ? (
                      <Link className="link" href={"/teams/" + t.id}>
                        Private · Team settings
                      </Link>
                    ) : (
                      <button className="secondary" onClick={() => setTarget(t.id)}>
                        {current ? "Edit opening" : "Post opening"}
                      </button>
                    )}
                  </div>
                );
              })}
              {managed.some((t) => t.visibility === "private") && (
                <small>Only public teams can advertise openings.</small>
              )}
            </div>
          </Modal>
        ))}
    </div>
  );
}
